import assert from "node:assert/strict";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import test from "node:test";
import { AssistantMessageEventStream } from "@earendil-works/pi-ai";
import { getBuiltinModels } from "@earendil-works/pi-ai/providers/all";
import { createAgentSession, createExtensionRuntime, ModelRegistry, SessionManager, SettingsManager } from "@earendil-works/pi-coding-agent";
import { transform } from "esbuild";
import { createOfficialPluginFixture } from "../tests/helpers/official-plugin-fixture.mjs";

const fixture = await createOfficialPluginFixture({ entryPoints: ["lib/subagents.ts", "lib/desktop-model-runtime.ts", "builtin/pi-subagents/src/agent-runner.ts", "builtin/pi-subagents/src/model-resolver.ts", "builtin/pi-subagents/src/model-fallback.ts", "builtin/pi-subagents/src/custom-agents.ts", "builtin/pi-subagents/src/agent-file-toggle.ts"] });
const { saveSubagentProfile, listSubagentProfileSources, createDesktopModelRuntime, resolveDefaultModel, resolveModel, createModelFallback, readAgentConfigFile, serializeAgentFile } = fixture.backend;
test.after(() => fixture.dispose());
const cwd = join(fixture.root, "project");
await mkdir(cwd);
const builtin = getBuiltinModels("openrouter")[0];
const ref = `openrouter/${builtin.id}`;
const legacyCustomId = "desktop-custom-legacy-haer";
const config = { providers: { openrouter: { api: "openai-completions", baseUrl: "http://127.0.0.1:1/forbidden", apiKey: "fixture-custom-key", models: [{ id: builtin.id }] }, [legacyCustomId]: { api: "openai-completions", baseUrl: "http://127.0.0.1:1/forbidden", apiKey: "fixture-other-key", models: [{ id: builtin.id }] } }, desktopProviderNames: { [legacyCustomId]: "哈尔" } };
await writeFile(join(fixture.agentDir, "auth.json"), JSON.stringify({ openrouter: { type: "api_key", key: "fixture-builtin-key" } }));
const runtime = await createDesktopModelRuntime({ agentDir: fixture.agentDir, config });
const registry = new ModelRegistry(runtime);
const calls = [];
const usage = { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
function stream(model) {
  calls.push(model.provider);
  const result = new AssistantMessageEventStream();
  queueMicrotask(() => { result.push({ type: "done", reason: "stop", message: { role: "assistant", content: [{ type: "text", text: "OK" }], api: model.api, provider: model.provider, model: model.id, usage, stopReason: "stop", timestamp: Date.now() } }); result.end(); });
  return result;
}
runtime.registerProvider("openrouter", { api: "openai-completions", baseUrl: "http://127.0.0.1:1/forbidden", apiKey: "fixture-builtin-key", models: [{ ...builtin, api: "openai-completions" }], streamSimple: stream });
const loader = {
  getExtensions: () => ({ extensions: [], errors: [], runtime: createExtensionRuntime() }),
  getSkills: () => ({ skills: [], diagnostics: [] }), getPrompts: () => ({ prompts: [], diagnostics: [] }),
  getThemes: () => ({ themes: [], diagnostics: [] }), getAgentsFiles: () => ({ agentsFiles: [] }),
  getSystemPrompt: () => "fixture", getSystemPromptSource: () => undefined, getAppendSystemPrompt: () => [],
  getAppendSystemPromptSources: () => [], extendResources: () => {}, reload: async () => {},
};
async function sessionFor(model) {
  return (await createAgentSession({ cwd, agentDir: fixture.agentDir, modelRuntime: runtime, model, resourceLoader: loader, settingsManager: SettingsManager.inMemory({ compaction: { enabled: false }, retry: { enabled: false } }), sessionManager: SessionManager.inMemory(cwd), tools: [] })).session;
}
const source = await readFile(new URL("../components/AgentsConfig.tsx", import.meta.url), "utf8");
const helpers = source.slice(source.indexOf("function editableProfile("), source.indexOf("function profileKey("));
const { code } = await transform(`${helpers}\nexport { editableProfile, withProfileModelSelection };`, { loader: "tsx", format: "esm" });
const { editableProfile, withProfileModelSelection } = await import(`data:text/javascript;base64,${Buffer.from(code).toString("base64")}`);
function profile(name) { return { name, displayName: name, description: "fixture", systemPrompt: "fixture", tools: [], loadSkills: false, loadExtensions: false, model: ref, fallbackModel: ref, inheritContext: false, runInBackground: false, promptMode: "replace", enabled: true }; }

test("UI reselection survives save, native load and runtime main/fallback execution in every scope", async () => {
  for (const scope of ["builtin", "global", "project"]) {
    const old = saveSubagentProfile(cwd, scope, profile(`identity-${scope}`));
    const legacy = readAgentConfigFile(old.filePath, "global", true);
    assert.equal(legacy.modelIdentityVersion, undefined);
    assert.equal(resolveDefaultModel(undefined, registry, legacy.model, legacy.modelIdentityVersion).provider, "openrouter");
    const main = withProfileModelSelection(editableProfile(old), "model", ref);
    const selected = withProfileModelSelection(main, "fallbackModel", ref);
    const saved = saveSubagentProfile(cwd, scope, selected);
    const loaded = readAgentConfigFile(saved.filePath, "global", true);
    assert.equal(loaded.modelIdentityVersion, 1);
    assert.equal(loaded.fallbackModelIdentityVersion, 1);
    const listed = listSubagentProfileSources(cwd).find(p => p.name === selected.name);
    assert.equal(listed.modelIdentityVersion, 1);
    assert.equal(listed.fallbackModelIdentityVersion, 1);
    assert.match(serializeAgentFile(loaded), /modelIdentityVersion: 1/);
    assert.match(serializeAgentFile(loaded), /fallbackModelIdentityVersion: 1/);
    const resolved = resolveDefaultModel(undefined, registry, loaded.model, loaded.modelIdentityVersion);
    assert.equal(resolved.provider, "openrouter");
    const session = await sessionFor(resolved);
    try {
      await session.prompt("main");
      const originalPrompt = session.prompt.bind(session);
      let first = true;
      session.prompt = async (...args) => { if (first) { first = false; throw new Error("No API key for original/model"); } return originalPrompt(...args); };
      // Start on a different real model so fallback must commit a switch.
      await session.setModel(runtime.getModel("哈尔", builtin.id));
      await createModelFallback(session, { fallbackModel: loaded.fallbackModel, fallbackModelIdentityVersion: loaded.fallbackModelIdentityVersion, modelRegistry: registry, cwd, agentLabel: loaded.name })("fallback");
      assert.equal(session.model.provider, "openrouter");
      assert.equal(session.messages.at(-1).stopReason, "stop");
      const cleared = saveSubagentProfile(cwd, scope, withProfileModelSelection(withProfileModelSelection(selected, "model"), "fallbackModel"));
      assert.equal(cleared.modelIdentityVersion, undefined);
      assert.equal(cleared.fallbackModelIdentityVersion, undefined);
    } finally { session.dispose(); }
  }
  assert.deepEqual(calls, Array(6).fill("openrouter"));
});

test("user IDs and historical Desktop IDs work without version markers for main and fallback models", async () => {
  const custom = runtime.getModel("哈尔", builtin.id);
  assert.equal(resolveDefaultModel(undefined, registry, `${custom.provider}/${custom.id}`).provider, "哈尔");
  assert.equal(resolveModel(`${legacyCustomId}/${builtin.id}`, registry).provider, "哈尔");
  assert.equal(resolveModel(ref, registry).provider, "openrouter");
  let attempts = 0;
  const session = { model: custom, messages: [], prompt: async () => { if (++attempts === 1) throw new Error("No API key for original/model"); }, setModel: async model => { session.model = model; } };
  await createModelFallback(session, { fallbackModel: ref, modelRegistry: registry, cwd, agentLabel: "old" })("task");
  assert.equal(attempts, 2);
  assert.equal(session.model.provider, "openrouter");
});

test("non-Desktop ignores version metadata and retains fuzzy/inherit resolution", () => {
  const plain = { find: (p, id) => p === builtin.provider && id === builtin.id ? builtin : undefined, getAll: () => [builtin], getAvailable: () => [builtin] };
  assert.equal(resolveModel(builtin.id, plain, 1), builtin);
  assert.equal(resolveDefaultModel(builtin, plain, "missing/model", 1), builtin);
});

test("unrelated saves preserve confirmed identities while malformed versions never confirm", async () => {
  const saved = saveSubagentProfile(cwd, "project", { ...profile("preserved"), modelIdentityVersion: 1, fallbackModelIdentityVersion: 1 });
  const { modelIdentityVersion, fallbackModelIdentityVersion, ...legacy } = saved;
  const preserved = saveSubagentProfile(cwd, "project", { ...legacy, description: "changed description" });
  assert.equal(preserved.modelIdentityVersion, 1);
  assert.equal(preserved.fallbackModelIdentityVersion, 1);
  assert.throws(() => saveSubagentProfile(cwd, "project", { ...preserved, modelIdentityVersion: 2 }), /identity version must be 1/);
  const invalid = join(cwd, "invalid.md");
  await writeFile(invalid, `---\nmodel: ${ref}\nmodelIdentityVersion: "1"\nfallback_model: ${ref}\nfallbackModelIdentityVersion: 2\n---\nfixture`);
  const loaded = readAgentConfigFile(invalid, "project", true);
  assert.equal(loaded.modelIdentityVersion, undefined);
  assert.equal(loaded.fallbackModelIdentityVersion, undefined);
});

test("save drops stale identity markers when an unversioned client changes the model string", () => {
  const saved = saveSubagentProfile(cwd, "project", { ...profile("stale"), modelIdentityVersion: 1, fallbackModelIdentityVersion: 1 });
  const { modelIdentityVersion, fallbackModelIdentityVersion, ...legacy } = saved;
  const changed = saveSubagentProfile(cwd, "project", { ...legacy, model: "other/model", fallbackModel: "other/fallback" });
  assert.equal(changed.modelIdentityVersion, undefined);
  assert.equal(changed.fallbackModelIdentityVersion, undefined);
});
