import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cp, lstat, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import test from "node:test";
import { createEventBus, DefaultResourceLoader, initTheme, SettingsManager } from "@earendil-works/pi-coding-agent";
import * as piAi from "@earendil-works/pi-ai";
import * as piCodingAgent from "@earendil-works/pi-coding-agent";
import * as piTui from "@earendil-works/pi-tui";
import { Text } from "@earendil-works/pi-tui";
import * as typeboxValue from "typebox/value";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const channel = "pi-desktop:subagents:register:v1";
const sdkNamespaces = {
  "@earendil-works/pi-ai": piAi,
  "@earendil-works/pi-coding-agent": piCodingAgent,
  "@earendil-works/pi-tui": piTui,
  "typebox/value": typeboxValue,
};
// Only the original package builds: the external fixture has no dependencies.
execFileSync(process.execPath, [join(root, "scripts/build.mjs")], { cwd: root, stdio: "pipe" });
const temp = await mkdtemp(join(tmpdir(), "pi-subagents-plugin-"));
assert.ok(relative(resolve(root, "../../.."), temp).startsWith(".."), "fixture must be outside the Desktop repository");
const reloadTemp = await mkdtemp(join(root, ".tmp-code-reload-"));
const copied = join(temp, "standalone-package");
const cwd = join(temp, "workspace");
const agentDir = join(temp, "agent");
const previousCwd = process.cwd();
const previousAgentDir = process.env.PI_CODING_AGENT_DIR;
const modules = new Set();
const extensions = new Set();
await Promise.all([mkdir(copied), mkdir(cwd), mkdir(agentDir)]);
for (const entry of ["package.json", "extension.ts", "LICENSE", "src", "scripts", "dist"]) {
  await cp(join(root, entry), join(copied, entry), { recursive: true });
}
async function assertStandaloneDirectory(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    assert.notEqual(entry.name, "node_modules", "external fixture must not contain dependencies");
    assert.equal(entry.isSymbolicLink(), false, "external fixture must not contain symlinks");
    if (entry.isDirectory()) await assertStandaloneDirectory(join(directory, entry.name));
  }
}
await assertStandaloneDirectory(temp);
for (let ancestor = copied; ; ancestor = dirname(ancestor)) {
  await assert.rejects(lstat(join(ancestor, "node_modules")), { code: "ENOENT" }, "external fixture must have no ancestor dependency tree");
  if (dirname(ancestor) === ancestor) break;
}
process.chdir(cwd);
process.env.PI_CODING_AGENT_DIR = agentDir;
initTheme();
const namespace = await import(pathToFileURL(join(copied, "dist/runtime.mjs")).href);

