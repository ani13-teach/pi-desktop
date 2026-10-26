import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { Script } from "node:vm";
import ts from "typescript";
const source = ts.createSourceFile("useAgentSession.ts", await readFile(new URL("./useAgentSession.ts", import.meta.url), "utf8"), ts.ScriptTarget.Latest, true);
function callback(name, context) {
  let found;
  function visit(node) { if (ts.isVariableDeclaration(node) && node.name.getText(source) === name) found = node; ts.forEachChild(node, visit); }
  visit(source); assert.ok(found, name);
  const javascript = ts.transpileModule(`(${found.initializer.arguments[0].getText(source)})`, { compilerOptions: { target: ts.ScriptTarget.ESNext } }).outputText;
  return new Script(javascript).runInNewContext(context);
}
const task = { kind: "pi-grill-me/task", version: 1, sessionId: "task", revision: "r1", status: "paused", title: "需求" };

test("UI response waits for acceptance and only closes the matching session request", async () => {
  let resolve, dialog = { id: "q1" }, writes = 0;
  const sid = { current: "chat-a" };
  const respond = callback("respondToExtensionUi", { sessionIdRef: sid, sendAgentCommand: () => new Promise(done => { resolve = done; }),
    setExtensionDialog: next => { writes++; dialog = next(dialog); } });
  const pending = respond({ id: "q1" }, { value: "真实回答" });
  assert.equal(dialog.id, "q1"); assert.equal(writes, 0);
  resolve({ accepted: true }); assert.equal(await pending, true); assert.equal(dialog, null);
  dialog = { id: "new-request" }; const later = respond({ id: "old-request" }, { value: "旧回答" });
  sid.current = "chat-b"; resolve({ accepted: true }); await later;
  assert.equal(dialog.id, "new-request"); assert.equal(writes, 1);
});

test("failed, stale and missing-session replies preserve the dialog for retry", async () => {
  for (const send of [async () => { throw Error("offline"); }, async () => ({ accepted: false })]) {
    let closes = 0;
    const respond = callback("respondToExtensionUi", { sessionIdRef: { current: "chat" }, sendAgentCommand: send, setExtensionDialog: () => { closes++; } });
    assert.equal(await respond({ id: "q" }, { value: "草稿" }), false); assert.equal(closes, 0);
  }
  const missing = callback("respondToExtensionUi", { sessionIdRef: { current: null } });
  assert.equal(await missing({ id: "q" }, { value: "草稿" }), false);
});

test("human task actions use the dedicated version-bound channel without submitting or clearing chat input", async () => {
  const calls = []; let resolve;
  const context = { sessionIdRef: { current: "chat" }, agentRunningRef: { current: false }, bashRunningRef: { current: false }, grillTaskActionRef: { current: null },
    sendAgentCommand: (sid, command) => { calls.push([sid, command]); return new Promise(done => { resolve = done; }); } };
  const act = callback("handleGrillTaskAction", context);
  const pending = act(task, "resume");
  await assert.rejects(act(task, "resume"), /busy/);
  assert.equal(calls.length, 1); assert.equal(calls[0][0], "chat");
  assert.deepEqual(JSON.parse(JSON.stringify(calls[0][1])), { type: "grill_task_action", action: "resume", taskId: "task", revision: "r1" });
  resolve({ accepted: true }); await pending; assert.equal(context.grillTaskActionRef.current, null);
  const stale = act(task, "cancel"); resolve({ accepted: false }); await assert.rejects(stale, /changed/);
  assert.equal(context.grillTaskActionRef.current, null);
});

test("discussion and shell activity block task advancement buttons without disabling the discussion channel", async () => {
  for (const state of [{ agent: true, shell: false }, { agent: false, shell: true }]) {
    let sent = false;
    const act = callback("handleGrillTaskAction", { sessionIdRef: { current: "chat" }, agentRunningRef: { current: state.agent }, bashRunningRef: { current: state.shell },
      grillTaskActionRef: { current: null }, sendAgentCommand: async () => { sent = true; } });
    await assert.rejects(act(task, "resume"), /busy/); assert.equal(sent, false);
  }
});
