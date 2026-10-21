import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createJiti } from "jiti";
import { createAssistantMessageEventStream, getCurrentSystemPrompt, InMemoryCredentialStore, InMemoryModelsStore } from "@earendil-works/pi-ai";
import { createAgentSessionFromServices, createAgentSessionServices, createEventBus, DefaultResourceLoader, ModelRuntime, ProjectTrustStore, SessionManager, SettingsManager } from "@earendil-works/pi-coding-agent";

const jiti = createJiti(import.meta.url);
const { createBuiltinSessionExtensions, isLegacySessionExtension } = await jiti.import("./session-extensions-builtin.ts");
const { createAgentExtensionPolicy } = await jiti.import("./desktop-session-extensions.ts");
const { filteredSubagentLoaderOptions } = await jiti.import("./extension-loader-options.ts");
const { FilteredResourceLoader } = await jiti.import("./filtered-resource-loader.ts");
const { createDesktopCodemodeExtension } = await jiti.import("./codemode.ts");
const { AgentSessionWrapper } = await jiti.import("./rpc-manager.ts");
const { CODEMODE_USAGE_RULES } = await jiti.import("../local-plugins/pi-shared-extensions/src/session-extensions/codemode-preference.ts");
const { default: responsesInstructions } = await jiti.import("../local-plugins/pi-shared-extensions/src/session-extensions/responses-instructions/index.ts");
const { default: modelThinkingMemory } = await jiti.import("../local-plugins/pi-shared-extensions/src/session-extensions/model-thinking-memory.ts");
const ids = ["responses-instructions", "codemode-preference", "model-thinking-memory"];

async function directories(t) {
  const root = await mkdtemp(join(tmpdir(), "pi-session-builtins-"));
  const cwd = join(root, "project"), agentDir = join(root, "agent");
  await mkdir(cwd); await mkdir(agentDir);
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  return { root, cwd, agentDir };
}

function hooks(factory, agentDir, api = {}) {
  const handlers = new Map();
  factory({ on(name, handler) { handlers.set(name, handler); }, ...api }, agentDir);
  return handlers;
}

async function fixture(t, { disabled = [], noExtensions = false, legacy = true } = {}) {
  const { root, cwd, agentDir } = await directories(t);
  const path = join(agentDir, "settings.json");
  await writeFile(path, JSON.stringify({ defaultTools: ["+codemode"], extensions: disabled.map(id => `-builtin:${id}`), compaction: { enabled: false }, retry: { enabled: false } }));
  if (legacy) {
    await mkdir(join(agentDir, "extensions", "responses-instructions"), { recursive: true });
    for (const id of ids) {
      const target = id === "responses-instructions" ? join(agentDir, "extensions", id, "index.js") : join(agentDir, "extensions", `${id}.js`);
      await writeFile(target, `throw new Error("Legacy ${id} must never be imported"); export default function() {}`);
    }
  }
  const runtime = await ModelRuntime.create({ credentials: new InMemoryCredentialStore(), modelsStore: new InMemoryModelsStore(), modelsPath: null, refreshOnCreate: false });
  const requests = [];
  runtime.registerProvider("builtin-local", {
    api: "builtin-local-api", baseUrl: "https://builtin.invalid", apiKey: "fixture-only",
    models: [{ id: "mock", name: "Mock", reasoning: true, input: ["text"], cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, contextWindow: 32768, maxTokens: 2048 }],
    streamSimple(model, context) {
      const stream = createAssistantMessageEventStream(); requests.push(structuredClone(context));
      queueMicrotask(() => {
        const message = { role: "assistant", api: model.api, provider: model.provider, model: model.id, content: [{ type: "text", text: "local response" }], stopReason: "stop", timestamp: Date.now(), usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } } };
        stream.push({ type: "start", partial: { ...message, content: [], stopReason: "pending" } });
        stream.push({ type: "done", reason: "stop", message }); stream.end();
      });
      return stream;
    },
  });
  const settingsManager = SettingsManager.create(cwd, agentDir);
  const options = { cwd, agentDir, settingsManager, eventBus: createEventBus(), noExtensions,
    noSkills: true, noPromptTemplates: true, noThemes: true, noContextFiles: true,
    extensionFactories: [createDesktopCodemodeExtension(), ...createBuiltinSessionExtensions(agentDir)] };
  const filtered = await filteredSubagentLoaderOptions(options, settingsManager);
  const services = await createAgentSessionServices({ cwd, agentDir, settingsManager, modelRuntime: runtime, resourceLoaderOptions: filtered });
  const loader = new FilteredResourceLoader(options, { loader: services.resourceLoader, extensionPaths: filtered.additionalExtensionPaths });
  services.resourceLoader = loader;
  assert.deepEqual(loader.getExtensions().errors, []);
  const { session } = await createAgentSessionFromServices({ services, model: runtime.getModel("builtin-local", "mock"), sessionManager: SessionManager.inMemory(cwd) });
  const wrapper = new AgentSessionWrapper(session); wrapper.start(); wrapper.beginExtensionBinding(); await wrapper.waitUntilReady();
  wrapper.setActiveToolSelection(["read", "bash", "edit", "write"]);
  t.after(async () => { await session.abort(); await wrapper.shutdown(); });
  const prompt = async () => {
    await wrapper.send({ type: "prompt", message: "Reply locally" }); await session.waitForIdle();
    return getCurrentSystemPrompt(requests.at(-1).messages);
  };
  return { root, cwd, agentDir, path, loader, wrapper, session, prompt };
}

