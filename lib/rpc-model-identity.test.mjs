import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { getBuiltinModels } from "@earendil-works/pi-ai/providers/all";
import { SessionManager } from "@earendil-works/pi-coding-agent";
import { createOfficialPluginFixture } from "../tests/helpers/official-plugin-fixture.mjs";

const fixture = await createOfficialPluginFixture({ entryPoints: ["lib/rpc-manager.ts", "builtin/pi-subagents/src/agent-runner.ts", "builtin/pi-subagents/src/model-resolver.ts", "builtin/pi-subagents/src/model-fallback.ts", "lib/desktop-provider-config.ts"] });
const { startRpcSession, runDormantSessionHistoryCommand, getRpcSession, confirmRpcModelDefault, isConfirmedRpcModelDefault, resolveDefaultModel, resolveModel, createModelFallback, normalizeDesktopProviders, resolveDesktopModelReference, MODEL_IDENTITY_ENTRY } = fixture.backend;
const builtin = getBuiltinModels("openrouter")[0];
const cwd = join(fixture.root, "project");
await mkdir(cwd);
const legacyCustomId = "desktop-custom-legacy-custom";
const legacyUniqueId = "desktop-custom-legacy-unique";
const config = normalizeDesktopProviders({ providers: { [legacyCustomId]: { api: "openai-completions", baseUrl: "http://127.0.0.1:1/forbidden", models: [{ id: builtin.id }] }, [legacyUniqueId]: { api: "openai-completions", baseUrl: "http://127.0.0.1:1/forbidden", apiKey: "fixture-key", models: [{ id: "manual" }] } }, desktopProviderNames: { [legacyCustomId]: "哈尔", [legacyUniqueId]: "unique" } });
const customId = "哈尔";
const uniqueId = "unique";
const modelsPath = join(fixture.agentDir, "models.json");
const originalModels = JSON.stringify(config);
await writeFile(modelsPath, originalModels);
await writeFile(join(fixture.agentDir, "auth.json"), JSON.stringify({ openrouter: { type: "api_key", key: "fixture-builtin-key" } }));
await writeFile(join(fixture.agentDir, "settings.json"), JSON.stringify({ packages: [], extensions: [], defaultProvider: "openrouter", defaultModel: builtin.id }));
const wrappers = [];
test.after(async () => { for (const wrapper of wrappers) await wrapper.shutdown(); await fixture.dispose(); });

async function history(ref, confirmed = false) {
  const manager = SessionManager.create(cwd, join(fixture.agentDir, "sessions"));
  if (ref) manager.appendModelChange(ref.provider, ref.modelId);
  if (confirmed && ref) manager.appendCustomEntry(MODEL_IDENTITY_ENTRY, ref);
  manager.appendMessage({ role: "user", content: "old task", timestamp: Date.now() });
  manager.appendMessage({ role: "assistant", content: [{ type: "text", text: "old answer" }], api: builtin.api, provider: "openrouter", model: builtin.id, stopReason: "stop", timestamp: Date.now(), usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } });
  const file = manager.getSessionFile();
  assert.ok(file);
  await readFile(file);
  return { id: manager.getSessionId(), file };
}
async function resume(saved, options = {}) {
  const result = await startRpcSession(saved.id, saved.file, undefined, { toolNames: [], ...options });
  wrappers.push(result.session);
  return result.session;
}

