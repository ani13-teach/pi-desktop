import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const sandbox = await mkdtemp(join(tmpdir(), "pi-local-plugin-ipc-"));
const agentDir = join(sandbox, "agent"), cwd = join(sandbox, "workspace");
const sessionId = randomUUID(), audit = join(sandbox, "audit.jsonl");
const history = join(agentDir, "sessions", "fixture");
await Promise.all([mkdir(history, { recursive: true }), mkdir(cwd), mkdir(join(sandbox, "roaming")), mkdir(join(sandbox, "local"))]);
await writeFile(join(agentDir, "settings.json"), JSON.stringify({ packages: [], enabledModels: ["fixture/local-model"] }));
await writeFile(join(agentDir, "models.json"), JSON.stringify({ providers: { fixture: {
  baseUrl: "http://127.0.0.1:9/v1", api: "openai-completions", apiKey: "fixture-placeholder",
  models: [{ id: "local-model" }],
} } }));
await writeFile(join(history, "session.jsonl"), JSON.stringify({ type: "session", version: 3, id: sessionId, cwd, timestamp: new Date().toISOString() }) + "\n");
async function makePlugin(base, name, body) {
  const path = join(base, "local-plugins", name);
  await mkdir(path, { recursive: true });
  await writeFile(join(path, "package.json"), JSON.stringify({ name, type: "module", version: "1.0.0", pi: { extensions: ["./extension.ts"] } }));
  await writeFile(join(path, "extension.ts"), body);
  return path;
}
const userPath = await makePlugin(agentDir, "unregistered-example-" + randomUUID(), `import { appendFileSync } from "node:fs";
export default function(pi) { appendFileSync(${JSON.stringify(audit)}, JSON.stringify({version:1}) + "\\n"); pi.registerCommand("local_probe",{description:"probe",handler:async()=>{}}); }`);
const brokenPath = await makePlugin(agentDir, "broken-runtime", 'export default function() { throw new Error("LOCAL_PLUGIN_FACTORY_FAILURE"); }');
const projectPath = await makePlugin(join(cwd, ".pi"), "project-example", 'export default function(pi) { pi.registerCommand("project_probe",{description:"probe",handler:async()=>{}}); }');
const legacy = join(agentDir, "extensions", "responses-instructions");
await mkdir(legacy, { recursive: true });
await writeFile(join(legacy, "index.ts"), 'throw new Error("LEGACY_SESSION_COPY_EXECUTED");');
const child = fork(join(root, "dist/main/backend.mjs"), [], {
  cwd, env: { ...process.env, HOME: sandbox, USERPROFILE: sandbox, APPDATA: join(sandbox, "roaming"), LOCALAPPDATA: join(sandbox, "local"), PI_CODING_AGENT_DIR: agentDir, PI_DESKTOP_IDLE_TIMEOUT_MS: "600000", PI_OFFLINE: "1", PI_TELEMETRY: "0" },
  stdio: ["ignore", "pipe", "pipe", "ipc"],
});
let stderr = "", checks = 0;
child.stdout.on("data", () => {});
child.stderr.on("data", data => { stderr = (stderr + data).slice(-16000); });
const pending = new Map();
const exited = new Promise(done => child.once("exit", (code, signal) => {
  for (const item of pending.values()) { clearTimeout(item.timer); item.reject(new Error(`Backend exited ${code}/${signal}: ${stderr}`)); }
  pending.clear(); done(code);
}));
child.on("message", message => {
  if (message?.kind === "proxy.query") { child.send({ kind: "proxy.result", id: message.id, ok: true, value: "DIRECT" }); return; }
  const envelope = message?.envelope;
  if (message?.kind !== "response" || !envelope) return;
  const item = pending.get(envelope.id);
  if (!item) return;
  clearTimeout(item.timer); pending.delete(envelope.id);
  if (envelope.ok) item.resolve(envelope.result); else item.reject(new Error(envelope.error));
});
function call(method, params = {}) {
  return new Promise((resolveCall, reject) => {
    const id = randomUUID();
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`IPC timeout ${method}: ${stderr}`)); }, 25000);
    pending.set(id, { resolve: resolveCall, reject, timer });
    child.send({ kind: "request", envelope: { id, method, params } });
  });
}
async function request(url, body) {
  const response = await call("http.request", { url, method: body === undefined ? "GET" : "POST", headers: body === undefined ? {} : { "content-type": "application/json" }, ...(body === undefined ? {} : { bodyBase64: Buffer.from(JSON.stringify(body)).toString("base64") }) });
  const text = Buffer.from(response.bodyBase64 ?? "", "base64").toString("utf8");
  const json = text ? JSON.parse(text) : undefined;
  return { status: response.status, json };
}
function check(name, condition) { assert.ok(condition, name); checks++; console.log(`PASS ${name}`); }
const catalog = () => request(`/api/plugins/local?cwd=${encodeURIComponent(cwd)}`);
const command = body => request(`/api/agent/${sessionId}`, body);
const toggle = (path, enabled, entryPath) => request("/api/plugins/local", { cwd, path, enabled, ...(entryPath ? { entryPath } : {}) });
const norm = path => path.replaceAll("\\", "/").toLowerCase();
const loaded = (state, path) => state.extensionRuntime.loaded.filter(item => norm(item.path) === norm(path) || norm(item.resolvedPath) === norm(path));
try {
  check("isolated backend agent directory", resolve((await call("app.info")).agentDir) === resolve(agentDir));
  check("workspace access granted", (await request("/api/cwd/validate", { cwd })).status === 200);
  let listing = await catalog();
  check("unknown user package discovered disabled", listing.status === 200 && listing.json.plugins.some(p => p.path === userPath && !p.enabled));
  check("untrusted project package omitted", !listing.json.plugins.some(p => p.path === projectPath));
  check("untrusted project cannot enable", (await toggle(projectPath, true)).status === 400);
  check("project trust accepted in sandbox", (await request("/api/project-trust", { cwd })).status === 200);
  listing = await catalog();
  check("trusted project discovered disabled", listing.json.plugins.some(p => p.path === projectPath && !p.enabled));
  const installed = listing.json.plugins.filter(p => p.origin === "user" && p.enabled && ![userPath, brokenPath].includes(p.path));
  check("shipped packages installed as user copies without diagnostics", installed.length >= 2 && installed.every(p => p.errors.length === 0 && norm(p.path).startsWith(norm(join(agentDir, "local-plugins")) + "/")));
  const shared = installed.find(p => p.extensions.some(e => e.id === "responses-instructions"));
  const executor = installed.find(p => p.extensions.some(e => e.id === "pi-subagents" || e.name === "pi-subagents"));
  check("entry settings links retained in actual manifest", shared.extensions.find(e => e.id === "mcp").settingsPage === "mcp" && shared.extensions.find(e => e.id === "codemode").settingsPage === "tools");
  check("ordinary MCP entry switch accepted", (await toggle(shared.path, true, shared.extensions.find(e => e.id === "mcp").path)).status === 200);
  check("read-only snapshot does not awaken session", (await command({ type: "get_state" })).status === 409);
  const activation = await command({ type: "ensure_session" });
  assert.equal(activation.status, 200, JSON.stringify(activation.json));
  check("session activated", true);
  let state = (await command({ type: "get_state" })).json.data;
  assert.equal(state.extensionRuntime.errors.length, 0, JSON.stringify(state.extensionRuntime.errors));
  check("initial runtime contains no factory errors", true);
  for (const entry of shared.extensions.filter(e => e.enabled)) check(`single disk instance ${entry.id ?? entry.name}`, loaded(state, entry.path).length === 1);
  check("legacy global copy excluded", !state.extensionRuntime.loaded.some(e => norm(e.path).includes(norm(legacy))));
  check("subagent disk provider loaded once", state.extensionRuntime.loaded.filter(e => norm(e.path).startsWith(norm(executor.path) + "/")).length === 1);
  check("unknown user package initially not executed", loaded(state, join(userPath, "extension.ts")).length === 0);
  check("enable unknown user package", (await toggle(userPath, true)).status === 200);
  check("configuration save does not claim runtime already loaded", loaded((await command({ type: "get_state" })).json.data, join(userPath, "extension.ts")).length === 0);
  check("session reload applies changed catalog", (await command({ type: "reload" })).status === 200);
  state = (await command({ type: "get_state" })).json.data;
  check("unknown user package loaded after reload", loaded(state, join(userPath, "extension.ts")).length === 1);
  const commands = (await command({ type: "get_commands" })).json.data.commands;
  check("unknown extension command available", commands.some(item => item.name === "local_probe" || item.invocationName === "local_probe"));
  check("factory executed exactly once after enable", (await readFile(audit, "utf8")).trim().split("\n").length === 1);
  check("disable unknown user package", (await toggle(userPath, false)).status === 200);
  check("disable saves without stopping current runtime", loaded((await command({ type: "get_state" })).json.data, join(userPath, "extension.ts")).length === 1);
  await command({ type: "reload" });
  check("disabled extension removed from actual runtime", loaded((await command({ type: "get_state" })).json.data, join(userPath, "extension.ts")).length === 0);
  check("disabled factory not executed again", (await readFile(audit, "utf8")).trim().split("\n").length === 1);
  await toggle(brokenPath, true); await command({ type: "reload" });
  state = (await command({ type: "get_state" })).json.data;
  check("factory failure appears in actual runtime snapshot", state.extensionRuntime.errors.some(e => e.error.includes("LOCAL_PLUGIN_FACTORY_FAILURE")));
  await toggle(brokenPath, false);
  await toggle(projectPath, true); await command({ type: "reload" });
  check("trusted opted-in project package loads", loaded((await command({ type: "get_state" })).json.data, join(projectPath, "extension.ts")).length === 1);
  const responses = shared.extensions.find(e => e.id === "responses-instructions");
  await toggle(shared.path, false, responses.path); await command({ type: "reload" });
  state = (await command({ type: "get_state" })).json.data;
  check("ordinary entry switch disables disk entry on reload", loaded(state, responses.path).length === 0 && state.extensionRuntime.errors.length === 0);
  await toggle(executor.path, false); await command({ type: "reload" });
  check("existing subagent switch disables disk provider", !(await command({ type: "get_state" })).json.data.extensionRuntime.loaded.some(e => norm(e.path).startsWith(norm(executor.path) + "/")));
  const saved = JSON.parse(await readFile(join(agentDir, "settings.json"), "utf8"));
  check("settings never load program installation source", saved.packages.every(p => !(typeof p === "string" ? p : p.source).includes("dist/main/local-plugins")));
  check("backend shutdown clean", (await call("backend.shutdown")).closed === true);
  check("backend exit clean", await exited === 0);
  console.log(`${checks}/${checks} local plugin IPC checks passed (no model calls)`);
} catch (error) { console.error(stderr); throw error; }
finally {
  if (child.exitCode === null && child.signalCode === null) child.kill();
  await exited;
  await rm(sandbox, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
}
