import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { AgentSession } from "@earendil-works/pi-coding-agent";
import { createJiti } from "jiti";
const jiti = createJiti(import.meta.url, { tsconfigPaths: true });
const draftDir = await mkdtemp(join(tmpdir(), "pi-grill-bridge-drafts-"));
process.env.PI_CODING_AGENT_DIR = draftDir;
test.after(() => rm(draftDir, { recursive: true, force: true }));
const { AgentSessionWrapper } = await jiti.import("./rpc-manager.ts");
const { default: register } = await jiti.import("../builtin/pi-grill-me/extension.ts");
const { encodeGrillResponse, GRILL_TASK_STATUS_KEY, parseGrillTaskStatus } = await jiti.import("./grill-ui.ts");
const { grillDraftStore, draftTarget } = await jiti.import("./grill-draft-store.ts");
const HOLD = Symbol("hold");

test("draft RPC derives identity, rejects stale revisions, preserves pause and clears authoritative cancelled ENTRY", async t => {
  const h = await fixture(t, () => HOLD);
  const pending = h.call("grill_clarify", input());
  let request;
  for (let i=0;i<100&&!request;i++) { await new Promise(r=>setTimeout(r,10)); request=h.events.find(e=>e.grill); }
  assert.ok(request);
  const command={type:"grill_draft",action:"read",requestId:request.id,revision:request.grill.revision,clientId:"window-a",editSeq:0,expectedStamp:null};
  assert.equal((await h.wrapper.send(command)).conflict,false);
  assert.equal((await h.wrapper.send({...command,revision:"stale"})).conflict,true);
  const saved=await h.wrapper.send({...command,action:"write",editSeq:1,draft:{text:"retain on pause"},scope:"forged",key:"../../elsewhere"});
  assert.equal(saved.conflict,false);
  assert.deepEqual(await h.wrapper.send({type:"extension_ui_response",id:request.id,value:encodeGrillResponse(request.grill,{intent:"pause"})}),{accepted:true});
  await pending;
  const target=draftTarget(h.wrapper.sessionId,request.title,request.grill);
  const read=()=>grillDraftStore.execute(command,()=>target);
  assert.equal((await read()).current.text,"retain on pause");
  assert.equal((await h.wrapper.send({...command,action:"write",editSeq:2,expectedStamp:saved.stamp,draft:{text:"late"}})).conflict,true);
  await h.action("cancel");
  assert.equal(h.latest().status,"cancelled"); assert.equal((await read()).stamp,null);
});

test("old accepted receipt with null stamp cannot delete a new question-content draft through RPC", async t => {
  const h=await fixture(t,()=>HOLD);const pending=h.call("grill_clarify",input());let request;
  for(let i=0;i<100&&!request;i++){await new Promise(r=>setTimeout(r,10));request=h.events.find(e=>e.grill);}
  const command={type:"grill_draft",action:"read",requestId:request.id,revision:request.grill.revision,clientId:"old",editSeq:1,expectedStamp:null};
  assert.equal((await h.wrapper.send(command)).stamp,null);
  await h.wrapper.send({type:"extension_ui_response",id:request.id,value:encodeGrillResponse(request.grill,{intent:"pause"})});await pending;
  const newer=draftTarget(h.wrapper.sessionId,request.title,{...request.grill,body:"new question content"});
  await grillDraftStore.observe(newer);
  const saved=await grillDraftStore.execute({...command,action:"write",clientId:"new",draft:{text:"new draft"}},()=>newer);
  await h.wrapper.send({...command,action:"clear",editSeq:2});
  const current=await grillDraftStore.execute(command,()=>newer);
  assert.equal(current.stamp,saved.stamp);assert.equal(current.current.text,"new draft");
});

