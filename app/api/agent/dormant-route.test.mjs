import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import ts from "typescript";

const source = await readFile(new URL("./[id]/route.ts", import.meta.url), "utf8");
function harness(existing, { path = "/history", readyError, historyError } = {}) {
  const calls = [];
  const starts = [];
  const wrapper = existing ?? {
    isAlive: () => true,
    sessionId: "real-id",
    ensureReadyAndTouch: async () => { calls.push("ready"); if (readyError) throw readyError; },
    send: async command => { calls.push(command.type); return {}; },
  };
  const modules = {
    "next/server": { NextResponse: { json: (data, init) => Response.json(data, init) } },
    "@/lib/session-reader": { resolveSessionPath: async () => path },
    "@/lib/rpc-manager": {
      getRpcSession: () => existing,
      runDormantSessionHistoryCommand: async (id, file, command) => {
        calls.push(["history", id, file, command]);
        if (historyError) throw historyError;
        return command.type === "fork" ? { cancelled: false, newSessionId: "child" } : { cancelled: false };
      },
      startRpcSession: async (...args) => { calls.push("start"); starts.push(args); return { session: wrapper, realSessionId: wrapper.sessionId }; },
    },
  };
  const module = { exports: {} };
  new Function("require", "module", "exports", ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText)(id => modules[id], module, module.exports);
  return {
    calls,
    starts,
    get: () => module.exports.GET(new Request("http://localhost/agent"), { params: Promise.resolve({ id: "history" }) }),
    post: type => module.exports.POST(new Request("http://localhost/agent", { method: "POST", body: JSON.stringify(typeof type === "string" ? { type } : type) }), { params: Promise.resolve({ id: "history" }) }),
  };
}

test("ensure_session is explicit readiness/touch activation and returns the real id, not an SDK command", async () => {
  const h = harness();
  const response = await h.post("ensure_session");
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { success: true, data: { sessionId: "real-id" } });
  assert.deepEqual(h.calls, ["start", "ready"]);
});

for (const type of ["get_state", "get_tools", "get_commands"]) {
  test(`${type} does not cold-start dormant history`, async () => {
    const h = harness();
    const response = await h.post(type);
    assert.equal(response.status, 409);
    assert.equal((await response.json()).code, "session_dormant");
    assert.deepEqual(h.calls, []);
  });
}

test("dormant set_model forwards explicit identity before startup and then applies the selection", async () => {
  const h = harness();
  const response = await h.post({ type: "set_model", provider: "openrouter", modelId: "chosen", modelIdentityVersion: 1 });
  assert.equal(response.status, 200);
  assert.deepEqual(h.starts[0][3], { initialModel: { provider: "openrouter", modelId: "chosen" }, modelIdentityVersion: 1 });
  assert.deepEqual(h.calls, ["start", "set_model"]);
});

test("dormant legacy set_model does not invent an explicit identity version", async () => {
  const h = harness();
  const response = await h.post({ type: "set_model", provider: "openrouter", modelId: "old" });
  assert.equal(response.status, 200);
  assert.deepEqual(h.starts[0][3], { initialModel: { provider: "openrouter", modelId: "old" } });
});

test("GET distinguishes dormant runtime from an existing background-active runtime without activation", async () => {
  const dormant = harness();
  assert.deepEqual(await (await dormant.get()).json(), { running: false, runtimeActive: false, backgroundActive: false });
  assert.deepEqual(dormant.calls, []);
  const active = harness({ isAlive: () => true, isBackgroundActive: () => true, send: async () => ({ isStreaming: false }) });
  assert.deepEqual(await (await active.get()).json(), { running: true, runtimeActive: true, backgroundActive: true, state: { isStreaming: false } });
});

for (const command of [{ type: "fork", entryId: "user-entry" }, { type: "navigate_tree", targetId: "user-entry" }]) {
  test("dormant " + command.type + " edits history without starting a model runtime", async () => {
    const h = harness();
    const response = await h.post(command);
    assert.equal(response.status, 200);
    assert.equal((await response.json()).data.cancelled, false);
    assert.deepEqual(h.calls, [["history", "history", "/history", command]]);
    assert.equal(h.starts.length, 0);
  });
  test("live " + command.type + " keeps runtime busy guards and extension handling", async () => {
    const calls = [];
    const h = harness({ isAlive: () => true, send: async body => { calls.push(body); return { cancelled: false }; } });
    assert.equal((await h.post(command)).status, 200);
    assert.deepEqual(calls, [command]);
    assert.deepEqual(h.calls, []);
  });
}

test("history failures reach the caller without activating a session", async () => {
  const h = harness(undefined, { historyError: new Error("Invalid entry ID for forking") });
  const response = await h.post({ type: "fork", entryId: "missing" });
  assert.equal(response.status, 500);
  assert.equal((await response.json()).error, "Invalid entry ID for forking");
  assert.equal(h.starts.length, 0);
  const missing = harness(undefined, { path: null });
  assert.equal((await missing.post({ type: "fork", entryId: "missing" })).status, 404);
  assert.deepEqual(missing.calls, []);
});

test("activation reports missing sessions and readiness errors", async () => {
  assert.equal((await harness(undefined, { path: null }).post("ensure_session")).status, 404);
  const response = await harness(undefined, { readyError: new Error("broken binding") }).post("ensure_session");
  assert.equal(response.status, 500);
  assert.equal((await response.json()).error, "broken binding");
});