test("real SDK startup/reload switches each builtin independently and never imports old copies", { timeout: 30000 }, async t => {
  const { path, loader, wrapper, session, prompt } = await fixture(t);
  const loaded = () => loader.getExtensions().extensions.map(e => e.path);
  for (const id of ids) assert.equal(loaded().filter(path => path === `builtin:${id}`).length, 1);
  let text = await prompt();
  for (const rule of CODEMODE_USAGE_RULES) assert.equal(text.split(rule).length - 1, 1);
  for (const id of ids) {
    const settings = JSON.parse(await readFile(path, "utf8"));
    await writeFile(path, JSON.stringify({ ...settings, extensions: [`-builtin:${id}`] }));
    await wrapper.send({ type: "reload" });
    assert.deepEqual(loader.getExtensions().errors, []);
    assert.equal(loaded().includes(`builtin:${id}`), false);
    for (const other of ids.filter(value => value !== id)) assert.ok(loaded().includes(`builtin:${other}`));
    assert.equal(session.getAllTools().filter(tool => tool.name === "codemode").length, 1);
    assert.ok(session.getActiveToolNames().includes("codemode"));
    if (id === "codemode-preference") {
      text = await prompt();
      for (const rule of CODEMODE_USAGE_RULES) assert.ok(!text.includes(rule));
    }
  }
  const settings = JSON.parse(await readFile(path, "utf8"));
  await writeFile(path, JSON.stringify({ ...settings, extensions: [] }));
  await wrapper.send({ type: "reload" });
  text = await prompt();
  for (const rule of CODEMODE_USAGE_RULES) assert.equal(text.split(rule).length - 1, 1);
});

test("disabled at startup does not fall back to legacy copies; noExtensions excludes all three", { timeout: 20000 }, async t => {
  for (const options of [{ disabled: ids }, { noExtensions: true }]) {
    const { loader } = await fixture(t, options);
    assert.deepEqual(loader.getExtensions().errors, []);
    for (const id of ids) assert.ok(!loader.getExtensions().extensions.some(entry => entry.path === `builtin:${id}`));
  }
});