test("old messages without model_change cannot silently use the builtin default", async () => {
  await assert.rejects(resume(await history()), /no confirmed model identity.*Select/i);
});
test("saved user-entered IDs work without reselection or identity markers", async () => {
  const wrapper = await resume(await history({ provider: "openrouter", modelId: builtin.id }));
  assert.equal((await wrapper.send({ type: "get_state" })).model.provider, "openrouter");
});
test("historical Desktop IDs resolve to restored IDs, including confirmed sessions", async () => {
  for (const confirmed of [false, true]) {
    const wrapper = await resume(await history({ provider: legacyUniqueId, modelId: "manual" }, confirmed));
    assert.equal((await wrapper.send({ type: "get_state" })).model.provider, uniqueId);
  }
});
test("removed model and custom model without its own credentials fail without another route", async () => {
  await assert.rejects(resume(await history({ provider: "desktop-custom-deleted", modelId: builtin.id })), /no longer available/);
  await assert.rejects(resume(await history({ provider: customId, modelId: builtin.id }, true)), /credentials are not configured/);
});
for (const [label, ref] of [["removed model", { provider: "哈尔", modelId: "gpt-6.2-sol" }], ["missing credentials", { provider: customId, modelId: builtin.id }], ["unknown model identity", null]]) {
  test("fork and edit work with " + label + " without loading a runtime or changing model configuration", async () => {
    const saved = await history(ref, true);
    const manager = SessionManager.open(saved.file);
    const firstUser = manager.getEntries().find(e => e.type === "message" && e.message.role === "user");
    const original = await readFile(saved.file, "utf8");
    assert.equal(getRpcSession(saved.id), undefined);
    const result = await runDormantSessionHistoryCommand(saved.id, saved.file, { type: "fork", entryId: firstUser.id });
    assert.equal(result.cancelled, false);
    assert.equal(getRpcSession(result.newSessionId), undefined);
    assert.equal(await readFile(saved.file, "utf8"), original);
    assert.deepEqual(await runDormantSessionHistoryCommand(saved.id, saved.file, { type: "navigate_tree", targetId: firstUser.id }), { cancelled: false });
    const reopened = SessionManager.open(saved.file);
    assert.equal(reopened.getBranch().some(e => e.type === "message"), false);
    assert.equal(getRpcSession(saved.id), undefined);
    assert.equal(await readFile(modelsPath, "utf8"), originalModels);
    // The user can explicitly choose an available model after editing.
    const wrapper = await resume(saved, { initialModel: { provider: "openrouter", modelId: builtin.id }, modelIdentityVersion: 1 });
    assert.equal((await wrapper.send({ type: "get_state" })).model.provider, "openrouter");
    assert.equal(wrapper.inner.messages.some(m => m.role === "user"), false);
    await wrapper.shutdown();
  });
}

test("explicit v1 selection repairs dormant unknown history and survives reopen", async () => {
  const saved = await history();
  const wrapper = await resume(saved, { initialModel: { provider: "openrouter", modelId: builtin.id }, modelIdentityVersion: 1 });
  assert.equal((await wrapper.send({ type: "get_state" })).model.provider, "openrouter");
  await wrapper.send({ type: "set_model", provider: "openrouter", modelId: builtin.id, modelIdentityVersion: 1 });
  await wrapper.shutdown();
  const reopened = await resume(saved);
  assert.equal((await reopened.send({ type: "get_state" })).model.provider, "openrouter");
  assert.equal(await readFile(modelsPath, "utf8"), originalModels);
});
test("explicit builtin default stays usable on the next new session without rewriting models.json", async () => {
  const result = await startRpcSession(randomUUID(), "", cwd, { toolNames: [] });
  wrappers.push(result.session);
  assert.equal((await result.session.send({ type: "get_state" })).model.provider, "openrouter");
  assert.equal(isConfirmedRpcModelDefault(fixture.agentDir, { provider: "openrouter", modelId: builtin.id }), true);
  assert.equal(await readFile(modelsPath, "utf8"), originalModels);
});
test("an unavailable custom default never silently falls back to a builtin", async () => {
  const settingsPath = join(fixture.agentDir, "settings.json");
  const original = await readFile(settingsPath, "utf8");
  try {
    const settings = JSON.parse(original);
    await writeFile(settingsPath, JSON.stringify({ ...settings, defaultProvider: customId, defaultModel: builtin.id }));
    await assert.rejects(startRpcSession(randomUUID(), "", cwd, { toolNames: [] }), /custom default model.*independent credentials/);
  } finally { await writeFile(settingsPath, original); }
});