test("draft accepted receipt permits only CAS clear after SSE consumed request; archived ENTRY clears task", async t => {
  const h=await fixture(t,()=>HOLD);const pending=h.call("grill_clarify",input());let request;
  for(let i=0;i<100&&!request;i++){await new Promise(r=>setTimeout(r,10));request=h.events.find(e=>e.grill);}
  const command={type:"grill_draft",action:"write",requestId:request.id,revision:request.grill.revision,clientId:"a",editSeq:1,expectedStamp:null,draft:{text:"answer"}};
  const saved=await h.wrapper.send(command);assert.equal(saved.conflict,false);
  await h.wrapper.send({type:"extension_ui_response",id:request.id,value:encodeGrillResponse(request.grill,{intent:"pause"})});await pending;
  assert.equal((await h.wrapper.send({...command,action:"clear",editSeq:2,expectedStamp:saved.stamp})).conflict,false);
  const target=draftTarget(h.wrapper.sessionId,request.title,request.grill);
  await grillDraftStore.execute({...command,editSeq:3},()=>target);
  // A disappearing status alone must not erase the draft.
  h.wrapper.createExtensionUiContext().setStatus(GRILL_TASK_STATUS_KEY,undefined);
  assert.notEqual((await grillDraftStore.execute({...command,action:"read"},()=>target)).stamp,null);
  h.branch.push({type:"custom",customType:"grill-me/state",data:{...h.latest(),status:"archived"}});
  h.wrapper.createExtensionUiContext().setStatus(GRILL_TASK_STATUS_KEY,undefined);
  assert.equal((await grillDraftStore.execute({...command,action:"read"},()=>target)).stamp,null);
});

async function fixture(t, answer) {
  const cwd = await mkdtemp(join(tmpdir(), "pi-grill-actions-"));
  const branch = [], tools = new Map(), commands = new Map(), hooks = new Map(), messages = [], events = [], errors = [];
  const sid = randomUUID(); let ctx;
  const inner = {
    sessionId: sid, isStreaming: false, isCompacting: false, isBashRunning: false, isIdle: true,
    sessionManager: { getCwd: () => cwd, getBranch: () => branch }, agent: { state: {}, abort() {} },
    abortRetry() {}, abortCompaction() {}, abortBranchSummary() {}, dispose() {},
    prompt: AgentSession.prototype.prompt, _tryExecuteExtensionCommand: AgentSession.prototype._tryExecuteExtensionCommand,
    abort: AgentSession.prototype.abort, waitForIdle: AgentSession.prototype.waitForIdle,
    _extensionRunner: { getCommand: name => commands.get(name), createCommandContext: () => ({ ...ctx, waitForIdle: async () => {} }), emitError: error => errors.push(error) },
    extensionRunner: {},
  };
  const wrapper = new AgentSessionWrapper(inner);
  t.after(async () => { wrapper.destroy(); await rm(cwd, { recursive: true, force: true, maxRetries: 3 }); });
  ctx = { cwd, mode: "rpc", hasUI: true, ui: wrapper.createExtensionUiContext(),
    sessionManager: { getSessionId: () => sid, getBranch: () => branch } };
  const pi = { registerTool: value => tools.set(value.name, value), registerCommand: (name, value) => commands.set(name, value),
    on: (name, fn) => hooks.set(name, fn), appendEntry: (customType, data) => branch.push({ id: randomUUID(), type: "custom", customType, data: structuredClone(data) }),
    sendUserMessage: message => messages.push(message), getAllTools: () => [] };
  register(pi);
  wrapper.onEvent(event => {
    events.push(event);
    if (event.type !== "extension_ui_request" || !["select", "confirm"].includes(event.method)) return;
    queueMicrotask(async () => {
      try {
        const value = event.method === "confirm" ? true : answer(event);
        if (value === HOLD) return;
        const response = event.method === "confirm" ? { confirmed: value } : value === undefined ? { cancelled: true } : { value };
        const result = await wrapper.send({ type: "extension_ui_response", id: event.id, ...response });
        assert.equal(result.accepted, true);
      } catch (error) { errors.push(error); await wrapper.send({ type: "extension_ui_response", id: event.id, cancelled: true }); }
    });
  });
  const latest = () => branch.at(-1)?.data;
  const call = async (name, args) => {
    const result = await tools.get(name).execute("test", args, undefined, undefined, ctx);
    if (errors.length) throw errors[0];
    return JSON.parse(result.content[0].text);
  };
  const task = () => parseGrillTaskStatus(wrapper.extensionStatuses.get(GRILL_TASK_STATUS_KEY));
  const action = (action, expected = task()) => wrapper.send({ type: "grill_task_action", action, taskId: expected.sessionId, revision: expected.revision });
  return { wrapper, inner, branch, events, latest, call, task, action, messages, errors, hooks, ctx,
    guard: toolName => hooks.get("tool_call")({ toolName }, ctx) };
}
const pick = (event, kind) => event.grill.actions.find(a => a.kind === kind).option;
const input = () => ({ query: "整理本地文件，不删除原文件", reason: "确认使用范围", requirements_complete: true,
  questions: [{ question_id: "q1", question: "谁使用？", options: ["自己", "团队"], recommendation: "自己" }] });

