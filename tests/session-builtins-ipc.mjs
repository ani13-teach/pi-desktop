/** Built desktop regression in a disposable agent directory; no model requests. */
import assert from "node:assert/strict";
import { fork } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const packagedDir = process.argv[2] ? resolve(process.argv[2]) : undefined;
const backendPath = packagedDir ? join(packagedDir, "resources/app.asar.unpacked/dist/main/backend.mjs") : join(root, "dist/main/backend.mjs");
const sandbox = await mkdtemp(join(tmpdir(), "pi-builtins-ipc-"));
const agentDir = join(sandbox, "agent"), project = join(sandbox, "project");
const ids = ["responses-instructions", "codemode-preference", "model-thinking-memory"];
const ledgerPath = join(agentDir, "model-thinking-levels.json");
await Promise.all([mkdir(join(agentDir, "extensions", "responses-instructions"), { recursive: true }), mkdir(project), mkdir(join(sandbox, "roaming")), mkdir(join(sandbox, "local"))]);
await writeFile(join(agentDir, "settings.json"), JSON.stringify({ defaultProvider: "builtin-fixture", defaultModel: "local", thinkingLevel: "high", extensions: ["-builtin:mcp", "-builtin:pi-subagents"], packages: [] }));
await writeFile(join(agentDir, "models.json"), JSON.stringify({ providers: { "builtin-fixture": { api: "openai-responses", baseUrl: "http://127.0.0.1:9/v1", apiKey: "synthetic-local-key", models: [{ id: "local", reasoning: true }] } } }));
await writeFile(ledgerPath, JSON.stringify({ "builtin-fixture/local": "low", "unrelated/model": "medium" }));
await writeFile(join(agentDir, "extensions", "responses-instructions", "config.json"), JSON.stringify({ enabled: true, excludedProviders: ["preserved-provider"], custom: "keep" }));
for (const id of ids) {
  const path = id === "responses-instructions" ? join(agentDir, "extensions", id, "index.ts") : join(agentDir, "extensions", id + ".ts");
  await writeFile(path, 'throw new Error("LEGACY_BUILTIN_IMPORTED"); export default function () {}');
}

