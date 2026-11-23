import assert from "node:assert/strict";
import { spawn, fork } from "node:child_process";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { stageApp } from "./stage-app.mjs";

const binary = resolve(process.argv[2] ?? "release/decoupled-0.4.2/win-unpacked/Pi Desktop.exe");
const staged = stageApp(binary, { isolate: true });
const root = await mkdtemp(join(tmpdir(), "desktop-decoupling-"));
const env = { ...process.env };
for (const key of Object.keys(env)) if (/API_KEY|TOKEN|SECRET|PASSWORD|CREDENTIAL|PRIVATE_KEY|^(?:PI_|XDG_|OPENAI|ANTHROPIC|GOOGLE|GEMINI|AWS_|AZURE_|GCP_|VERTEX_)/i.test(key)) delete env[key];
delete env.ELECTRON_RUN_AS_NODE;
const home = join(root, "home"), profile = join(root, "profile"), agent = join(profile, "agent");
await mkdir(agent, { recursive: true });
await mkdir(home, { recursive: true });
await mkdir(join(agent, "sessions", "fixture"), { recursive: true });
await writeFile(join(agent, "sessions", "fixture", "fixture.jsonl"), JSON.stringify({ type: "session", version: 3, id: "fixture", timestamp: new Date().toISOString(), cwd: home }) + "\n");
await writeFile(join(agent, "models.json"), JSON.stringify({ providers: { fixture: { api: "openai-completions", baseUrl: "http://127.0.0.1:1/v1", apiKey: "fixture-only", models: [{ id: "mock", name: "Local test model", contextWindow: 32768, maxTokens: 2048 }] } } }));
Object.assign(env, { HOME: home, USERPROFILE: home, APPDATA: join(root, "appdata"), LOCALAPPDATA: join(root, "localappdata"), PI_DESKTOP_DATA_ROOT: profile, PI_CODING_AGENT_DIR: agent, PI_DESKTOP_SMOKE_USERDATA: join(root, "ui"), PI_DESKTOP_SMOKE_WORKSPACE: join(root, "workspace") });
await mkdir(env.PI_DESKTOP_SMOKE_WORKSPACE, { recursive: true });
try {
  const backend = fork(join(dirname(staged.binary), "resources", "app.asar.unpacked", "dist", "main", "backend.mjs"), [], {
    execPath: staged.binary, cwd: home, env: { ...env, ELECTRON_RUN_AS_NODE: "1" }, stdio: ["ignore", "pipe", "pipe", "ipc"],
  });
  let sequence = 0;
  const pending = new Map();
  const call = (method, params = {}) => new Promise((resolve, reject) => {
    const id = String(++sequence);
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`Timed out: ${method}`)); }, 20000);
    pending.set(id, { resolve: value => { clearTimeout(timer); resolve(value); }, reject: error => { clearTimeout(timer); reject(error); } });
    backend.send({ kind: "request", envelope: { id, method, params } });
  });
  backend.on("message", message => {
    if (message.kind === "proxy.query") { backend.send({ kind: "proxy.result", id: message.id, ok: true, value: "DIRECT" }); return; }
    const envelope = message.envelope;
    if (message.kind !== "response" || !envelope) return;
    const request = pending.get(envelope.id); if (!request) return;
    pending.delete(envelope.id);
    if (envelope.ok) request.resolve(envelope.result); else request.reject(new Error(envelope.error));
  });
  backend.on("error", error => { for (const request of pending.values()) request.reject(error); pending.clear(); });
  try {
    const info = await call("app.info");
    assert.equal(resolve(info.agentDir), resolve(agent));
    console.log("PASS packaged backend uses the private agent directory outside the source tree");
    const response = await call("http.request", { url: "/api/skills?cwd=" + encodeURIComponent(home), method: "GET", headers: {} });
    assert.equal(response.status, 200);
    const data = JSON.parse(Buffer.from(response.bodyBase64, "base64").toString("utf8"));
    assert.deepEqual(data.skills, []);
    console.log("PASS skills API starts without the old source, credentials or shared skills");
    await call("backend.shutdown");
  } finally { backend.kill(); }
  const child = spawn(process.execPath, [resolve("scripts/smoke-window.mjs"), "--binary", staged.binary, "--hold", "5000"], { cwd: process.cwd(), env, stdio: "inherit" });
  const code = await new Promise((resolve, reject) => { child.once("exit", resolve); child.once("error", reject); });
  assert.equal(code, 0);
} finally {
  staged.cleanup();
  await rm(root, { recursive: true, force: true, maxRetries: 4, retryDelay: 100 });
}
