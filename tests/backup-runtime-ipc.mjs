/** Isolated source-bundled backend recovery; only a local MCP fixture, no model calls. */
import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { buildSubagentFactory } from "../scripts/build-subagent-factory.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const sandbox = await mkdtemp(join(tmpdir(), "pi-backup-runtime-"));
await mkdir(join(root, ".artifacts"), { recursive: true });
// Keep package resolution under this repository without touching dist or user data.
const output = await mkdtemp(join(root, ".artifacts", "backup-runtime-"));
const agentDir = join(sandbox, "agent"), project = join(sandbox, "project");
await Promise.all([mkdir(join(agentDir, "sessions", "fixture"), { recursive: true }), mkdir(join(agentDir, "agents"), { recursive: true }), mkdir(join(agentDir, "extensions"), { recursive: true }), mkdir(project)]);
let modelCalls = 0;
const modelTrap = createServer((_req, response) => { modelCalls++; response.writeHead(500); response.end("Model requests are forbidden in this test"); });
await new Promise(resolveListen => modelTrap.listen(0, "127.0.0.1", resolveListen));
const models = version => ({ providers: { "backup-fixture": { baseUrl: `http://127.0.0.1:${modelTrap.address().port}/v1`, api: "openai-completions", models: [{ id: "offline-" + version, name: "Restored " + version }] } } });
const settings = version => ({ packages: [], retry: { enabled: false }, compaction: { enabled: false }, defaultProvider: "backup-fixture", defaultModel: "offline-" + version, enabledModels: ["backup-fixture/offline-" + version] });
const secret = "synthetic-backup-credential-not-real";
const auth = { "backup-fixture": { type: "api_key", key: secret } };
await writeFile(join(agentDir, "models.json"), JSON.stringify(models("v1")));
await writeFile(join(agentDir, "settings.json"), JSON.stringify(settings("v1")));
await writeFile(join(agentDir, "auth.json"), JSON.stringify(auth));
await writeFile(join(agentDir, "agents", "restore-agent.md"), "---\nname: restore-agent\ndescription: Restored agent v1\ntools: read\n---\nRead local fixtures.\n");
const id = randomUUID(), timestamp = new Date().toISOString(), sessionFile = join(agentDir, "sessions", "fixture", "history.jsonl");
const history = [ { type: "session", version: 3, id, cwd: project, timestamp },
  { type: "message", id: "fixture-user", parentId: null, timestamp, message: { role: "user", content: "Existing local history", timestamp: Date.now() } } ];
