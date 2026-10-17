import assert from "node:assert/strict";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

async function load(name) {
  const result = await build({ entryPoints: [fileURLToPath(new URL(name, import.meta.url))], bundle: true,
    platform: "node", format: "esm", write: false, logLevel: "silent", packages: "external", external: ["../lib/*"] });
  return import("data:text/javascript;base64," + Buffer.from(result.outputFiles[0].text).toString("base64"));
}
const { activateBackupRuntime, backupRuntimeBusy, BackupMaintenanceBarrier } = await load("./backup-runtime.ts");
const { loadedBackupResources } = await load("./backup-resources.ts");
const cwd = process.cwd();
const snapshot = { id: "persisted", cwd, sessionFile: path.join(cwd, "persisted.jsonl") };
function fixture() {
  const calls = [], services = {
    diagnostics: [], settingsManager: { getSettings: () => { calls.push("settings"); return {}; }, drainErrors: () => [] },
    modelRuntime: { getError: () => undefined, listCredentials: async () => { calls.push("credentials"); return []; },
      getAvailable: async () => { calls.push("models"); return []; } },
    resourceLoader: { getExtensions: () => ({ errors: [] }), getSkills: () => ({ diagnostics: [] }),
      getPrompts: () => ({ diagnostics: [] }), getThemes: () => ({ diagnostics: [] }), getAgentsFiles: () => ({ agentsFiles: [] }),
      getSystemPrompt() {}, getAppendSystemPrompt() {} },
  };
  let listener;
  const view = { provider: "builtin", snapshot: { started: true, servers: [], errors: [] } };
  const session = { inner: services, onEvent: callback => { listener = callback; return () => { calls.push("unsubscribe"); }; },
    waitUntilReady: async () => { calls.push("ready"); }, getMcpSessionView: () => view };
  const deps = { cwd, loadServices: async target => { calls.push(["load", target]); return services; },
    readAgents: target => { calls.push(["agents", target]); return []; }, invalidateModelsCache: () => { calls.push("invalidate"); },
    validateSession: async () => true, startSession: async value => { calls.push(["start", value]); return { session, realSessionId: value.id }; },
    checkMcp: async id => { calls.push(["mcp", id]); } };
  return { calls, services, session, view, deps, emit: event => listener?.(event) };
}

test("empty snapshot reloads actual service boundaries without creating a chat or claiming MCP connected", async () => {
  const f = fixture(), first = await activateBackupRuntime({ sessions: [] }, f.deps);
  assert.match(first.generation, /^[0-9a-f-]{36}$/);
  assert.ok(first.warnings.some(w => /not been verified/.test(w)));
  assert.ok(f.calls.includes("settings") && f.calls.includes("models") && f.calls.includes("credentials"));
  assert.ok(f.calls.some(c => Array.isArray(c) && c[0] === "agents"));
  assert.equal(f.calls.filter(c => c === "invalidate").length, 2);
  assert.ok(!f.calls.some(c => Array.isArray(c) && ["start", "mcp"].includes(c[0])));
  assert.notEqual(first.generation, (await activateBackupRuntime({ sessions: [] }, f.deps)).generation);
});

test("reopens deduplicated persistent history, awaits binding, then checks real MCP state", async () => {
  const f = fixture(); let resolveReady;
  f.session.waitUntilReady = () => new Promise(resolve => { resolveReady = resolve; });
  const pending = activateBackupRuntime({ sessions: [snapshot, snapshot] }, f.deps);
  while (!resolveReady) await new Promise(resolve => setImmediate(resolve));
  assert.ok(!f.calls.some(c => Array.isArray(c) && c[0] === "mcp"));
  resolveReady(); const result = await pending;
  assert.deepEqual(result.warnings, []);
  assert.equal(f.calls.filter(c => Array.isArray(c) && c[0] === "start").length, 1);
  assert.deepEqual(f.calls.find(c => Array.isArray(c) && c[0] === "start")[1], snapshot);
  assert.ok(f.calls.some(c => Array.isArray(c) && c[0] === "mcp"));
});