test("real plugin plus SDK command dispatch: pause permits discussion, button resume reaches approval without user commands", { timeout: 30000 }, async t => {
  let pausing = true;
  const h = await fixture(t, event => {
    if (pausing) return encodeGrillResponse(event.grill, { intent: "pause" });
    if (event.grill.screen === "question") return encodeGrillResponse(event.grill, { intent: "answer", option: pick(event, "answer"), text: "需要导出清单" });
    return pick(event, "confirm");
  });
  const result = await h.call("grill_clarify", input());
  assert.equal(result.status, "paused"); assert.equal(h.task().status, "paused");
  const old = h.task(), version = h.latest().revision, count = h.events.filter(e => e.grill).length;
  assert.equal(await h.hooks.get("input")({ source: "rpc", text: "我想先讨论一下导出方式。" }, h.ctx).then(r => r.action), "continue");
  assert.equal(h.guard("read"), undefined);
  assert.equal(h.guard("write").block, true); assert.equal(h.guard("write").terminate, undefined);
  assert.equal((await h.call("grill_clarify", { session_id: result.session_id })).status, "paused");
  assert.equal(h.latest().revision, version); assert.equal(h.events.filter(e => e.grill).length, count);
  assert.equal((await h.call("grill_confirm", { session_id: result.session_id, boundary: "不允许推进" })).status, "paused");
  assert.equal(h.events.filter(e => e.grill).length, count);
  pausing = false;
  const resumed = await h.action("resume");
  assert.equal(resumed.accepted, true);
  assert.equal(h.latest().status, "archived"); assert.equal(h.guard("write"), undefined);
  assert.equal(h.latest().questions[0].answer, "自己\n需要导出清单");
  assert.equal(h.latest().questions[0].answerKind, "custom");
  assert.equal(h.task(), undefined); assert.deepEqual(h.errors, []);
  assert.ok(h.messages.some(message => message.includes("人工确认")));
  assert.ok(h.messages.every(message => !message.includes(result.session_id)));
  assert.deepEqual(await h.action("resume", old), { accepted: false });
});

test("paused final review resumes exactly that review, then releases the implementation guard", { timeout: 30000 }, async t => {
  let pauseFinal = true;
  const h = await fixture(t, event => event.grill.screen === "question" ? pick(event, "answer")
    : pauseFinal ? encodeGrillResponse(event.grill, { intent: "pause" }) : pick(event, "confirm"));
  const result = await h.call("grill_clarify", input());
  assert.equal(result.status, "paused"); assert.equal(h.latest().checkpoint.screen, "final-review");
  const questionsBefore = h.events.filter(e => e.grill?.screen === "question").length;
  pauseFinal = false; await h.action("resume");
  assert.equal(h.latest().status, "archived"); assert.equal(h.guard("write"), undefined);
  assert.equal(h.events.filter(e => e.grill?.screen === "question").length, questionsBefore);
  assert.deepEqual(h.errors, []);
});

test("paused discussion is reviewed on resume before reusing the old final scheme", { timeout: 30000 }, async t => {
  let confirm = false;
  const h = await fixture(t, event => event.grill.screen === "question" ? pick(event, "answer")
    : confirm ? pick(event, "confirm") : encodeGrillResponse(event.grill, { intent: "pause" }));
  await h.call("grill_clarify", input());
  const paused = h.latest(), count = h.events.filter(e => e.grill).length;
  h.branch.push({ id: randomUUID(), type: "message", message: { role: "user", content: "另外增加 JSON 清单导出，但不要修改原文件。" } });
  confirm = true;
  await h.action("resume");
  assert.equal(h.latest().status, "open"); assert.equal(h.latest().approvedAt, undefined);
  assert.deepEqual(h.latest().questions, paused.questions);
  assert.equal(h.events.filter(e => e.grill).length, count, "Resume must not immediately reuse the old final approval");
  assert.ok(h.messages.some(text => text.includes("暂停期间") && text.includes("不等于已确认")));
  assert.equal(h.guard("write").block, true);
  await h.call("grill_confirm", { session_id: paused.id, boundary: "整理本地文件，增加 JSON 清单导出，不修改原文件。" });
  assert.equal(h.latest().status, "archived"); assert.equal(h.guard("write"), undefined);
});