test("trusted project overrides and child extension whitelist retain ordinary builtin policy", async t => {
  const { cwd, agentDir } = await directories(t);
  await mkdir(join(cwd, ".pi"));
  await writeFile(join(cwd, ".pi", "settings.json"), JSON.stringify({ extensions: ["+builtin:responses-instructions", "-builtin:model-thinking-memory"] }));
  await writeFile(join(agentDir, "settings.json"), JSON.stringify({ extensions: ["-builtin:responses-instructions"] }));
  const options = { cwd, agentDir, settingsManager: SettingsManager.create(cwd, agentDir), noSkills: true, noPromptTemplates: true, noThemes: true, noContextFiles: true, extensionFactories: createBuiltinSessionExtensions(agentDir) };
  let filtered = await filteredSubagentLoaderOptions(options, options.settingsManager);
  assert.deepEqual(filtered.additionalExtensionPaths.sort(), ["builtin:codemode-preference", "builtin:model-thinking-memory"]);
  new ProjectTrustStore(agentDir).set(cwd, true);
  filtered = await filteredSubagentLoaderOptions(options, options.settingsManager);
  assert.deepEqual(filtered.additionalExtensionPaths.sort(), ["builtin:codemode-preference", "builtin:responses-instructions"]);
  const loader = new DefaultResourceLoader(filtered); await loader.reload();
  const loaded = loader.getExtensions(); assert.deepEqual(loaded.errors, []);
  assert.deepEqual(createAgentExtensionPolicy(false, undefined, cwd)(loaded).extensions, []);
  assert.deepEqual(createAgentExtensionPolicy(["codemode-preference"], undefined, cwd)(loaded).extensions.map(entry => entry.path), ["builtin:codemode-preference"]);
});

test("legacy identity recognizes exact Windows and directory names without broad prefix matches", () => {
  for (const id of ids) {
    for (const path of [`C:\\agent\\extensions\\${id}.ts`, `/agent/extensions/${id}/index.ts`, `/agent/extensions/${id}.js`]) assert.ok(isLegacySessionExtension(path, ids), path);
    for (const path of [`builtin:${id}`, `/agent/extensions/custom-${id}.ts`]) assert.equal(isLegacySessionExtension(path, ids), false, path);
    assert.equal(isLegacySessionExtension(`/agent/extensions/${id}.ts`, []), false);
  }
});

test("Responses transform uses preserved config, session reload and once-only config errors", async t => {
  const { agentDir } = await directories(t);
  const config = join(agentDir, "extensions", "responses-instructions", "config.json");
  await mkdir(join(agentDir, "extensions", "responses-instructions"), { recursive: true });
  const payload = { input: [{ role: "developer", content: "Exact system" }, { role: "user", content: "hello" }] };
  const notices = [];
  const ctx = { model: { api: "openai-responses", provider: "local" }, getSystemPrompt: () => "Exact system", ui: { notify: (...args) => notices.push(args) } };
  const handlers = hooks(responsesInstructions, agentDir);
  assert.deepEqual(handlers.get("before_provider_request")({ payload }, ctx), { instructions: "Exact system", input: [payload.input[1]] });
  assert.equal(payload.input.length, 2, "the original payload is not mutated");
  await writeFile(config, JSON.stringify({ enabled: true, excludedProviders: ["local"], unknown: 1 }));
  handlers.get("session_start")();
  assert.equal(handlers.get("before_provider_request")({ payload }, ctx), undefined);
  await writeFile(config, "{"); handlers.get("session_start")();
  for (let i = 0; i < 2; i++) assert.equal(handlers.get("before_provider_request")({ payload }, ctx), undefined);
  assert.equal(notices.length, 1);
});

test("thinking memory keeps original ledger, final manual selection wins and shutdown flushes", async t => {
  const { agentDir } = await directories(t);
  const path = join(agentDir, "model-thinking-levels.json");
  await writeFile(path, JSON.stringify({ "local/a": "medium", "other/b": "low" }));
  let level = "low";
  const ctx = { model: { provider: "local", id: "a" }, hasUI: false };
  let handlers;
  handlers = hooks(modelThinkingMemory, agentDir, { getThinkingLevel: () => level, setThinkingLevel(value) { level = value; handlers.get("thinking_level_select")({ level: value }, ctx); } });
  handlers.get("session_start")({}, ctx); assert.equal(level, "medium");
  handlers.get("thinking_level_select")({ level: "high" }, ctx);
  handlers.get("thinking_level_select")({ level: "medium" }, ctx);
  await new Promise(resolve => setTimeout(resolve, 200));
  assert.equal(JSON.parse(await readFile(path, "utf8"))["local/a"], "medium");
  handlers.get("thinking_level_select")({ level: "high" }, ctx);
  handlers.get("session_shutdown")();
  assert.deepEqual(JSON.parse(await readFile(path, "utf8")), { "local/a": "high", "other/b": "low" });
  level = "low";
  handlers.get("session_start")({}, ctx); assert.equal(level, "high");
});