const pending = new Map();
let stderr = "", stdout = "", exited = false, passed = 0;
const child = fork(backendPath, [], { cwd: project, stdio: ["ignore", "pipe", "pipe", "ipc"], ...(packagedDir ? { execPath: join(packagedDir, "Pi Desktop.exe") } : {}), env: {
  ...process.env, ...(packagedDir ? { ELECTRON_RUN_AS_NODE: "1" } : {}), PI_CODING_AGENT_DIR: agentDir, USERPROFILE: sandbox, APPDATA: join(sandbox, "roaming"), LOCALAPPDATA: join(sandbox, "local"), PI_OFFLINE: "1", PI_TELEMETRY: "0",
} });
child.stdout.on("data", data => { stdout = (stdout + data).slice(-32000); });
child.stderr.on("data", data => { stderr = (stderr + data).slice(-32000); });
const exit = new Promise(resolveExit => child.once("exit", (code, signal) => {
  exited = true;
  for (const entry of pending.values()) { clearTimeout(entry.timer); entry.reject(new Error("Backend exited: " + JSON.stringify({ code, signal }) + "\n" + stderr)); }
  pending.clear(); resolveExit({ code, signal });
}));
child.on("message", message => {
  if (message?.kind === "proxy.query") { child.send({ kind: "proxy.result", id: message.id, ok: true, value: "DIRECT" }); return; }
  const envelope = message?.envelope, entry = pending.get(envelope?.id);
  if (message?.kind !== "response" || !entry) return;
  clearTimeout(entry.timer); pending.delete(envelope.id);
  if (envelope.ok) entry.resolve(envelope.result); else entry.reject(new Error(envelope.error));
});
function call(method, params = {}) {
  return new Promise((resolveCall, reject) => {
    const id = randomUUID(), timer = setTimeout(() => { pending.delete(id); reject(new Error("IPC timed out: " + method + "\n" + stderr)); }, 20000);
    pending.set(id, { resolve: resolveCall, reject, timer });
    child.send({ kind: "request", envelope: { id, method, params } });
  });
}
async function request(url, body, method = body === undefined ? "GET" : "POST") {
  const result = await call("http.request", { url, method, headers: body === undefined ? {} : { "content-type": "application/json" }, ...(body === undefined ? {} : { bodyBase64: Buffer.from(JSON.stringify(body)).toString("base64") }) });
  const text = Buffer.from(result.bodyBase64 ?? "", "base64").toString("utf8");
  assert.equal(result.status, 200, url + ": " + text);
  return JSON.parse(text);
}
function check(name, condition) { assert.ok(condition, name); passed++; console.log("PASS " + name); }
async function put(update) { return (await request("/api/plugins/builtins", update, "PUT")).builtins; }
try {
  const info = await call("app.info");
  check("built backend uses isolated agent directory", resolve(info.agentDir) === resolve(agentDir));
  const initial = (await request("/api/plugins/builtins")).builtins;
  check("packaged route exposes three default-on builtin switches", initial.length === 3 && initial.every(b => b.enabled));
  check("Responses provider exclusions retain existing values", initial.find(b => b.id === ids[0]).options.excludedProviders[0] === "preserved-provider");
  const created = await request("/api/agent/new", { cwd: project, type: "ensure_session", provider: "builtin-fixture", modelId: "local" });
  const sessionId = created.sessionId;
  const command = async body => (await request("/api/agent/" + sessionId, body)).data;
  const state = () => command({ type: "get_state" });
  check("packaged memory builtin restores the original ledger", (await state()).thinkingLevel === "low");
  for (const id of ids) {
    const disabled = await put({ id, enabled: false });
    check(id + " saves independently", disabled.every(b => b.enabled === (b.id !== id)));
    await command({ type: "reload" });
    if (id === "model-thinking-memory") {
      await command({ type: "set_thinking_level", level: "high" });
      await command({ type: "reload" });
      check("disabled memory stays disabled across reload", (await state()).thinkingLevel === "high");
    }
    const enabled = await put({ id, enabled: true });
    check(id + " re-enables independently", enabled.every(b => b.enabled));
    await command({ type: "reload" });
  }
  check("re-enabled memory restores the preserved level", (await state()).thinkingLevel === "low");
  const changed = await put({ id: "responses-instructions", options: { excludedProviders: ["new-provider"] } });
  check("packaged options API saves provider exclusions", changed.find(b => b.id === ids[0]).options.excludedProviders[0] === "new-provider");
  const config = JSON.parse(await readFile(join(agentDir, "extensions", "responses-instructions", "config.json"), "utf8"));
  check("option update retains unknown legacy fields", config.custom === "keep");
  await command({ type: "set_thinking_level", level: "medium" });
  const deadline = Date.now() + 3000;
  while (JSON.parse(await readFile(ledgerPath, "utf8"))["builtin-fixture/local"] !== "medium" && Date.now() < deadline) await new Promise(resolveWait => setTimeout(resolveWait, 25));
  const ledger = JSON.parse(await readFile(ledgerPath, "utf8"));
  check("manual thinking changes persist to original ledger without losing other models", ledger["builtin-fixture/local"] === "medium" && ledger["unrelated/model"] === "medium");
  check("legacy extension copies never execute", !stderr.includes("LEGACY_BUILTIN_IMPORTED") && !stdout.includes("LEGACY_BUILTIN_IMPORTED"));
  const shutdown = await call("backend.shutdown");
  check("built backend shuts down cleanly", shutdown.closed && (await exit).code === 0);
  console.log(passed + "/" + passed + " packaged builtin IPC checks passed (no model calls)");
} catch (error) {
  console.error(error); if (stderr) console.error(stderr); process.exitCode = 1;
} finally {
  if (!exited) child.kill();
  await exit;
  for (const entry of pending.values()) clearTimeout(entry.timer);
  if (process.exitCode) console.error("Diagnostics retained at " + sandbox); else await rm(sandbox, { recursive: true, force: true });
}
