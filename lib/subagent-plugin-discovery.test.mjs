import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import test from "node:test";
import { build } from "esbuild";
import { createEventBus, DefaultResourceLoader, SettingsManager, ProjectTrustStore } from "@earendil-works/pi-coding-agent";

const adapterDir = await mkdtemp(new URL("../.tmp-subagent-discovery-", import.meta.url));
const file = join(adapterDir, "adapter.mjs");
await build({ entryPoints: ["lib/subagent-extension.ts"], outfile: file, bundle: true, format: "esm", platform: "node", target: "node24", external: ["@earendil-works/*"], banner: { js: 'import { createRequire } from "node:module"; globalThis.require = createRequire(import.meta.url);' } });
const { filteredSubagentLoaderOptions: filterOptions, registerSubagentPluginHost, createSubagentExtension } = await import(pathToFileURL(file));
const filteredSubagentLoaderOptions = (options, settings, pluginOptions = { defaultPlugin: false }) => filterOptions(options, settings, pluginOptions);
test.after(() => rm(adapterDir, { recursive: true, force: true }));
const dependencies = { async bindChild() {}, async shutdownChild() {}, invalidate() {} };
test("default executor is discovered beside the host, never the session cwd", () => fixture(async state => {
  await provider(state.cwd, "local-plugins/pi-subagents");
  const root = options(state, []);
  const entry = resolve("local-plugins/pi-subagents/extension.ts");
  assert.deepEqual((await filteredSubagentLoaderOptions(root, root.settingsManager, {})).additionalExtensionPaths, [entry]);
  root.noExtensions = true;
  assert.deepEqual((await filteredSubagentLoaderOptions(root, root.settingsManager, {})).additionalExtensionPaths, [entry]);
  const child = options(state, [], false);
  assert.deepEqual((await filteredSubagentLoaderOptions(child, child.settingsManager, {})).additionalExtensionPaths, []);
}));
test("missing or explicitly disabled default never registers a fallback executor", () => fixture(async state => {
  for (const config of [{ defaultPlugin: false }, { defaultPlugin: join(state.root, "absent") }, { moduleUrl: pathToFileURL(join(state.root, "isolated", "adapter.mjs")) }]) {
    const root = options(state, []);
    const selected = await filteredSubagentLoaderOptions(root, root.settingsManager, config);
    assert.deepEqual(selected.additionalExtensionPaths, []);
    const loader = new DefaultResourceLoader(selected);
    await loader.reload();
    assert.deepEqual(loader.getExtensions().errors, []);
    assert.equal(loader.getExtensions().extensions.flatMap(extension => [...extension.tools.keys()]).length, 0);
  }
}));
test("default respects legacy switches, exact and glob exclusions, and package filters", () => fixture(async state => {
  const entry = resolve("local-plugins/pi-subagents/extension.ts");
  const pkg = resolve("local-plugins/pi-subagents");
  for (const settings of [
    { extensions: ["-builtin:pi-subagents"] },
    { extensions: ["!builtin:pi-subagents"] },
    { extensions: ["-" + entry] },
    { extensions: ["!" + entry] },
    { extensions: ["!**/pi-subagents/extension.ts"] },
    { packages: [{ source: pkg, extensions: [] }] },
  ]) {
    const root = { ...options(state, []), settingsManager: SettingsManager.inMemory(settings) };
    assert.deepEqual((await filteredSubagentLoaderOptions(root, root.settingsManager, {})).additionalExtensionPaths, [], JSON.stringify(settings));
  }
  const root = { ...options(state, []), disabledBuiltinExtensions: ["pi-subagents"] };
  assert.deepEqual((await filteredSubagentLoaderOptions(root, root.settingsManager, {})).additionalExtensionPaths, []);
}));
test("default cannot override the existing feature switch", () => fixture(async state => {
  await mkdir(join(state.agentDir, "agents"));
  await writeFile(join(state.agentDir, "agents", "settings.json"), JSON.stringify({ builtInEnabled: false }));
  const root = options(state, []);
  assert.deepEqual((await filteredSubagentLoaderOptions(root, root.settingsManager, {})).additionalExtensionPaths, []);
}));

