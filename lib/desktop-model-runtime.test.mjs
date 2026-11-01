import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:http";
import { createJiti } from "jiti";
import { createAgentSession, createExtensionRuntime, ModelRegistry, ModelRuntime, SessionManager, SettingsManager } from "@earendil-works/pi-coding-agent";
const jiti = createJiti(import.meta.url);
const { createDesktopModelRuntime } = await jiti.import("./desktop-model-runtime.ts");
const { normalizeDesktopProviders, resolveDesktopModelReference, resolveDesktopModelPatterns, hasDesktopSessionIdentity, MODEL_IDENTITY_ENTRY } = await jiti.import("./desktop-provider-config.ts");
const { readModelsConfig, writeModelsConfig } = await jiti.import("./models-config-store.ts");
const { planEnabledModelsSync, syncEnabledModelsWithModelsConfig } = await jiti.import("./enabled-models-sync.ts");
const { loadCandidateAuthModelRuntime } = await jiti.import("./auth-model-catalog.ts");
const { resolveVisibleModels } = await jiti.import("./model-scope.ts");
const fixture = (t) => {
  const dir = mkdtempSync(join(tmpdir(), "pi-desktop-identity-test-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
};
const provider = (baseUrl = "http://127.0.0.1:9/v1", apiKey = "fixture-custom-key") => ({ api: "openai-completions", baseUrl, ...(apiKey ? { apiKey } : {}), models: [{ id: "manual" }] });
const oldId = "desktop-custom-legacy-6ec36e05cefe21888689cce9";
const legacyConfig = () => ({ providers: { [oldId]: provider() }, desktopProviderNames: { [oldId]: "哈尔" }, desktopLegacyProviderAliases: { "哈尔": oldId }, desktopModelSelections: { [oldId]: ["manual"] } });

test("user-supplied provider IDs, including built-in names, remain unchanged", () => {
  const input = { providers: { "哈尔": provider(), openrouter: provider(), openai: { models: [] }, anthropic: { modelOverrides: { x: { contextWindow: 123 } } } } };
  assert.deepEqual(normalizeDesktopProviders(input), input);
  assert.notEqual(normalizeDesktopProviders(input), input);
  assert.equal(input.providers["哈尔"].models[0].id, "manual");
  assert.deepEqual(normalizeDesktopProviders(normalizeDesktopProviders(input)), input);
});

test("old hashed and UUID IDs restore their user-entered IDs and selections without changing credentials", () => {
  const input = legacyConfig();
  input.providers["desktop-custom-uuid"] = provider();
  input.desktopProviderNames["desktop-custom-uuid"] = "renamed-provider";
  const config = normalizeDesktopProviders(input);
  assert.deepEqual(Object.keys(config.providers), ["哈尔", "renamed-provider"]);
  assert.deepEqual(config.providers["哈尔"], input.providers[oldId]);
  assert.deepEqual(config.desktopModelSelections, { "哈尔": ["manual"] });
  assert.equal(config.desktopLegacyProviderAliases[oldId], "哈尔");
  assert.equal(config.desktopLegacyProviderAliases["哈尔"], undefined);
  assert.deepEqual(normalizeDesktopProviders(config), config);
  assert.ok(input.providers[oldId]);
});

test("migration refuses duplicate IDs instead of overwriting endpoints; split overrides are retained", () => {
  const input = legacyConfig();
  input.providers["哈尔"] = provider("http://127.0.0.1:8/v1");
  assert.throws(() => normalizeDesktopProviders(input), /Provider ID already exists: 哈尔/);
  const mixed = normalizeDesktopProviders({ providers: { "desktop-custom-unit": provider(), openrouter: { modelOverrides: { builtin: { contextWindow: 100 } } } }, desktopProviderNames: { "desktop-custom-unit": "openrouter" } });
  assert.deepEqual(mixed.providers.openrouter.modelOverrides, { builtin: { contextWindow: 100 } });
  assert.equal(mixed.providers.openrouter.apiKey, "fixture-custom-key");
});

test("built-in name collisions follow the SDK's native catalog and authentication rules", async (t) => {
  const dir = fixture(t), path = join(dir, "models.json");
  const config = { providers: { openrouter: provider() } };
  writeFileSync(path, JSON.stringify(config));
  writeFileSync(join(dir, "auth.json"), JSON.stringify({ openrouter: { type: "api_key", key: "fixture-stored-key" } }));
  const native = await ModelRuntime.create({ modelsPath: path, authPath: join(dir, "auth.json"), modelsStorePath: join(dir, "native-store.json"), allowModelNetwork: false });
  const runtime = await createDesktopModelRuntime({ agentDir: dir, config });
  assert.equal(runtime.getError(), undefined);
  assert.deepEqual(runtime.getModels("openrouter"), native.getModels("openrouter"));
  assert.equal(runtime.getModel("openrouter", "manual").provider, "openrouter");
  assert.deepEqual(await runtime.getAuth(runtime.getModel("openrouter", "manual")), await native.getAuth(native.getModel("openrouter", "manual")));
  const candidate = await loadCandidateAuthModelRuntime(config, dir);
  assert.equal(candidate.getModel("openrouter", "manual").provider, "openrouter");
  assert.ok(!runtime.getModels().some(m => m.provider.startsWith("desktop-custom-")));
});

test("forward aliases survive renames and prototype-like IDs remain ordinary keys", () => {
  const renamed = normalizeDesktopProviders(legacyConfig());
  renamed.providers.renamed = renamed.providers["哈尔"];
  delete renamed.providers["哈尔"];
  renamed.desktopLegacyProviderAliases[oldId] = "renamed";
  assert.equal(normalizeDesktopProviders(renamed).desktopLegacyProviderAliases[oldId], "renamed");
  const special = legacyConfig();
  special.desktopProviderNames[oldId] = "__proto__";
  const normalized = normalizeDesktopProviders(special);
  assert.ok(Object.hasOwn(normalized.providers, "__proto__"));
  assert.equal(normalized.providers.__proto__.apiKey, "fixture-custom-key");
  assert.deepEqual(normalized.desktopModelSelections.__proto__, ["manual"]);
});

test("real SDK request uses the exact Chinese provider ID, configured endpoint, key and headers; child inherits runtime", async (t) => {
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
  const raw = { providers: { "哈尔": { ...provider(baseUrl), headers: { "X-Provider": "custom" }, models: [{ id: "manual", headers: { "X-Model": "manual" }, compat: { supportsDeveloperRole: false } }] } } };
  const runtime = await createDesktopModelRuntime({ agentDir: dir, config: raw });
  const id = "哈尔";
  const model = runtime.getModel(id, "manual");
  const message = await runtime.completeSimple(model, { messages: [{ role: "user", content: "test", timestamp: Date.now() }] }, { maxTokens: 16, maxRetries: 0 });
  assert.equal(message.stopReason, "stop", message.errorMessage);
  assert.equal(message.provider, id);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "/custom/v1/chat/completions");
  assert.equal(calls[0].headers.authorization, "Bearer fixture-custom-key");
  assert.equal(calls[0].headers["x-provider"], "custom");
  assert.equal(calls[0].headers["x-model"], "manual");
  assert.equal(calls[0].body.model, "manual");
  assert.equal(runtime.resolveDesktopModelReference({ provider: id, modelId: "manual" }).provider, id);
  const registry = new ModelRegistry(runtime);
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
});

test("legacy read stays memory-only; save restores CLI-compatible IDs; refresh keeps IDs and cleans projections", async (t) => {
  const dir = fixture(t), path = join(dir, "models.json");
  const original = JSON.stringify(legacyConfig());
  writeFileSync(path, original);
  const config = readModelsConfig(path);
  assert.equal(readFileSync(path, "utf8"), original);
  assert.ok(config.providers["哈尔"]);
  writeModelsConfig(config, path);
  assert.ok(JSON.parse(readFileSync(path, "utf8")).providers["哈尔"]);
  assert.deepEqual(readModelsConfig(path), config);
  const cli = await ModelRuntime.create({ modelsPath: path, authPath: join(dir, "auth.json"), modelsStorePath: join(dir, "cli-store.json"), allowModelNetwork: false });
  assert.equal(cli.getModel("哈尔", "manual").provider, "哈尔");
  const runtime = await createDesktopModelRuntime({ agentDir: dir });
  config.providers["哈尔"].models.push({ id: "second" });
  writeModelsConfig(config, path);
  const projectionPrefix = `pi-desktop-model-runtime-${process.pid}-`;
  const beforeRefresh = readdirSync(tmpdir()).filter(name => name.startsWith(projectionPrefix));
  await Promise.all([runtime.refresh({ allowNetwork: false }), runtime.refresh({ allowNetwork: false })]);
  assert.deepEqual(readdirSync(tmpdir()).filter(name => name.startsWith(projectionPrefix)), beforeRefresh);
  assert.deepEqual(runtime.getModels("哈尔").map(m => m.id), ["manual", "second"]);
  const scope = await resolveVisibleModels(runtime, [`${oldId}/*:high`]);
  assert.deepEqual(scope.visible.map(model => model.provider), ["哈尔", "哈尔"]);
  assert.equal(scope.warnings.length, 0);
});

test("direct references stay direct; legacy Desktop defaults, confirmed sessions and patterns resolve to restored IDs", () => {
  const config = normalizeDesktopProviders(legacyConfig());
  for (const confirmed of [false, true]) {
    assert.equal(resolveDesktopModelReference(config, { provider: oldId, modelId: "manual" }, confirmed).provider, "哈尔");
    assert.equal(resolveDesktopModelReference(config, { provider: "哈尔", modelId: "manual" }, confirmed).provider, "哈尔");
    assert.equal(resolveDesktopModelReference(config, { provider: "openrouter", modelId: "manual" }, confirmed).provider, "openrouter");
  }
  assert.deepEqual(resolveDesktopModelPatterns(config, [`${oldId}/*:high`, "哈尔/manual", "openrouter/*", "manual"]), ["哈尔/*:high", "哈尔/manual", "openrouter/*", "manual"]);
  assert.equal(resolveDesktopModelPatterns(config, undefined), undefined);
  const ref = { provider: "哈尔", modelId: "manual" };
  assert.equal(hasDesktopSessionIdentity([{ type: "model_change", ...ref }, { type: "custom", customType: MODEL_IDENTITY_ENTRY, data: ref }], ref), true);
  assert.equal(hasDesktopSessionIdentity([{ type: "custom", customType: MODEL_IDENTITY_ENTRY, data: ref }, { type: "model_change", ...ref }], ref), false);
});

test("sync adds only declared models using the user's provider ID", async (t) => {
  const available = [{ provider: "openrouter", id: "a" }, { provider: "openrouter", id: "b" }, { provider: "哈尔", id: "manual" }];
  const plan = await planEnabledModelsSync({ patterns: ["openrouter/a"], availableModels: available, definedModels: { openrouter: [], "哈尔": ["manual"] }, knownProviderIds: ["openrouter", "哈尔"] });
  assert.deepEqual(plan.added, ["哈尔/manual"]);
  const dir = fixture(t);
  writeFileSync(join(dir, "settings.json"), JSON.stringify({ enabledModels: ["openrouter/curated"] }));
  writeFileSync(join(dir, "models.json"), JSON.stringify({ providers: { "哈尔": provider() } }));
  const outcome = await syncEnabledModelsWithModelsConfig({ agentDir: dir });
  assert.deepEqual(outcome.added, ["哈尔/manual"]);
  assert.deepEqual(JSON.parse(readFileSync(join(dir, "settings.json"), "utf8")).enabledModels, ["openrouter/curated", "哈尔/manual"]);
});

test("BOM, SDK line comments and trailing commas survive reading and refresh", async (t) => {
  const dir = fixture(t), path = join(dir, "models.json");
  const original = '\uFEFF// custom endpoint\n' + JSON.stringify({ providers: { "哈尔": provider() } }, null, 2).replace(/\n}$/, ",\n}");
  writeFileSync(path, original);
  const before = readdirSync(tmpdir()).filter(name => name.startsWith(`pi-desktop-model-runtime-${process.pid}-`));
  assert.equal(readModelsConfig(path).providers["哈尔"].baseUrl, "http://127.0.0.1:9/v1");
  const runtime = await createDesktopModelRuntime({ agentDir: dir });
  assert.equal(runtime.getError(), undefined);
  await runtime.refresh({ allowNetwork: false });
  assert.deepEqual(runtime.getModels("哈尔").map(model => model.id), ["manual"]);
  assert.equal(readFileSync(path, "utf8"), original);
  assert.deepEqual(readdirSync(tmpdir()).filter(name => name.startsWith(`pi-desktop-model-runtime-${process.pid}-`)), before);
});
