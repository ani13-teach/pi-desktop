/** IPC maintenance regressions with delayed bodies, real /api/agent/new, and async stream cleanup. */
import assert from "node:assert/strict";
import { fork, execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile, utimes, lstat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { buildSubagentFactory } from "../scripts/build-subagent-factory.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
await mkdir(join(root, ".artifacts"), { recursive: true });
const output = await mkdtemp(join(root, ".artifacts", "backup-maintenance-"));
const sandbox = await mkdtemp(join(tmpdir(), "pi-backup-maintenance-"));
const fixtureRouter = `
import { appendFileSync } from "node:fs";
import { POST as newSession } from "./app/api/agent/new/route.ts";
import { allowFileRoot } from "./lib/allowed-roots.ts";
const gates = new Map();
function event(name, detail) { process.send?.({ kind: "fixture.event", name, detail }); }
function record(name) { appendFileSync(process.env.FIXTURE_LEDGER, name + "\\n"); }
function gate(name) { return new Promise(resolve => { gates.set(name, resolve); event(name); }); }
process.on("message", message => {
  if (message?.kind !== "fixture.release") return;
  const release = gates.get(message.name); gates.delete(message.name); release?.();
});
globalThis.__maintenanceFixture = { gate, event, record };
function buffered(value, status = 200) { return { kind: "buffered", status, statusText: "OK", headers: [["content-type", "application/json"]], bodyBase64: Buffer.from(JSON.stringify(value)).toString("base64") }; }
export async function handleRequest(input) {
  const url = new URL(input.url, "http://127.0.0.1");
  const phase = url.searchParams.get("phase") || "body";
  if (url.pathname === "/fixture/cleanup-root") { allowFileRoot(process.cwd()); return buffered({ ok: true }); }
  if (url.pathname === "/fixture/new") {
    const req = new Request("http://127.0.0.1/api/agent/new", { method: "POST", body: Buffer.from(input.bodyBase64, "base64"), headers: { "content-type": "application/json" }, signal: input.signal });
    const json = req.json.bind(req);
    req.json = async () => { if (phase === "body") await gate("body-wait"); return json(); };
    if (phase === "request") await gate("request-wait");
    const response = await newSession(req), value = await response.json();
    if (value.sessionId) { record("session-created"); event("session-created", value.sessionId); }
    return buffered(value, response.status);
  }
  if (url.pathname === "/fixture/buffered-body") {
    const response = new Response(new ReadableStream({ async start(controller) {
      await gate("response-body-wait"); record("body-side-effect"); controller.enqueue(new TextEncoder().encode("buffered fixture")); controller.close();
    } }));
    const body = await response.arrayBuffer();
    return { kind: "buffered", status: 201, statusText: "Created", headers: [["content-type", "text/plain"]], bodyBase64: Buffer.from(body).toString("base64") };
  }
  if (url.pathname === "/fixture/stream") return { kind: "stream", status: 200, statusText: "OK", headers: [["content-type", "text/event-stream"]], body: new ReadableStream({
    start(controller) { controller.enqueue(new TextEncoder().encode("data: fixture\\n\\n")); },
    async cancel() { await gate("stream-cancel-wait"); record("stream-cancel-settled"); },
  }) };
  if (url.pathname === "/fixture/detached-start") {
    globalThis.__piStartLocks ??= new Map(); globalThis.__piSessions ??= new Map();
    const starting = gate("startup-wait").then(() => {
      const session = { isRunning: () => false, isBackgroundActive: () => false, getMcpSessionView: () => ({ busy: false }),
        shutdown: async () => { record("late-session-cleaned"); globalThis.__piSessions.delete("late-session"); } };
      globalThis.__piSessions.set("late-session", session); record("late-session-created");
      globalThis.__piStartLocks.delete("late-start"); return { session, realSessionId: "late-session" };
    });
    globalThis.__piStartLocks.set("late-start", starting); return buffered({ accepted: true });
  }
  if (url.pathname === "/fixture/reject") { await gate("reject-wait"); throw new Error("fixture handler rejection"); }
  return buffered({ normal: true });
}
`;

let passed = 0, active;
function check(name, value) { assert.ok(value, name); passed++; console.log("PASS " + name); }
async function startBackend({ delayShutdown = false } = {}) {
  const home = await mkdtemp(join(sandbox, "case-")), agent = join(home, "agent"), project = join(home, "project"), ledger = join(home, "ledger.txt");
  await Promise.all([mkdir(join(agent, "extensions"), { recursive: true }), mkdir(project)]);
  await writeFile(ledger, "");
  await writeFile(join(agent, "settings.json"), JSON.stringify({ packages: [], defaultProvider: "fixture", defaultModel: "local", enabledModels: ["fixture/local"], retry: { enabled: false }, compaction: { enabled: false } }));
  await writeFile(join(agent, "models.json"), JSON.stringify({ providers: { fixture: { api: "openai-completions", baseUrl: "http://127.0.0.1:9/v1", apiKey: "synthetic-maintenance-key", models: [{ id: "local" }] } } }));
  await writeFile(join(agent, "extensions", "trace.ts"), `export default function (pi) {
    pi.on("session_start", async () => { globalThis.__maintenanceFixture.record("session-started"); });
    pi.on("session_shutdown", async () => {
      if (process.env.FIXTURE_DELAY_SHUTDOWN === "1") await globalThis.__maintenanceFixture.gate("session-cleanup-wait");
      globalThis.__maintenanceFixture.record("session-cleaned");
    });
  }`);
  const env = { ...process.env };
  for (const key of Object.keys(env)) if (/(?:API_KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL|PRIVATE_KEY|CLIENT_KEY|NPM_CONFIG_USERCONFIG|^(?:PI_|XDG_|OPENAI|ANTHROPIC|GOOGLE|GEMINI|AWS_|AZURE_|GCP_|CLOUDSDK_|VERTEX_))/i.test(key)) delete env[key];
  Object.assign(env, { HOME: home, USERPROFILE: home, APPDATA: join(home, "roaming"), LOCALAPPDATA: join(home, "local"), PI_CODING_AGENT_DIR: agent, PI_OFFLINE: "1", PI_TELEMETRY: "0", PI_DESKTOP_IDLE_TIMEOUT_MS: "0", FIXTURE_LEDGER: ledger, FIXTURE_DELAY_SHUTDOWN: delayShutdown ? "1" : "0" });
  const child = fork(join(output, "backend.mjs"), [], { cwd: project, env, stdio: ["ignore", "pipe", "pipe", "ipc"] });
  const pending = new Map(), events = new Map(), waiters = new Map(); let stderr = "", exit;
  child.stdout.on("data", () => {}); child.stderr.on("data", data => { stderr = (stderr + String(data)).slice(-12000); });
  const exited = new Promise(resolveExit => child.once("exit", (code, signal) => {
    exit = { code, signal };
    for (const item of pending.values()) { clearTimeout(item.timer); item.reject(new Error("Backend exited: " + JSON.stringify(exit))); }
    pending.clear(); resolveExit(exit);
  }));
  child.on("message", message => {
    if (message?.kind === "proxy.query") { child.send({ kind: "proxy.result", id: message.id, ok: true, value: "DIRECT" }); return; }
    if (message?.kind === "fixture.event") {
      events.set(message.name, message.detail); const waiter = waiters.get(message.name);
      if (waiter) { clearTimeout(waiter.timer); waiters.delete(message.name); waiter.resolve(message.detail); } return;
    }
    if (message?.kind !== "response") return;
    const item = pending.get(message.envelope.id); if (!item) return;
    clearTimeout(item.timer); pending.delete(message.envelope.id);
    if (message.envelope.ok) item.resolve(message.envelope.result); else item.reject(new Error(message.envelope.error));
  });
  function call(method, params = {}) {
    return new Promise((resolveCall, reject) => {
      const id = randomUUID(), timer = setTimeout(() => { pending.delete(id); reject(new Error("IPC timeout: " + method)); }, 20_000);
      pending.set(id, { resolve: resolveCall, reject, timer }); child.send({ kind: "request", envelope: { id, method, params } });
    });
  }
  function wait(name) {
    if (events.has(name)) return Promise.resolve(events.get(name));
    return new Promise((resolveWait, reject) => {
      const timer = setTimeout(() => { waiters.delete(name); reject(new Error("Fixture event timeout: " + name + " " + stderr)); }, 15_000);
      waiters.set(name, { resolve: resolveWait, timer });
    });
  }
  async function stop() {
    if (!exit) {
      try { await call("backend.shutdown", { holdForExit: true }); } finally { child.kill(); }
    }
    await exited;
  }
  return { call, wait, project, ledger, stderr: () => stderr, release: name => child.send({ kind: "fixture.release", name }),
    stop, forceStop: async () => { child.kill(); await exited; }, exited };
}
const post = (project, phase) => ({ url: "/fixture/new?phase=" + phase, method: "POST", streamId: randomUUID(), bodyBase64: Buffer.from(JSON.stringify({ cwd: project, type: "ensure_session" })).toString("base64") });
const outcome = promise => promise.then(value => ({ value }), error => ({ error }));
async function verifySealed(backend) {
  for (const request of [ { url: "/fixture/plain", method: "GET" }, post(backend.project, "body") ]) {
    await assert.rejects(backend.call("http.request", request), /closed for maintenance/);
  }
  await assert.rejects(backend.call("backup.activate", { sessions: [] }), /closed for maintenance/);
  await assert.rejects(backend.call("http.pull", { streamId: "sealed" }), /closed for maintenance/);
  await assert.rejects(backend.call("npx.probe"), /closed for maintenance/);
  check("quiesce closes HTTP, stream reads, probes and recovery session-creation admission", true);
}

try {
  await build({ absWorkingDir: root, entryPoints: [join(root, "desktop/backend.ts")], outfile: join(output, "backend.mjs"), bundle: true,
    platform: "node", target: "node24", format: "esm", logLevel: "silent", external: ["electron", "node-pty", "@earendil-works/*"],
    alias: { "next/server": join(root, "desktop/shims/next-server.ts") },
    plugins: [{ name: "maintenance-route-fixture", setup(builder) {
      builder.onResolve({ filter: /services\/http-router$/ }, () => ({ path: "maintenance-router", namespace: "fixture" }));
      builder.onLoad({ filter: /.*/, namespace: "fixture" }, () => ({ contents: fixtureRouter, loader: "ts", resolveDir: root }));
    } }], banner: { js: 'import { createRequire as __fixtureRequire } from "node:module"; globalThis.require = __fixtureRequire(import.meta.url);' } });
  await buildSubagentFactory({ outfile: join(output, "pi-subagents.mjs") });

  active = await startBackend();
  execFileSync("git", ["init", "--quiet", active.project]);
  await writeFile(join(active.project, ".gitignore"), ".tmp-*\n");
  const stale = join(active.project, ".tmp-stale.log");
  await writeFile(stale, "old");
  const old = new Date(Date.now() - 10 * 86400000); await utimes(stale, old, old);
  await assert.rejects(active.call("cleanup.run", { cwd: active.project, protectedPaths: [] }), /open project/);
  await active.call("http.request", { url: "/fixture/cleanup-root", method: "GET" });
  const cleaned = await active.call("cleanup.run", { cwd: active.project, protectedPaths: [] });
  check("cleanup removes ignored stale files through real backend IPC", cleaned.removed === 1 && cleaned.bytes === 3);
  await assert.rejects(lstat(stale), { code: "ENOENT" });
  check("cleanup releases request admission", (await active.call("http.request", { url: "/fixture/plain", method: "GET" })).status === 200);
  await active.stop(); active = undefined;

  for (const phase of ["body", "request"]) {
    active = await startBackend();
    check(phase + " status snapshot starts idle", (await active.call("backup.status")).busy === false);
    const input = post(active.project, phase), result = outcome(active.call("http.request", input));
    await active.wait(phase + "-wait");
    check(phase + " handler is genuinely in flight", (await active.call("backup.status")).busy === true);
    await assert.rejects(active.call("cleanup.run", { cwd: active.project, protectedPaths: [] }), /busy/);
    check(phase + " cleanup refuses active project work", true);
    check(phase + " cancellation retains normal acknowledgement", (await active.call("http.cancel", { streamId: input.streamId })).cancelled === true);
    check(phase + " cancelled handler remains busy", (await active.call("backup.status")).busy === true);
    check(phase + " quiesce refuses before handler settles", (await active.call("backup.quiesce")).busy === true);
    active.release(phase + "-wait"); await active.wait("session-created");
    check(phase + " cancelled route still actually created its SDK session", (await readFile(active.ledger, "utf8")).includes("session-created"));
    check(phase + " cancellation response is unchanged", /Request cancelled/.test((await result).error?.message));
    check(phase + " settled runtime can now seal", (await active.call("backup.quiesce")).busy === false);
    await verifySealed(active);
    await active.stop();
    check(phase + " real session cleaned at shutdown", (await readFile(active.ledger, "utf8")).includes("session-cleaned"));
    active = undefined;
  }

  active = await startBackend();
  const admitted = active.call("http.request", post(active.project, "body")); await active.wait("body-wait");
  check("busy quiesce does not cancel admitted business", (await active.call("backup.quiesce")).busy === true);
  const ordinary = await active.call("http.request", { url: "/fixture/plain", method: "GET" });
  check("busy quiesce leaves admission open for retry", ordinary.status === 200 && JSON.parse(Buffer.from(ordinary.bodyBase64, "base64")).normal === true);
  active.release("body-wait"); const admittedResult = await admitted;
  check("uncancelled SDK route keeps its successful API response", admittedResult.status === 200 && JSON.parse(Buffer.from(admittedResult.bodyBase64, "base64")).success === true);
  check("quiesce can seal after uncancelled business completes", (await active.call("backup.quiesce")).busy === false);
  await active.stop(); active = undefined;

  active = await startBackend();
  const bodyInput = { url: "/fixture/buffered-body", method: "GET", streamId: randomUUID() };
  const bodyResult = outcome(active.call("http.request", bodyInput)); await active.wait("response-body-wait");
  await active.call("http.cancel", { streamId: bodyInput.streamId });
  check("cancelled asynchronous response body keeps backup.status busy", (await active.call("backup.status")).busy);
  check("cancelled asynchronous response body prevents quiesce", (await active.call("backup.quiesce")).busy);
  active.release("response-body-wait");
  check("body cancellation keeps its original error", /Request cancelled/.test((await bodyResult).error?.message));
  check("body side effects complete before successful quiesce", (await readFile(active.ledger, "utf8")).includes("body-side-effect") && !(await active.call("backup.quiesce")).busy);
  await active.stop(); active = undefined;

  active = await startBackend();
  const streamId = randomUUID(), stream = await active.call("http.request", { url: "/fixture/stream", method: "GET", streamId });
  check("normal stream response is preserved", stream.status === 200 && stream.streamed === true);
  check("read-only settled stream does not block backup", (await active.call("backup.status")).busy === false);
  const chunk = await active.call("http.pull", { streamId });
  check("normal stream chunk is preserved", Buffer.from(chunk.chunkBase64, "base64").toString() === "data: fixture\n\n");
  const pendingPull = active.call("http.pull", { streamId });
  check("pending stream read is tracked independently of request headers", (await active.call("backup.status")).busy === true);
  check("pending stream read prevents quiesce", (await active.call("backup.quiesce")).busy === true);
  const cancelStream = active.call("http.cancel", { streamId }); await active.wait("stream-cancel-wait");
  check("stream cancellation still completes its pending read", (await pendingPull).done === true);
  check("async stream cancellation cleanup remains busy after map deletion", (await active.call("backup.status")).busy === true);
  check("async stream cancellation cleanup prevents quiesce", (await active.call("backup.quiesce")).busy === true);
  active.release("stream-cancel-wait"); check("stream cancellation response is preserved", (await cancelStream).cancelled === true);
  check("stream can seal only after cancel cleanup settles", (await active.call("backup.quiesce")).busy === false);
  await active.stop(); active = undefined;

  active = await startBackend({ delayShutdown: true });
  const lateInput = post(active.project, "body"), lateResult = outcome(active.call("http.request", lateInput));
  await active.wait("body-wait"); await active.call("http.cancel", { streamId: lateInput.streamId });
  let shutdownDone = false;
  const shutdown = active.call("backend.shutdown", { holdForExit: true }).then(value => { shutdownDone = true; return value; });
  await assert.rejects(active.call("http.request", { url: "/fixture/plain", method: "GET" }), /shutting down/);
  check("shutdown closes admission before waiting and does not fake completion", shutdownDone === false);
  active.release("body-wait"); await active.wait("session-created"); await active.wait("session-cleanup-wait");
  check("shutdown includes the session created by the cancelled late handler", shutdownDone === false && /Request cancelled/.test((await lateResult).error?.message));
  active.release("session-cleanup-wait");
  check("shutdown reports closed only after real late-session cleanup", (await shutdown).closed === true && (await readFile(active.ledger, "utf8")).includes("session-cleaned"));
  await active.forceStop(); active = undefined;

  active = await startBackend();
  await active.call("http.request", { url: "/fixture/detached-start", method: "POST" }); await active.wait("startup-wait");
  check("startup lock prevents quiesce after its route settled", (await active.call("backup.quiesce")).busy === true);
  let detachedDone = false;
  const detachedShutdown = active.call("backend.shutdown", { holdForExit: true }).then(value => { detachedDone = true; return value; });
  await assert.rejects(active.call("http.request", { url: "/fixture/plain", method: "GET" }), /shutting down/);
  check("shutdown also drains detached startup locks", detachedDone === false);
  active.release("startup-wait");
  check("late startup session is enumerated and cleaned", (await detachedShutdown).closed === true && (await readFile(active.ledger, "utf8")).includes("late-session-cleaned"));
  await active.forceStop(); active = undefined;

  active = await startBackend();
  const rejected = outcome(active.call("http.request", { url: "/fixture/reject", method: "GET", streamId: randomUUID() })); await active.wait("reject-wait");
  check("pending failing handler prevents quiesce", (await active.call("backup.quiesce")).busy === true);
  active.release("reject-wait"); check("handler failure response is preserved", (await rejected).error.message === "fixture handler rejection");
  check("rejected handler releases maintenance lifecycle", (await active.call("backup.quiesce")).busy === false);
  await active.stop(); active = undefined;
  console.log(`${passed}/${passed} backup maintenance IPC checks passed (no prompts)`);
} catch (error) {
  console.error(error); if (active?.stderr()) console.error(active.stderr()); process.exitCode = 1;
} finally {
  await active?.forceStop();
  await Promise.all([rm(output, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }), rm(sandbox, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })]);
}
