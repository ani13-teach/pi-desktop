import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { createJiti } from "jiti";
import { createEventBus, DefaultResourceLoader, SettingsManager, ProjectTrustStore } from "@earendil-works/pi-coding-agent";
const { filteredSubagentLoaderOptions: filter } = await createJiti(import.meta.url).import("./extension-loader-options.ts");
const { registerSubagentPluginHost, createSubagentExtension } = await createJiti(import.meta.url).import("./subagent-extension.ts");
const { ensureLocalPluginInstallation, removeInstalledLocalPlugin } = await createJiti(import.meta.url).import("./local-plugin-installation.ts");
const dependencies = { async bindChild() {}, async shutdownChild() {}, invalidate() {} };
async function fixture(fn) {
  const root = await mkdtemp(join(tmpdir(), "pi-plugin-discovery-"));
  const state = { root, cwd: join(root, "project"), agentDir: join(root, "agent"), programRoot: join(root, "program") };
  for (const path of [state.cwd, state.agentDir, state.programRoot]) await mkdir(path);
  const installation = { agentDir: state.agentDir, programRoot: resolve("dist/main") };
  await ensureLocalPluginInstallation(installation);
  for (const name of ["pi-shared-extensions", "pi-subagents"]) await removeInstalledLocalPlugin(installation, join(state.agentDir, "local-plugins", name));
  await rm(join(state.agentDir, "settings.json"), { force: true });
  try { await fn(state); } finally { await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); }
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
const select = (state, options) => filter(options, options.settingsManager, { programRoot: state.programRoot });

test("no default executor or bundled runtime scan; user copy needs normal package enablement", () => fixture(async s => {
  await provider(s.cwd, "local-plugins/pi-subagents");
  assert.deepEqual((await select(s, options(s))).additionalExtensionPaths, []);
  const user = await provider(s.agentDir, "local-plugins/my-executor");
  assert.deepEqual((await select(s, options(s))).additionalExtensionPaths, []);
  assert.deepEqual((await select(s, options(s, [user]))).additionalExtensionPaths, [join(user, "extension.ts")]);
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