test.after(async () => {
  for (const native of modules) await native.shutdownSubagentModule();
  for (const extension of extensions) {
    for (const handler of extension.handlers.get("session_shutdown") ?? []) await handler({ type: "session_shutdown" }, {});
  }
  process.chdir(previousCwd);
  if (previousAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
  else process.env.PI_CODING_AGENT_DIR = previousAgentDir;
  await rm(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  await rm(reloadTemp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
});

function loader({ eventBus = createEventBus(), direct, packagePath = copied } = {}) {
  return new DefaultResourceLoader({
    cwd, agentDir, eventBus,
    settingsManager: SettingsManager.inMemory(),
    noExtensions: true, noSkills: true, noPromptTemplates: true, noThemes: true, noContextFiles: true,
    additionalExtensionPaths: direct ? [] : [packagePath],
    extensionFactories: direct ? [direct] : [],
  });
}
async function load(options) {
  const resourceLoader = loader(options);
  await resourceLoader.reload();
  const result = resourceLoader.getExtensions();
  for (const extension of result.extensions) extensions.add(extension);
  return result;
}
function one(result) {
  assert.deepEqual(result.errors, []);
  assert.deepEqual(result.warnings ?? [], []);
  assert.equal(result.extensions.length, 1);
  return result.extensions[0];
}
function snapshot(extension) {
  const clean = value => {
    if (typeof value === "function") return { function: value.toString() };
    if (Array.isArray(value)) return value.map(clean);
    if (value && typeof value === "object") return Object.fromEntries(Object.keys(value).sort().map(key => [key, clean(value[key])]));
    return value;
  };
  return {
    tools: [...extension.tools].map(([name, tool]) => [name, clean(tool.definition)]),
    commands: [...extension.commands].map(([name, command]) => [name, clean(Object.fromEntries(Object.entries(command).filter(([key]) => key !== "sourceInfo")))]),
    handlers: [...extension.handlers].map(([name, handlers]) => [name, handlers.map(clean)]),
    messageRenderers: [...extension.messageRenderers].map(([name, renderer]) => [name, clean(renderer)]),
    entryRenderers: [...extension.entryRenderers].map(([name, renderer]) => [name, clean(renderer)]),
    flags: [...extension.flags], shortcuts: [...extension.shortcuts],
  };
}
function hostFor(native, label) {
  let manager;
  native.configureDesktopHost({
    cwd: join(cwd, label), onManager(value) { manager = value; },
    async bindChild() {}, async shutdownChild() {},
  });
  return () => manager;
}

test("external runtime imports only Node builtins and requires injected host namespaces", async () => {
  await assertStandaloneDirectory(temp);
  await assert.rejects(lstat(join(copied, "node_modules")), { code: "ENOENT" });
  const source = await readFile(join(copied, "dist/runtime.mjs"), "utf8");
  const imports = [...source.matchAll(/^import .+? from ["']([^"']+)["'];?$/gm)].map(match => match[1]);
  assert.deepEqual(imports, ["node:module"]);
  assert.throws(() => namespace.createSubagentModule(), /Missing Pi SDK namespace/);
  assert.throws(() => namespace.createSubagentModule({ ...sdkNamespaces, "typebox/value": undefined }), /Missing Pi SDK namespace: typebox\/value/);
});

test("copied standalone manifest loads through the real SDK and matches direct initialization", async () => {
  const manifest = JSON.parse(await readFile(join(copied, "package.json"), "utf8"));
  assert.equal(manifest.name, "@local/pi-desktop-subagents");
  assert.equal(manifest.version, "1.0.0");
  assert.deepEqual(manifest.pi.extensions, ["./extension.ts"]);
  assert.deepEqual(manifest.pi.desktop.subagents, { protocolVersion: 1, role: "executor" });
  const native = namespace.createSubagentModule(sdkNamespaces);
  modules.add(native);
  const expected = one(await load({ direct: native.default }));
  const actual = one(await load());
  assert.equal(actual.resolvedPath, join(copied, "extension.ts"));
  assert.deepEqual(snapshot(actual), snapshot(expected), "all tool schemas/handlers, commands, lifecycle hooks and renderers match direct init");
  assert.deepEqual([...actual.tools.keys()], ["Agent", "get_subagent_result", "subagent_tasks", "steer_subagent"]);
  assert.ok(actual.commands.has("agents"));
  const rendered = actual.entryRenderers.get("subagents:workflow")({ data: { name: "historic", status: "completed", progress: [{ type: "workflow_log", message: "old result" }] } });
  assert.ok(rendered instanceof Text, "jiti-loaded runtime uses the host's native ESM TUI class");
  assert.match(rendered.render(120).join("\n"), /old result/);
  const result = await actual.tools.get("get_subagent_result").definition.execute("missing", { agent_id: "missing" }, undefined, undefined, {});
  assert.ok(result.content[0].text);
  assert.match(result.content[0].text, /not found|unknown|no agent/i);
});

test("each manifest activation receives a separate complete mutable graph", async () => {
  const captured = [];
  const activate = async label => {
    const eventBus = createEventBus();
    let getManager;
    eventBus.on(channel, request => {
      assert.equal(request.protocolVersion, 1);
      assert.equal(request.pluginId, "pi-desktop-subagents");
      assert.equal(request.handled, false);
      assert.equal(request.ready, undefined);
      assert.equal(typeof request.pi.registerTool, "function");
      request.handled = true;
      modules.add(request.module);
      captured.push(request.module);
      getManager = hostFor(request.module, label);
      request.ready = Promise.resolve().then(() => request.module.default(request.pi));
    });
    const extension = one(await load({ eventBus }));
    return { native: captured.at(-1), manager: getManager(), extension };
  };
  const a = await activate("a"), b = await activate("b");
  assert.notEqual(a.native, b.native);
  assert.notEqual(a.native.configureDesktopHost, b.native.configureDesktopHost);
  assert.notEqual(a.manager, b.manager);
  assert.notEqual(a.manager.constructor, b.manager.constructor, "relative graph classes are re-created, not jiti-cached");
  assert.deepEqual(snapshot(a.extension), snapshot(b.extension));
  a.manager.agents.set("only-a", { id: "only-a", status: "completed", resultConsumed: true });
  b.manager.agents.set("only-b", { id: "only-b", status: "completed", resultConsumed: true });
  assert.equal(b.manager.agents.has("only-a"), false);
  assert.equal(a.manager.agents.has("only-b"), false);
  await a.native.shutdownSubagentModule();
  assert.equal(a.manager.disposed, true);
  assert.equal(b.manager.disposed, false);
  assert.equal(b.manager.agents.has("only-b"), true);
  await b.native.shutdownSubagentModule();
  assert.equal(b.manager.disposed, true);
});

test("Desktop ready is awaited before SDK commits registration", async () => {
  const eventBus = createEventBus();
  let request, release, called = false;
  const ready = new Promise(resolve => { release = resolve; });
  eventBus.on(channel, value => {
    request = value;
    modules.add(value.module);
    value.handled = true;
    value.ready = ready.then(() => { called = true; value.module.default(value.pi); });
  });
  let settled = false;
  const loading = load({ eventBus }).then(value => { settled = true; return value; });
  // Allow real asynchronous jiti/ESM loading to reach the synchronous handshake.
  for (let i = 0; !request && i < 1000; i++) await new Promise(resolve => setTimeout(resolve, 5));
  assert.ok(request, "manifest factory reached the host handshake");
  assert.equal(settled, false);
  assert.equal(called, false);
  release();
  const actual = one(await loading);
  assert.equal(called, true);
  assert.equal(actual.tools.size, 4);
});

test("handled Desktop registration without a thenable ready fails without CLI fallback", async () => {
  for (const ready of [undefined, null, {}, { then: true }]) {
    const eventBus = createEventBus();
    let toolRegistrations = 0;
    eventBus.on(channel, request => {
      modules.add(request.module);
      const registerTool = request.pi.registerTool;
      request.pi.registerTool = (...args) => { toolRegistrations++; return registerTool(...args); };
      request.handled = true;
      request.ready = ready;
    });
    const result = await load({ eventBus });
    assert.equal(result.extensions.length, 0);
    assert.equal(result.errors.length, 1);
    assert.match(result.errors[0].error, /registration requires a ready promise/);
    assert.equal(toolRegistrations, 0);
  }
});

test("source rebuild is visible on the same SDK loader reload in the same process", async () => {
  const packagePath = join(reloadTemp, "package");
  await mkdir(packagePath);
  for (const entry of ["package.json", "extension.ts", "src", "scripts", "dist"]) {
    await cp(join(root, entry), join(packagePath, entry), { recursive: true });
  }
  const resourceLoader = loader({ packagePath });
  await resourceLoader.reload();
  const initial = one(resourceLoader.getExtensions());
  extensions.add(initial);
  assert.equal(initial.tools.get("Agent").definition.label, "Agent");
  const revisionPath = join(packagePath, "dist/runtime.json");
  const originalRevision = await readFile(revisionPath, "utf8");
  const sourcePath = join(packagePath, "src/index.ts");
  const source = await readFile(sourcePath, "utf8");
  assert.equal(source.split('label: "Agent",').length, 2);
  await writeFile(sourcePath, source.replace('label: "Agent",', 'label: "Agent Reload Fixture",'));
  execFileSync(process.execPath, [join(packagePath, "scripts/build.mjs")], { cwd: packagePath, stdio: "pipe" });
  const newRevision = await readFile(revisionPath, "utf8");
  assert.notEqual(newRevision, originalRevision);
  for (const handler of initial.handlers.get("session_shutdown") ?? []) await handler({ type: "session_shutdown" }, {});
  await resourceLoader.reload();
  const updated = one(resourceLoader.getExtensions());
  extensions.add(updated);
  assert.equal(updated.tools.get("Agent").definition.label, "Agent Reload Fixture");
  assert.equal(initial.tools.get("Agent").definition.label, "Agent", "existing activations keep their own code");
  execFileSync(process.execPath, [join(packagePath, "scripts/build.mjs")], { cwd: packagePath, stdio: "pipe" });
  assert.equal(await readFile(revisionPath, "utf8"), newRevision, "unchanged builds reuse the same code identity");
});

test("Desktop ready rejection propagates as an SDK load error without CLI fallback", async () => {
  const eventBus = createEventBus();
  let toolRegistrations = 0, native;
  eventBus.on(channel, request => {
    native = request.module;
    modules.add(native);
    const registerTool = request.pi.registerTool;
    request.pi.registerTool = (...args) => { toolRegistrations++; return registerTool(...args); };
    request.handled = true;
    request.ready = Promise.reject(new Error("DESKTOP_READY_REJECTED"));
  });
  const result = await load({ eventBus });
  assert.ok(native);
  assert.equal(result.extensions.length, 0);
  assert.equal(result.errors.length, 1);
  assert.match(result.errors[0].error, /DESKTOP_READY_REJECTED/);
  assert.equal(toolRegistrations, 0, "CLI initialization must not run after a handled host failure");
});
