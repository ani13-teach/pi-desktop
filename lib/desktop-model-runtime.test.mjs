import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:http";
import { createJiti } from "jiti";
import { createAgentSession, createExtensionRuntime, ModelRegistry, SessionManager, SettingsManager } from "@earendil-works/pi-coding-agent";
const jiti = createJiti(import.meta.url);
const { createDesktopModelRuntime } = await jiti.import("./desktop-model-runtime.ts");
const { normalizeDesktopProviders, legacyCustomProviderId, resolveDesktopModelReference, hasDesktopSessionIdentity, MODEL_IDENTITY_ENTRY } = await jiti.import("./desktop-provider-config.ts");
const { readModelsConfig, writeModelsConfig } = await jiti.import("./models-config-store.ts");
const { planEnabledModelsSync, syncEnabledModelsWithModelsConfig } = await jiti.import("./enabled-models-sync.ts");
const { loadCandidateAuthModelRuntime } = await jiti.import("./auth-model-catalog.ts");
const { resolveVisibleModels } = await jiti.import("./model-scope.ts");
const fixture = (t) => {
  const dir = mkdtempSync(join(tmpdir(), "pi-desktop-isolation-test-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
};
const provider = (baseUrl = "http://127.0.0.1:9/v1", apiKey = "fixture-custom-key") => ({ api: "openai-completions", baseUrl, ...(apiKey ? { apiKey } : {}), models: [{ id: "manual" }] });

test("legacy explicit/empty lists are independent; override-only remains builtin; normalization is stable", () => {
  const input = { providers: { openrouter: provider(), openai: { models: [] }, anthropic: { modelOverrides: { x: { contextWindow: 123 } } } } };
  const config = normalizeDesktopProviders(input);
  assert.equal(input.providers.openrouter.models[0].id, "manual");
  assert.deepEqual(config.providers[legacyCustomProviderId("openai")].models, []);
  assert.deepEqual(config.providers.anthropic, input.providers.anthropic);
  assert.equal(config.desktopProviderNames[legacyCustomProviderId("openrouter")], "openrouter");
  const mixed = normalizeDesktopProviders({ providers: { openrouter: { ...provider(), modelOverrides: { builtin: { contextWindow: 100 } } } } });
  assert.deepEqual(mixed.providers.openrouter, { modelOverrides: { builtin: { contextWindow: 100 } } });
  assert.equal(mixed.providers[legacyCustomProviderId("openrouter")].modelOverrides, undefined);
  assert.deepEqual(normalizeDesktopProviders(mixed), mixed);
  assert.deepEqual(normalizeDesktopProviders(config), config);
  const custom = config.providers[legacyCustomProviderId("openrouter")];
  const renamed = { ...config, desktopProviderNames: { ...config.desktopProviderNames, [legacyCustomProviderId("openrouter")]: "openai" } };
  assert.deepEqual(normalizeDesktopProviders(renamed).providers[legacyCustomProviderId("openrouter")], custom);
});

test("SDK builtin catalog is intact; custom single/empty never inherits models or OAuth", async (t) => {
  const dir = fixture(t);
  writeFileSync(join(dir, "auth.json"), JSON.stringify({ "openai-codex": { type: "oauth", access: "fixture-builtin-token", refresh: "fixture-refresh", expires: Date.now() + 86_400_000 } }));
  const baseline = await createDesktopModelRuntime({ agentDir: dir, config: { providers: {} }, refreshOnCreate: false });
  const builtin = baseline.getModels("openai-codex")[0];
  assert.ok(builtin);
  const config = { providers: { "openai-codex": { models: [{ id: builtin.id }] }, openrouter: provider(), openai: { models: [] } } };
  const runtime = await createDesktopModelRuntime({ agentDir: dir, config });
  assert.equal(runtime.getError(), undefined);
  assert.deepEqual(runtime.getModels("openrouter"), baseline.getModels("openrouter"));
  assert.equal(runtime.getModels(legacyCustomProviderId("openrouter")).length, 1);
  assert.equal(runtime.getModels(legacyCustomProviderId("openai")).length, 0);
  const customId = legacyCustomProviderId("openai-codex");
  assert.equal(runtime.getModels(customId).length, 1);
  assert.equal(runtime.isUsingOAuth(customId), false);
  assert.equal(runtime.hasConfiguredAuth(customId), false);
  assert.equal((await runtime.getAvailable(customId)).length, 0);
  const auth = await runtime.getAuth(runtime.getModel(customId, builtin.id));
  assert.ok(!auth?.auth.apiKey);
  assert.equal(runtime.isUsingOAuth("openai-codex"), true);
  const candidate = await loadCandidateAuthModelRuntime(config, dir);
  assert.equal(candidate.getError(), undefined);
  assert.equal(candidate.getModels(legacyCustomProviderId("openrouter")).length, 1);
});

test("real SDK request reaches only custom endpoint with its own key and headers; child inherits parent runtime", async (t) => {
  const calls = [];
  const server = createServer(async (req, res) => {
    let body = ""; for await (const chunk of req) body += chunk;
    calls.push({ url: req.url, headers: req.headers, body: JSON.parse(body) });
    res.writeHead(200, { "content-type": "text/event-stream" });
    res.end('data: {"id":"fixture","object":"chat.completion.chunk","choices":[{"index":0,"delta":{"content":"OK"},"finish_reason":null}]}\n\ndata: {"id":"fixture","object":"chat.completion.chunk","choices":[{"index":0,"delta":{},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n');
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const dir = fixture(t);
  writeFileSync(join(dir, "auth.json"), JSON.stringify({ openrouter: { type: "api_key", key: "fixture-builtin-key" } }));
  const baseUrl = `http://127.0.0.1:${server.address().port}/custom/v1`;
  const raw = { providers: { openrouter: { ...provider(baseUrl), headers: { "X-Provider": "custom" }, models: [{ id: "manual", headers: { "X-Model": "manual" }, compat: { supportsDeveloperRole: false } }] } } };
  const runtime = await createDesktopModelRuntime({ agentDir: dir, config: raw });
  const id = legacyCustomProviderId("openrouter");
  const model = runtime.getModel(id, "manual");
  const message = await runtime.completeSimple(model, { messages: [{ role: "user", content: "test", timestamp: Date.now() }] }, { maxTokens: 16, maxRetries: 0 });
  assert.equal(message.stopReason, "stop", message.errorMessage);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "/custom/v1/chat/completions");
  assert.equal(calls[0].headers.authorization, "Bearer fixture-custom-key");
  assert.equal(calls[0].headers["x-provider"], "custom");
  assert.equal(calls[0].headers["x-model"], "manual");
  assert.equal(calls[0].body.model, "manual");
  assert.throws(() => runtime.resolveDesktopModelReference({ provider: "openrouter", modelId: "manual" }), /ambiguous/);
  assert.equal(runtime.resolveDesktopModelReference({ provider: id, modelId: "manual" }).provider, id);
  const registry = new ModelRegistry(runtime);
  assert.equal(registry.runtime, runtime);
  const loader = {
    getExtensions: () => ({ extensions: [], errors: [], runtime: createExtensionRuntime() }),
    getSkills: () => ({ skills: [], diagnostics: [] }), getPrompts: () => ({ prompts: [], diagnostics: [] }),
    getThemes: () => ({ themes: [], diagnostics: [] }), getAgentsFiles: () => ({ agentsFiles: [] }),
    getSystemPrompt: () => "test", getSystemPromptSource: () => undefined, getAppendSystemPrompt: () => [],
    getAppendSystemPromptSources: () => [], extendResources: () => {}, reload: async () => {},
  };
  const { session } = await createAgentSession({ cwd: dir, agentDir: dir, modelRuntime: registry.runtime, model,
    settingsManager: SettingsManager.inMemory(), sessionManager: SessionManager.inMemory(dir), resourceLoader: loader, tools: [] });
  try { assert.equal(session.modelRuntime, runtime); assert.equal(session.model.provider, id); }
  finally { session.dispose(); }
  const plugin = readFileSync(new URL("../builtin/pi-subagents/src/agent-runner.ts", import.meta.url), "utf8");
  assert.match(plugin, /modelRegistry as unknown as \{ runtime\?: unknown \}/);
  assert.match(plugin, /modelRuntime: parentModelRuntime as never/);
});

test("read normalization is memory-only, rename keeps ID, normal save/reload and refresh remain isolated", async (t) => {
  const dir = fixture(t), path = join(dir, "models.json");
  const original = JSON.stringify({ providers: { openrouter: provider() } });
  writeFileSync(path, original);
  const config = readModelsConfig(path), id = legacyCustomProviderId("openrouter");
  assert.equal(readFileSync(path, "utf8"), original);
  config.desktopProviderNames[id] = "openrouter";
  writeModelsConfig(config, path);
  assert.deepEqual(readModelsConfig(path), config);
  const runtime = await createDesktopModelRuntime({ agentDir: dir });
  config.desktopProviderNames[id] = "renamed";
  config.providers[id].models.push({ id: "second" });
  writeModelsConfig(config, path);
  const projectionPrefix = `pi-desktop-model-runtime-${process.pid}-`;
  const beforeRefresh = readdirSync(tmpdir()).filter(name => name.startsWith(projectionPrefix));
  await Promise.all([runtime.refresh({ allowNetwork: false }), runtime.refresh({ allowNetwork: false })]);
  assert.deepEqual(readdirSync(tmpdir()).filter(name => name.startsWith(projectionPrefix)), beforeRefresh);
  assert.deepEqual(runtime.getModels(id).map(m => m.id), ["manual", "second"]);
  assert.ok(runtime.getModels("openrouter").length > 1);
  const unique = await createDesktopModelRuntime({ agentDir: dir, config: { providers: { free: provider() } } });
  const scope = await resolveVisibleModels(unique, ["free/*:high"]);
  assert.deepEqual(scope.visible.map(model => model.provider), [legacyCustomProviderId("free")]);
  assert.equal(scope.warnings.length, 0);
});

test("old colliding references require selection; unique aliases map; new identity/version is accepted", () => {
  const config = normalizeDesktopProviders({ providers: { openrouter: provider(), unique: provider() } });
  assert.throws(() => resolveDesktopModelReference(config, { provider: "openrouter", modelId: "manual" }), /ambiguous/);
  assert.equal(resolveDesktopModelReference(config, { provider: "unique", modelId: "manual" }).provider, legacyCustomProviderId("unique"));
  assert.equal(resolveDesktopModelReference(config, { provider: "openrouter", modelId: "manual" }, true).provider, "openrouter");
  const ref = { provider: "openrouter", modelId: "manual" };
  assert.equal(hasDesktopSessionIdentity([{ type: "model_change", ...ref }, { type: "custom", customType: MODEL_IDENTITY_ENTRY, data: ref }], ref), true);
  assert.equal(hasDesktopSessionIdentity([{ type: "custom", customType: MODEL_IDENTITY_ENTRY, data: ref }, { type: "model_change", ...ref }], ref), false);
});

test("sync adds only explicitly declared manual IDs and does not expand builtin override catalog", async (t) => {
  const available = [{ provider: "openrouter", id: "a" }, { provider: "openrouter", id: "b" }, { provider: "desktop-custom-unit", id: "manual" }];
  const plan = await planEnabledModelsSync({ patterns: ["openrouter/a"], availableModels: available, definedModels: { openrouter: [], "desktop-custom-unit": ["manual"] }, knownProviderIds: ["openrouter", "desktop-custom-unit"] });
  assert.deepEqual(plan.added, ["desktop-custom-unit/manual"]);
  const dir = fixture(t);
  writeFileSync(join(dir, "settings.json"), JSON.stringify({ enabledModels: ["openrouter/curated"] }));
  writeFileSync(join(dir, "models.json"), JSON.stringify({ providers: { openrouter: provider() } }));
  const outcome = await syncEnabledModelsWithModelsConfig({ agentDir: dir });
  assert.deepEqual(outcome.added, [`${legacyCustomProviderId("openrouter")}/manual`]);
  assert.deepEqual(JSON.parse(readFileSync(join(dir, "settings.json"), "utf8")).enabledModels, ["openrouter/curated", `${legacyCustomProviderId("openrouter")}/manual`]);
});

test("BOM, SDK line comments and trailing commas survive reading and refresh", async (t) => {
  const dir = fixture(t), path = join(dir, "models.json");
  const original = '\uFEFF// custom endpoint\n' + JSON.stringify({ providers: { openrouter: provider("http://127.0.0.1:9/v1") } }, null, 2).replace(/\n}$/, ",\n}");
  writeFileSync(path, original);
  const before = readdirSync(tmpdir()).filter(name => name.startsWith(`pi-desktop-model-runtime-${process.pid}-`));
  const config = readModelsConfig(path), id = legacyCustomProviderId("openrouter");
  assert.equal(config.providers[id].baseUrl, "http://127.0.0.1:9/v1");
  const runtime = await createDesktopModelRuntime({ agentDir: dir });
  assert.equal(runtime.getError(), undefined);
  await runtime.refresh({ allowNetwork: false });
  assert.deepEqual(runtime.getModels(id).map(model => model.id), ["manual"]);
  assert.equal(readFileSync(path, "utf8"), original);
  assert.deepEqual(readdirSync(tmpdir()).filter(name => name.startsWith(`pi-desktop-model-runtime-${process.pid}-`)), before);
});