test("task actions wait for extension state restoration before validating a dormant task", { timeout: 30000 }, async t => {
  let pausing = true;
  const h = await fixture(t, event => pausing ? encodeGrillResponse(event.grill, { intent: "pause" })
    : pick(event, event.grill.screen === "question" ? "answer" : "confirm"));
  await h.call("grill_clarify", input()); const paused = h.task();
  h.wrapper.extensionStatuses.delete(GRILL_TASK_STATUS_KEY);
  let bindings = 0;
  const wait = h.wrapper.waitForExtensionsBound.bind(h.wrapper);
  h.wrapper.waitForExtensionsBound = async () => {
    bindings++; await wait(); await h.hooks.get("session_start")({}, h.ctx);
  };
  pausing = false;
  assert.deepEqual(await h.action("resume", paused), { accepted: true });
  assert.ok(bindings > 0); assert.equal(h.latest().status, "archived"); assert.equal(h.guard("write"), undefined);
});

test("end action is separate from pause and cannot approve or revive the task", { timeout: 30000 }, async t => {
  const h = await fixture(t, event => encodeGrillResponse(event.grill, { intent: "pause" }));
  await h.call("grill_clarify", input()); const old = h.task();
  assert.deepEqual(await h.action("resume", { ...old, revision: "stale" }), { accepted: false });
  h.inner.isStreaming = true;
  await assert.rejects(h.action("resume"), /busy/); h.inner.isStreaming = false;
  await h.action("cancel");
  assert.equal(h.latest().status, "cancelled"); assert.equal(h.latest().approvedAt, undefined);
  assert.equal(h.latest().questions[0].answer, undefined); assert.equal(h.task(), undefined);
  assert.deepEqual(await h.action("resume", old), { accepted: false });
  assert.deepEqual(h.errors, []);
});

test("inline forged or stale response is rejected without consuming the current question", { timeout: 30000 }, async t => {
  const h = await fixture(t, () => HOLD);
  const progress = h.call("grill_clarify", input());
  let request;
  for (let i = 0; i < 100 && !request; i++) { await new Promise(resolve => setTimeout(resolve, 10)); request = h.events.find(e => e.grill); }
  assert.ok(request);
  const forged = encodeGrillResponse({ ...request.grill, revision: "stale" }, { intent: "answer", text: "不可采用" });
  assert.deepEqual(await h.wrapper.send({ type: "extension_ui_response", id: request.id, value: forged }), { accepted: false });
  assert.equal(h.wrapper.pendingUiRequests.size, 1);
  assert.deepEqual(await h.wrapper.send({ type: "extension_ui_response", id: request.id, value: encodeGrillResponse(request.grill, { intent: "pause" }) }), { accepted: true });
  assert.equal((await progress).status, "paused");
  assert.deepEqual(await h.wrapper.send({ type: "extension_ui_response", id: request.id, value: pick(request, "answer") }), { accepted: false });
});

test("Stop during a button-resumed question retains a recoverable pause instead of requiring a repair command", { timeout: 30000 }, async t => {
  let mode = "pause";
  const h = await fixture(t, event => mode === "pause" ? encodeGrillResponse(event.grill, { intent: "pause" })
    : mode === "hold" ? HOLD : pick(event, event.grill.screen === "question" ? "answer" : "confirm"));
  await h.call("grill_clarify", input());
  const count = h.events.filter(e => e.grill).length;
  mode = "hold"; const resuming = h.action("resume");
  for (let i = 0; i < 100 && h.events.filter(e => e.grill).length === count; i++) await new Promise(resolve => setTimeout(resolve, 10));
  assert.equal(h.events.filter(e => e.grill).length, count + 1);
  await h.wrapper.send({ type: "abort" }); await resuming;
  assert.equal(h.latest().status, "paused"); assert.equal(h.task().status, "paused");
  assert.equal(h.latest().questions[0].answer, undefined); assert.equal(h.guard("write").block, true);
  mode = "answer"; await h.action("resume");
  assert.equal(h.latest().status, "archived"); assert.equal(h.guard("write"), undefined); assert.deepEqual(h.errors, []);
});