test("each saved cwd and default cwd get fresh core services and Agents", async () => {
  const f = fixture(), second = { ...snapshot, cwd: path.join(cwd, "other") };
  await activateBackupRuntime({ sessions: [second] }, f.deps);
  for (const target of [cwd, second.cwd]) {
    assert.ok(f.calls.some(c => Array.isArray(c) && c[0] === "load" && c[1] === target));
    assert.ok(f.calls.some(c => Array.isArray(c) && c[0] === "agents" && c[1] === target));
  }
});

for (const failure of ["load", "settings", "models", "credentials", "available"]) {
  test(`core ${failure} failure rejects with a fixed redacted message`, async () => {
    const f = fixture(), secret = "sk-fixture-not-a-real-secret";
    if (failure === "load") f.deps.loadServices = async () => { throw new Error(secret); };
    if (failure === "settings") f.services.settingsManager.drainErrors = () => [{ error: new Error(secret) }];
    if (failure === "models") f.services.modelRuntime.getError = () => secret;
    if (failure === "credentials") f.services.modelRuntime.listCredentials = async () => { throw new Error(secret); };
    if (failure === "available") f.services.modelRuntime.getAvailable = async () => { throw new Error(secret); };
    await assert.rejects(activateBackupRuntime({ sessions: [snapshot] }, f.deps), error =>
      error.message === "Restored model, credential or settings configuration could not be loaded." && !error.message.includes(secret));
    assert.ok(!f.calls.some(c => Array.isArray(c) && c[0] === "start"));
  });
}

test("degraded MCP, login and plugin errors warn without exposing server error text", async () => {
  const f = fixture(), secret = "secret-configuration-source";
  f.services.resourceLoader.getExtensions = () => ({ errors: [{ error: secret }] });
  f.services.diagnostics = [{ message: secret }];
  f.view.snapshot = { errors: [secret], servers: ["connected", "needs-auth", "failed", "connecting"].map(state => ({ enabled: true, state, error: secret, name: secret })) };
  f.session.waitUntilReady = async () => { f.emit({ type: "extension_error", error: secret }); };
  const result = await activateBackupRuntime({ sessions: [snapshot] }, f.deps);
  assert.equal(result.loginRequired, true);
  assert.ok(result.warnings.some(w => /offline/.test(w)) && result.warnings.some(w => /sign-in/.test(w)));
  assert.ok(result.warnings.some(w => /extensions/i.test(w)));
  assert.ok(!JSON.stringify(result).includes(secret));
});

test("missing history is not substituted with a new session", async () => {
  const f = fixture(); f.deps.validateSession = async () => false;
  const result = await activateBackupRuntime({ sessions: [snapshot] }, f.deps);
  assert.ok(result.warnings.some(w => /unavailable/.test(w)));
  assert.ok(!f.calls.some(c => Array.isArray(c) && c[0] === "start"));
});

test("extension binding failure stays degraded, with no connection claim", async () => {
  const f = fixture(); f.session.waitUntilReady = async () => { throw new Error("plugin config source"); };
  const result = await activateBackupRuntime({ sessions: [snapshot] }, f.deps);
  assert.ok(result.warnings.some(w => /extension initialization/.test(w)));
  assert.ok(f.calls.includes("unsubscribe"));
  assert.ok(!f.calls.some(c => Array.isArray(c) && c[0] === "mcp"));
});

test("malformed snapshots fail before service loading", async () => {
  const f = fixture();
  for (const params of [null, {}, { sessions: [null] }, { sessions: [{ ...snapshot, sessionFile: "" }] }]) {
    await assert.rejects(activateBackupRuntime(params, f.deps), /Invalid persistent-session/);
  }
  assert.deepEqual(f.calls, []);
});

