import assert from "node:assert/strict";
import test from "node:test";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createJiti } from "jiti";
import { createEventBus } from "@earendil-works/pi-coding-agent";

const originalAgentDir = process.env.PI_CODING_AGENT_DIR;
const agentDir = await mkdtemp(join(tmpdir(), "pi-subagent-control-route-"));
process.env.PI_CODING_AGENT_DIR = agentDir;
await mkdir(join(agentDir, "agents"));
test.after(async () => {
  if (originalAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
  else process.env.PI_CODING_AGENT_DIR = originalAgentDir;
  await rm(agentDir, { recursive: true, force: true });
});
const jiti = createJiti(import.meta.url, {
  alias: { "@": process.cwd(), "next/server": join(process.cwd(), "desktop/shims/next-server.ts") },
  nativeModules: ["@earendil-works/pi-coding-agent", "@earendil-works/pi-ai", "@earendil-works/pi-agent-core"],
});
const { GET, POST } = await jiti.import("./[id]/route.ts");
const { registerSubagentPluginHost } = await jiti.import("../../../lib/subagent-extension.ts");
const id = "subagent-route-test";
const context = { params: Promise.resolve({ id }) };
function request(body) {
  return new Request(`http://localhost/api/subagents/${id}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
}

// Use the current native activation bridge, not the retired __piSubagentRuns registry.
// The controlled manager keeps route tests independent from provider/model execution.
async function installRunningSubagent(t) {
  const steered = [];
  let aborts = 0, host;
  const record = {
    id, type: "Explore", description: "Inspect", status: "running", blocking: false,
    startedAt: Date.now(), session: { sessionId: id, sessionFile: "/fixture/child.jsonl" },
  };
  const manager = {
    listAgents: () => [record], getRecord: () => record,
    steer(ref, message) { if (ref !== id || record.status !== "running") return false; steered.push(message); return true; },
    abort(ref) { if (ref !== id || record.status !== "running") return false; aborts++; record.status = "aborted"; return true; },
    abortAll() {}, async dispose() {},
  };
  const events = createEventBus(), handlers = new Map();
  const pi = {
    events, on(name, handler) { const list = handlers.get(name) ?? []; list.push(handler); handlers.set(name, list); },
    getAllTools: () => [],
  };
  const release = registerSubagentPluginHost(events, agentDir, { async bindChild() {}, async shutdownChild() {}, invalidate() {} });
  events.emit("pi-desktop:subagents:select:v1", { path: "/fixture/extension.ts" });
  const registration = {
    protocolVersion: 1, pluginId: "pi-desktop-subagents", pi, handled: false,
    module: {
      configureDesktopHost(value) { host = value; },
      default() { host.onManager(manager); },
      hasActiveWork: () => record.status === "running",
      async shutdownSubagentModule() {},
    },
  };
  events.emit("pi-desktop:subagents:register:v1", registration);
  assert.equal(registration.handled, true);
  await registration.ready;
  t.after(async () => {
    for (const handler of handlers.get("session_shutdown") ?? []) await handler();
    release();
  });
  return { steered, get aborts() { return aborts; }, stop() { record.status = "completed"; } };
}

test("subagent route reads plugin-backed live state and accepts steer and abort actions", async t => {
  const state = await installRunningSubagent(t);
  const response = await GET(new Request(`http://localhost/api/subagents/${id}`), context);
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.run.status, "running");
  assert.equal(body.run.profile, "Explore");
  assert.equal((await POST(request({ action: "steer", message: "focus on tests" }), context)).status, 200);
  assert.deepEqual(state.steered, ["focus on tests"]);
  const aborted = await POST(request({ action: "abort" }), context);
  assert.equal(aborted.status, 200);
  assert.equal((await aborted.json()).run.status, "aborted");
  assert.equal(state.aborts, 1);
});

test("subagent route preserves action validation and native completed-run rejection", async t => {
  const state = await installRunningSubagent(t);
  assert.equal((await POST(request({ action: "steer", message: "  " }), context)).status, 400);
  assert.equal((await POST(request({ action: "unknown" }), context)).status, 400);
  state.stop();
  const response = await POST(request({ action: "abort" }), context);
  assert.equal(response.status, 500);
  assert.match((await response.json()).error, /Running subagent not found/);
});

test("subagent GET returns 404 for an unknown session", async () => {
  const missingId = `missing-subagent-${Date.now()}`;
  const response = await GET(new Request(`http://localhost/api/subagents/${missingId}`), { params: Promise.resolve({ id: missingId }) });
  assert.equal(response.status, 404);
});