test("identity metadata updates serialize and never change credentials or model drafts", async () => {
  const refs = Array.from({ length: 4 }, (_, i) => ({ provider: `desktop-custom-test-${i}`, modelId: `m${i}` }));
  await Promise.all(refs.map(ref => confirmRpcModelDefault(fixture.agentDir, ref)));
  const current = JSON.parse(await readFile(join(fixture.agentDir, "desktop-model-identity.json"), "utf8"));
  assert.equal(current.version, 1);
  assert.ok(refs.some(ref => isConfirmedRpcModelDefault(fixture.agentDir, ref)));
  assert.equal(isConfirmedRpcModelDefault(fixture.agentDir, { provider: current.provider, modelId: "different" }), false);
  assert.equal(await readFile(modelsPath, "utf8"), originalModels);
  assert.ok(!(await readdir(fixture.agentDir)).some(name => name.endsWith(".lock") || name.endsWith(".tmp")));
});

const custom = { ...builtin, provider: customId };
const unique = { ...builtin, provider: uniqueId, id: "manual" };
const desktopRegistry = (available = [builtin, custom, unique]) => ({
  runtime: { resolveDesktopModelReference: (ref, explicit = false) => resolveDesktopModelReference(config, ref, explicit) },
  find: (provider, id) => [builtin, custom, unique].find(m => m.provider === provider && m.id === id),
  getAll: () => [builtin, custom, unique], getAvailable: () => available,
});
test("Desktop agent configuration uses exact user IDs and accepts old Desktop references", () => {
  const registry = desktopRegistry();
  assert.equal(resolveDefaultModel(custom, registry, `openrouter/${builtin.id}`), builtin);
  assert.equal(resolveModel(`openrouter/${builtin.id}`, registry), builtin);
  assert.equal(resolveModel(`${legacyCustomId}/${builtin.id}`, registry), custom);
  assert.equal(resolveModel(`${legacyUniqueId}/manual`, registry, 1), unique);
  assert.equal(resolveDefaultModel(builtin, registry), builtin);
  assert.equal(resolveDefaultModel(custom, registry), custom);
  assert.equal(resolveDefaultModel(builtin, registry, `${customId}/${builtin.id}`), custom);
  assert.equal(resolveModel("unique/manual", registry), unique);
  assert.throws(() => resolveDefaultModel(builtin, desktopRegistry([builtin]), `${customId}/${builtin.id}`), /unavailable or has no credentials/);
  assert.throws(() => resolveModel(`desktop-custom-deleted/${builtin.id}`, registry), /unavailable/);
  assert.throws(() => resolveModel("manual", registry), /incomplete/);
});
test("non-Desktop model resolution preserves existing fuzzy and inherit behavior", () => {
  const registry = { ...desktopRegistry(), runtime: {} };
  assert.equal(resolveDefaultModel(builtin, registry, "missing/model"), builtin);
  assert.equal(resolveModel(builtin.id, registry), builtin);
});
for (const [label, reference, expected] of [["already active provider", `openrouter/${builtin.id}`, null], ["user-entered ID", `${customId}/${builtin.id}`, custom], ["legacy Desktop ID", `${legacyCustomId}/${builtin.id}`, custom], ["unique ID", "unique/manual", unique], ["deleted route", `desktop-custom-deleted/${builtin.id}`, null]]) {
  test(`fallback validates ${label} through the parent's runtime identity resolver`, async () => {
    const calls = [], warnings = [];
    const originalError = new Error("No API key for original/model");
    const session = { model: builtin, messages: [], prompt: async text => { calls.push(text); if (calls.length === 1) throw originalError; }, setModel: async model => { session.model = model; } };
    const prompt = createModelFallback(session, { fallbackModel: reference, modelRegistry: desktopRegistry(), cwd, agentLabel: "fixture", onWarning: text => warnings.push(text) });
    if (expected) {
      await prompt("task"); assert.equal(session.model, expected); assert.equal(calls.length, 2);
    } else {
      await assert.rejects(prompt("task"), error => error === originalError); assert.equal(session.model, builtin); assert.equal(calls.length, 1); assert.ok(warnings.length);
    }
  });
}