await writeFile(sessionFile, history.map(entry => JSON.stringify(entry)).join("\n") + "\n");
const ledger = join(sandbox, "mcp-ledger.txt");
await writeFile(join(agentDir, "mcp.json"), JSON.stringify({ mcpServers: {
  fixture: { command: process.execPath, args: [join(root, "tests/fixtures/mcp-server.cjs"), ledger] },
  offline: { command: process.execPath, args: ["-e", "process.exit(1)"], timeout: 1 },
} }));
const env = { ...process.env };
for (const key of Object.keys(env)) if (/(?:API_KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL|PRIVATE_KEY|CLIENT_KEY|NPM_CONFIG_USERCONFIG|^(?:PI_|XDG_|OPENAI|ANTHROPIC|GOOGLE|GEMINI|AWS_|AZURE_|GCP_|CLOUDSDK_|VERTEX_))/i.test(key)) delete env[key];
Object.assign(env, { HOME: sandbox, USERPROFILE: sandbox, APPDATA: join(sandbox, "roaming"), LOCALAPPDATA: join(sandbox, "local"), PI_CODING_AGENT_DIR: agentDir, PI_OFFLINE: "1", PI_TELEMETRY: "0", PI_DESKTOP_IDLE_TIMEOUT_MS: "0" });
let backend, passed = 0;
function check(name, condition, detail) { assert.ok(condition, detail ? `${name}: ${detail}` : name); passed++; console.log("PASS " + name); }
function startBackend() {
  const child = fork(join(output, "backend.mjs"), [], { cwd: project, env, stdio: ["ignore", "pipe", "pipe", "ipc"] });
  const pending = new Map(); let stderr = "", exit;
  child.stdout.on("data", () => {});
  child.stderr.on("data", data => { stderr = (stderr + String(data)).slice(-12000); });
  const exited = new Promise(resolveExit => child.once("exit", (code, signal) => {
    exit = { code, signal };
    for (const item of pending.values()) { clearTimeout(item.timer); item.reject(new Error("Backend exited: " + JSON.stringify(exit))); }
    pending.clear(); resolveExit(exit);
  }));
  child.on("message", message => {
    if (message?.kind === "proxy.query") { child.send({ kind: "proxy.result", id: message.id, ok: true, value: "DIRECT" }); return; }
    if (message?.kind !== "response") return;
    const value = message.envelope, item = pending.get(value.id); if (!item) return;
    clearTimeout(item.timer); pending.delete(value.id);
    if (value.ok) item.resolve(value.result); else item.reject(new Error(value.error));
  });
  function call(method, params = {}) {
    return new Promise((resolveCall, reject) => {
      const id = randomUUID(), timer = setTimeout(() => { pending.delete(id); reject(new Error("IPC timeout: " + method)); }, 30_000);
      pending.set(id, { resolve: resolveCall, reject, timer });
      child.send({ kind: "request", envelope: { id, method, params } });
    });
  }
  async function request(url, method = "GET", body) {
    const result = await call("http.request", { url, method, headers: body === undefined ? {} : { "content-type": "application/json" },
      ...(body === undefined ? {} : { bodyBase64: Buffer.from(JSON.stringify(body)).toString("base64") }) });
    const text = Buffer.from(result.bodyBase64 ?? "", "base64").toString("utf8");
    return { ...result, json: text ? JSON.parse(text) : undefined };
  }
  async function stop() {
    if (!exit) {
      try { assert.equal((await call("backend.shutdown")).closed, true); } catch { child.kill(); }
    }
    let timer;
    try { await Promise.race([exited, new Promise((_, reject) => { timer = setTimeout(() => { child.kill(); reject(new Error("Backend exit timeout")); }, 10_000); })]); }
    finally { clearTimeout(timer); }
  }
  return { call, request, stop, stderr: () => stderr };
}