test("backup busy includes background execution, resource reload and startup locks", () => {
  const idle = { isRunning: () => false, isBackgroundActive: () => false, getMcpSessionView: () => ({ busy: false }) };
  assert.equal(backupRuntimeBusy([idle], 0), false);
  for (const session of [ { ...idle, isRunning: () => true }, { ...idle, isBackgroundActive: () => true },
    { ...idle, getMcpSessionView: () => ({ busy: true }) } ]) assert.equal(backupRuntimeBusy([session], 0), true);
  assert.equal(backupRuntimeBusy([idle], 1), true);
  assert.equal(backupRuntimeBusy([idle], 0, 1), true);
});

test("maintenance cancellation cannot erase a pending operation or seal admission early", async () => {
  const barrier = new BackupMaintenanceBarrier(); let release;
  const task = barrier.track(() => new Promise(resolve => { release = resolve; }));
  assert.equal(barrier.busy, true);
  assert.deepEqual(barrier.quiesce(() => false), { busy: true });
  assert.doesNotThrow(() => barrier.assertOpen());
  release(); await task;
  assert.deepEqual(barrier.quiesce(() => false), { busy: false });
  assert.throws(() => barrier.assertOpen(), /closed for maintenance/);
  assert.deepEqual(barrier.quiesce(() => false), { busy: false });
});

test("maintenance check notices work admitted synchronously while evaluating idle", async () => {
  const barrier = new BackupMaintenanceBarrier(); let release;
  assert.deepEqual(barrier.quiesce(() => {
    barrier.track(() => new Promise(resolve => { release = resolve; })); return false;
  }), { busy: true });
  assert.doesNotThrow(() => barrier.assertOpen());
  release(); await barrier.waitUntilSettled();
  assert.deepEqual(barrier.quiesce(() => false), { busy: false });
});

test("maintenance drain includes nested late tasks and rejected handlers", async () => {
  const barrier = new BackupMaintenanceBarrier(); let releaseFirst, releaseSecond, drained = false;
  const first = barrier.track(() => new Promise(resolve => { releaseFirst = resolve; }));
  first.then(() => barrier.track(() => new Promise(resolve => { releaseSecond = resolve; })));
  barrier.seal();
  const drain = barrier.waitUntilSettled().then(() => { drained = true; });
  releaseFirst(); await first; await Promise.resolve();
  assert.equal(drained, false); assert.equal(barrier.busy, true);
  releaseSecond(); await drain;
  await assert.rejects(barrier.track(async () => { throw new Error("handler failed"); }), /handler failed/);
  assert.equal(barrier.busy, false);
});

test("resource snapshot excludes transient, unsaved, running and background sessions and tolerates old fixtures", async t => {
  const dir = await mkdtemp(path.join(tmpdir(), "pi-backup-resources-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const sessionFile = path.join(dir, "history.jsonl"); await writeFile(sessionFile, "fixture");
  const idle = { sessionId: "idle", sessionFile, cwd: dir, inner: { resourceLoader: { getSkills: () => ({ skills: [{ filePath: path.join(dir, "skill.md") }] }) } } };
  const result = loadedBackupResources([
    idle, idle, { ...idle, sessionId: undefined }, { ...idle, sessionId: "missing", sessionFile: path.join(dir, "missing") },
    { ...idle, sessionId: "memory", inner: { sessionManager: { isPersisted: () => false } } },
    { ...idle, sessionId: "transient", sessionFile: "" }, { ...idle, sessionId: "child", isBackgroundActive: () => true },
    { ...idle, sessionId: "running", isRunning: () => true }, { ...idle, sessionId: "closing", isAlive: () => false },
    { ...idle, sessionId: "reloading", getMcpSessionView: () => ({ busy: true }) },
  ]);
  assert.deepEqual(result.sessions, [{ id: "idle", sessionFile, cwd: dir }]);
  assert.ok(result.resources.some(resource => resource.kind === "skills"));
  const legacy = loadedBackupResources([{ cwd: dir, sessionFile, inner: idle.inner }]);
  assert.deepEqual(legacy.sessions, []);
  assert.equal(legacy.resources.length, 1);
});
