import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createJiti } from "jiti";
import { createEventBus, DefaultResourceLoader, SettingsManager, ProjectTrustStore } from "@earendil-works/pi-coding-agent";
const { filteredSubagentLoaderOptions: filter } = await createJiti(import.meta.url).import("./extension-loader-options.ts");
const { registerSubagentPluginHost, createSubagentExtension } = await createJiti(import.meta.url).import("./subagent-extension.ts");
const dependencies = { async bindChild() {}, async shutdownChild() {}, invalidate() {} };
async function fixture(fn) {
  const root = await mkdtemp(join(tmpdir(), "pi-plugin-discovery-"));
  const state = { root, cwd: join(root, "project"), agentDir: join(root, "agent"), programRoot: join(root, "program") };
  for (const path of [state.cwd, state.agentDir, state.programRoot]) await mkdir(path);
  state.manifestPath = join(state.programRoot, "builtin", "builtin-plugins.json");
  await mkdir(join(state.programRoot, "builtin"));
  await writeFile(state.manifestPath, JSON.stringify({ schema: 1, plugins: [] }));
  const oldHome = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };
  process.env.HOME = root; process.env.USERPROFILE = root;
  try { await fn(state); } finally {
    for (const [key, value] of Object.entries(oldHome)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
    await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}
async function provider(root, name, version = 1, source = 'throw new Error("PROVIDER_FACTORY_EXECUTED");') {
  const dir = join(root, name);
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, "package.json"), JSON.stringify({ name, pi: { extensions: ["./extension.ts"], desktop: { subagents: { protocolVersion: version, role: "executor" } } } }));
  await writeFile(join(dir, "extension.ts"), source);
  return dir;
}
function options(state, packages = []) {
  const settingsManager = SettingsManager.inMemory({ packages });
  const eventBus = createEventBus();
  registerSubagentPluginHost(eventBus, state.cwd, dependencies);
  return { cwd: state.cwd, agentDir: state.agentDir, settingsManager, eventBus, extensionFactories: [createSubagentExtension(state.cwd, dependencies)] };
}
const select = (state, options) => filter(options, options.settingsManager, { manifestPath: state.manifestPath });

test("an empty official manifest does not scan bundled runtimes; user copies need package enablement", () => fixture(async s => {
  await provider(s.cwd, "local-plugins/pi-subagents");
  assert.deepEqual((await select(s, options(s))).additionalExtensionPaths, []);
  const user = await provider(s.agentDir, "local-plugins/my-executor");
  assert.deepEqual((await select(s, options(s))).additionalExtensionPaths, []);
  assert.deepEqual((await select(s, options(s, [user]))).additionalExtensionPaths, [join(user, "extension.ts")]);
}));
test("official executor is selected from the manifest, shadows user copies, and obeys its independent switch", () => fixture(async s => {
  const official = await provider(join(s.programRoot, "builtin"), "pi-subagents", 1, "export default function() {}");
  await writeFile(s.manifestPath, JSON.stringify({ schema: 1, plugins: [{ id: "pi-subagents", name: "Subagents", packageName: "pi-subagents", version: "1.0.0",
    entry: "builtin/pi-subagents/extension.ts", defaultEnabled: true, resources: { extensions: 1, skills: 0, prompts: 0, themes: 0 } }] }));
  const copy = await provider(s.root, "user-copy");
  await writeFile(join(copy, "package.json"), JSON.stringify({ name: "@user/pi-subagents", pi: { extensions: ["./extension.ts"], desktop: { subagents: { protocolVersion: 1, role: "executor" } } } }));
  const o = options(s, [copy]);
  assert.deepEqual((await select(s, o)).additionalExtensionPaths, [join(official, "extension.ts")]);
  await writeFile(join(s.agentDir, "settings.json"), JSON.stringify({ officialPlugins: { "pi-subagents": false } }));
  assert.deepEqual((await select(s, o)).additionalExtensionPaths, []);
  await writeFile(join(s.agentDir, "settings.json"), JSON.stringify({ officialPlugins: { "pi-subagents": true } }));
  const other = await provider(s.root, "another-executor");
  await assert.rejects(select(s, options(s, [other])), /Only one/);
}));
test("noExtensions, path exclusions and package filters suppress executors without special switches", () => fixture(async s => {
  const pkg = await provider(s.root, "executor");
  const entry = join(pkg, "extension.ts");
  const disabled = options(s, [pkg]); disabled.noExtensions = true;
  assert.deepEqual((await select(s, disabled)).additionalExtensionPaths, []);
  for (const extensions of [["-" + entry], ["!" + entry]]) {
    const o = options(s); o.settingsManager = SettingsManager.inMemory({ packages: [pkg], extensions });
    assert.deepEqual((await select(s, o)).additionalExtensionPaths, []);
  }
  const o = options(s, [{ source: pkg, extensions: [] }]);
  assert.deepEqual((await select(s, o)).additionalExtensionPaths, []);
}));
test("obsolete builtin and agent enable switches do not gate configured disk providers", () => fixture(async s => {
  await mkdir(join(s.agentDir, "agents"));
  await writeFile(join(s.agentDir, "agents", "settings.json"), JSON.stringify({ builtInEnabled: false }));
  const pkg = await provider(s.root, "executor");
  const o = options(s); o.settingsManager = SettingsManager.inMemory({ packages: [pkg], extensions: ["-builtin:pi-subagents"] });
  assert.deepEqual((await select(s, o)).additionalExtensionPaths, [join(pkg, "extension.ts")]);
}));
test("same executor deduplicates; two different providers or unsupported protocols fail before import", () => fixture(async s => {
  const a = await provider(s.root, "executor-a"), b = await provider(s.root, "executor-b");
  const same = options(s, [a]); same.additionalExtensionPaths = [join(a, "extension.ts"), join(a, "extension.ts")];
  assert.deepEqual((await select(s, same)).additionalExtensionPaths, [join(a, "extension.ts")]);
  await assert.rejects(select(s, options(s, [a, b])), /Only one/);
  const invalid = await provider(s.root, "future-executor", 9);
  await assert.rejects(select(s, options(s, [invalid])), /Unsupported/);
}));
test("untrusted project stays inert and becomes selectable only after trust", () => fixture(async s => {
  const pkg = await provider(join(s.cwd, ".pi"), "executor");
  await writeFile(join(s.cwd, ".pi", "settings.json"), JSON.stringify({ packages: [pkg] }));
  const o = options(s); o.settingsManager = SettingsManager.create(s.cwd, s.agentDir);
  assert.deepEqual((await select(s, o)).additionalExtensionPaths, []);
  new ProjectTrustStore(s.agentDir).set(s.cwd, true);
  assert.deepEqual((await select(s, o)).additionalExtensionPaths, [join(pkg, "extension.ts")]);
}));
test("a selected provider failure remains visible and never starts a fallback executor", () => fixture(async s => {
  const pkg = await provider(s.root, "broken-executor");
  const o = options(s, [pkg]);
  const loader = new DefaultResourceLoader(await select(s, o)); await loader.reload();
  const result = loader.getExtensions();
  assert.ok(result.errors.some(error => /PROVIDER_FACTORY_EXECUTED/.test(error.error)));
  assert.ok(result.errors.some(error => /fallback is disabled/.test(error.error)));
  assert.equal(result.extensions.flatMap(extension => [...extension.tools.keys()]).length, 0);
}));