try {
  await build({ absWorkingDir: root, entryPoints: [join(root, "desktop/backend.ts")], outfile: join(output, "backend.mjs"), bundle: true,
    platform: "node", target: "node24", format: "esm", logLevel: "silent", external: ["electron", "node-pty", "@earendil-works/*"],
    alias: { "next/server": join(root, "desktop/shims/next-server.ts") },
    plugins: [{ name: "pi-desktop-aliases", setup(builder) { builder.onResolve({ filter: /^@\// }, async args => {
      const result = await builder.resolve("./" + args.path.slice(2), { resolveDir: root, kind: args.kind, importer: args.importer });
      return result.errors.length ? { errors: result.errors } : { path: result.path, sideEffects: result.sideEffects };
    }); } }], banner: { js: 'import { createRequire as __fixtureRequire } from "node:module"; globalThis.require = __fixtureRequire(import.meta.url);' } });
  await buildSubagentFactory({ outfile: join(output, "pi-subagents.mjs") });
  backend = startBackend();
  check("backend root is isolated", resolve((await backend.call("app.info")).agentDir) === resolve(agentDir));
  check("workspace registered", (await backend.request("/api/cwd/validate", "POST", { cwd: project })).status === 200);
  const modelUrl = "/api/models?cwd=" + encodeURIComponent(project);
  const initialModels = await backend.request(modelUrl);
  check("actual SDK sees initial synthetic model and credential", initialModels.json.modelList.some(model => model.id === "offline-v1") && !initialModels.json.modelError);
  await writeFile(join(agentDir, "models.json"), JSON.stringify(models("v2")));
  await writeFile(join(agentDir, "settings.json"), JSON.stringify(settings("v2")));
  await writeFile(join(agentDir, "agents", "restore-agent.md"), "---\nname: restore-agent\ndescription: Restored agent v2\ntools: read\n---\nRead restored local fixtures.\n");
  await writeFile(join(agentDir, "extensions", "broken.ts"), 'export default function () { throw new Error("plugin fixture failure"); }\n');
  const empty = await backend.call("backup.activate", { sessions: [] });
  check("empty runtime load yields generation and explicit unverified MCP warning", /^[0-9a-f-]{36}$/.test(empty.generation) && empty.warnings.some(warning => /not been verified/.test(warning)));
  check("empty runtime load creates no sessions", (await backend.call("backup.resources")).sessions.length === 0);
  const restoredModels = await backend.request(modelUrl);
  check("activation invalidates model UI cache and loads replacement model", restoredModels.json.modelList.some(model => model.id === "offline-v2") && !restoredModels.json.modelList.some(model => model.id === "offline-v1") && !restoredModels.json.modelError);
  const agents = await backend.request("/api/subagents/profiles?cwd=" + encodeURIComponent(project));
  check("actual Agents registry sees restored profile", agents.status === 200 && agents.json.profiles.some(profile => profile.name === "restore-agent" && profile.description === "Restored agent v2" && profile.effective));
  const activation = backend.call("backup.activate", { sessions: [{ id, sessionFile, cwd: project }] });
  check("runtime verification remains busy until real activation completes", (await backend.call("backup.status")).busy === true);
  await assert.rejects(backend.call("backup.activate", { sessions: [] }), /resources are busy/);
  check("concurrent activation is rejected", true);
  const activated = await activation;
  check("persistent runtime load has a new generation", /^[0-9a-f-]{36}$/.test(activated.generation) && activated.generation !== empty.generation);
  check("plugin and offline MCP failures are degraded warnings", activated.warnings.some(warning => /extensions/i.test(warning)) && activated.warnings.some(warning => /offline/.test(warning)), JSON.stringify(activated));
  const snapshot = await backend.call("backup.resources");
  check("real persistent session reopened with its original identity", snapshot.sessions.some(session => session.id === id && session.sessionFile === sessionFile && session.cwd === project));
  const mcp = await backend.request("/api/mcp?cwd=" + encodeURIComponent(project) + "&sessionId=" + id);
  check("real MCP runtime connected the local fixture", mcp.json.session.snapshot.servers.some(server => server.name === "fixture" && server.state === "connected"));
  check("real MCP runtime reports the offline fixture", mcp.json.session.snapshot.servers.some(server => server.name === "offline" && server.state === "failed"));
  const state = await backend.request("/api/agent/" + id, "POST", { type: "get_state" });
  check("reopened session uses the restored SDK model", state.status === 200 && state.json.data.model.id === "offline-v2");
  check("idle recovered backend reports not busy", (await backend.call("backup.status")).busy === false);
  const afterHistory = (await readFile(sessionFile, "utf8")).trim().split("\n").map(line => JSON.parse(line));
  check("recovery sends no prompt or chat message", afterHistory.filter(entry => entry.type === "message").length === 1 && modelCalls === 0);
  check("MCP check calls no business tool", !(await readFile(ledger, "utf8")).includes("tools/call"));
  check("activation results never contain credentials", !JSON.stringify({ empty, activated, snapshot }).includes(secret));
  await backend.stop(); backend = undefined;

  for (const file of ["models.json", "settings.json", "auth.json"]) {
    const original = await readFile(join(agentDir, file), "utf8");
    await writeFile(join(agentDir, file), '{"fixture-secret": "' + secret + '", malformed');
    backend = startBackend();
    check(file + " broken still permits process ping", Boolean((await backend.call("app.info")).pid));
    await assert.rejects(backend.call("backup.activate", { sessions: [] }), error => error.message === "Restored model, credential or settings configuration could not be loaded." && !error.message.includes(secret));
    check(file + " corruption fails runtime verification with redacted error", true);
    check(file + " failed activation releases the busy flag", (await backend.call("backup.status")).busy === false);
    await backend.stop(); backend = undefined;
    await writeFile(join(agentDir, file), original);
  }
  await writeFile(join(agentDir, "auth.json"), "{}");
  backend = startBackend();
  const signedOut = await backend.call("backup.activate", { sessions: [] });
  check("no credentials is a valid core runtime", Boolean(signedOut.generation));
  await backend.request("/api/cwd/validate", "POST", { cwd: project });
  const emptyModels = await backend.request(modelUrl);
  check("zero available models does not fail runtime verification", emptyModels.json.modelList.length === 0 && !emptyModels.json.modelError);
  check("no model API was called across recovery scenarios", modelCalls === 0);
  await backend.stop(); backend = undefined;
  console.log(`${passed}/${passed} backup runtime IPC checks passed`);
} catch (error) {
  console.error(error);
  if (backend?.stderr()) console.error(backend.stderr());
  process.exitCode = 1;
} finally {
  await backend?.stop();
  await new Promise(resolveClose => modelTrap.close(resolveClose));
  await Promise.all([rm(sandbox, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }), rm(output, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 })]);
}