async function fixture(fn) {
  const root = await mkdtemp(join(tmpdir(), "pi-plugin-discovery-"));
  const old = process.env.PI_CODING_AGENT_DIR;
  const agentDir = join(root, "agent"), cwd = join(root, "project");
  await mkdir(agentDir); await mkdir(cwd);
  process.env.PI_CODING_AGENT_DIR = agentDir;
  try { await fn({ root, cwd, agentDir }); }
  finally {
    if (old === undefined) delete process.env.PI_CODING_AGENT_DIR; else process.env.PI_CODING_AGENT_DIR = old;
    await rm(root, { recursive: true, force: true });
  }
}
async function provider(root, name, protocolVersion = 1, source = 'throw new Error("PROVIDER_FACTORY_EXECUTED");') {
  const dir = join(root, name);
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, "package.json"), JSON.stringify({ name, pi: { extensions: ["./extension.ts"], desktop: { subagents: { protocolVersion, role: "executor" } } } }));
  await writeFile(join(dir, "extension.ts"), source);
  return dir;
}
function options(state, packages, owns = true) {
  const settingsManager = SettingsManager.inMemory({ packages });
  const eventBus = createEventBus();
  registerSubagentPluginHost(eventBus, state.cwd, dependencies);
  return { cwd: state.cwd, agentDir: state.agentDir, settingsManager, eventBus, extensionFactories: owns ? [createSubagentExtension(state.cwd, dependencies)] : [] };
}
test("one declared executor supplies execution; ordinary children do not import it", () => fixture(async state => {
  const pkg = await provider(state.root, "renamed-executor");
  const root = options(state, [pkg]);
  const selected = await filteredSubagentLoaderOptions(root, root.settingsManager);
  assert.deepEqual(selected.additionalExtensionPaths, [join(pkg, "extension.ts")]);
  const child = options(state, [pkg], false);
  assert.deepEqual((await filteredSubagentLoaderOptions(child, child.settingsManager)).additionalExtensionPaths, []);
}));
test("ambiguous and incompatible providers fail before any factory executes", () => fixture(async state => {
  const a = await provider(state.root, "executor-a");
  const b = await provider(state.root, "executor-b");
  const ambiguous = options(state, [a, b]);
  await assert.rejects(filteredSubagentLoaderOptions(ambiguous, ambiguous.settingsManager), /Only one/);
  const invalid = await provider(state.root, "future-executor", 9);
  const incompatible = options(state, [invalid]);
  await assert.rejects(filteredSubagentLoaderOptions(incompatible, incompatible.settingsManager), /Unsupported/);
}));
test("disabled feature suppresses plugin imports without changing legacy settings", () => fixture(async state => {
  await mkdir(join(state.agentDir, "agents"));
  await writeFile(join(state.agentDir, "agents", "settings.json"), JSON.stringify({ builtInEnabled: false }));
  const pkg = await provider(state.root, "disabled-executor");
  const root = options(state, [pkg]);
  assert.deepEqual((await filteredSubagentLoaderOptions(root, root.settingsManager)).additionalExtensionPaths, []);
}));
test("untrusted project provider remains inert and trusted project provider is selectable", () => fixture(async state => {
  const pkg = await provider(join(state.cwd, ".pi"), "local-executor");
  await writeFile(join(state.cwd, ".pi", "settings.json"), JSON.stringify({ packages: [pkg] }));
  const settingsManager = SettingsManager.create(state.cwd, state.agentDir);
  const root = { ...options(state, []), settingsManager };
  assert.deepEqual((await filteredSubagentLoaderOptions(root, settingsManager)).additionalExtensionPaths, []);
  new ProjectTrustStore(state.agentDir).set(state.cwd, true);
  assert.deepEqual((await filteredSubagentLoaderOptions(root, settingsManager)).additionalExtensionPaths, [join(pkg, "extension.ts")]);
}));
test("a selected provider load error never silently starts another executor", () => fixture(async state => {
  const pkg = await provider(state.root, "broken-executor");
  const root = options(state, [pkg]);
  const loader = new DefaultResourceLoader(await filteredSubagentLoaderOptions(root, root.settingsManager));
  await loader.reload();
  const result = loader.getExtensions();
  assert.ok(result.errors.some(error => /PROVIDER_FACTORY_EXECUTED/.test(error.error)));
  assert.ok(result.errors.some(error => /fallback is disabled/.test(error.error)));
  assert.equal(result.extensions.flatMap(extension => [...extension.tools.keys()]).length, 0);
}));
