import assert from "node:assert/strict";
import test from "node:test";
import { normalizeGrillUi, acceptsGrillResponse, encodeGrillResponse, parseGrillResponse, parseGrillTaskStatus, GRILL_TASK_STATUS_KEY } from "./grill-ui.ts";

const context = () => ({ kind: "pi-grill-me", version: 1, sessionId: "task", revision: "r1", screen: "question", questionId: "q1",
  interaction: "inline-v1", stages: [], body: "完整正文", taskTitle: "本地任务", actions: [{ kind: "answer", option: "选项原值", label: "显示名称" }, { kind: "pause", option: "暂停" }] });

test("unstaged tasks use native UI and preserve opted-in fields and exact action values", () => {
  const raw = context();
  const clean = normalizeGrillUi(raw, raw.actions.map(a => a.option));
  assert.equal(clean.interaction, "inline-v1");
  assert.deepEqual(clean.stages, []);
  assert.equal(clean.actions[0].label, "显示名称");
  assert.equal(clean.taskTitle, "本地任务");
  assert.equal(acceptsGrillResponse("显示名称", clean), false);
  assert.equal(acceptsGrillResponse("选项原值", clean), true);
});

test("inline answers bind task, question, screen and revision and cannot forge approval", () => {
  const g = context();
  for (const value of [{ intent: "answer", text: "自由输入" }, { intent: "answer", option: "选项原值", text: "额外条件" }, { intent: "pause" }, { intent: "cancel" }]) {
    const encoded = encodeGrillResponse(g, value);
    assert.equal(acceptsGrillResponse(encoded, g), true);
    assert.equal(parseGrillResponse(encoded, g).intent, value.intent);
    for (const change of [{ revision: "r2" }, { questionId: "q2" }, { sessionId: "other" }, { screen: "final-review" }, { interaction: undefined }]) assert.equal(parseGrillResponse(encoded, { ...g, ...change }), undefined);
  }
  for (const response of [{ intent: "confirm" }, { intent: "answer" }, { intent: "answer", option: "暂停" }, { intent: "answer", text: "字".repeat(4001) },
    { intent: "feedback", text: "不能在提问中假装回顾" }, { intent: "pause", text: "隐藏修改" }, { intent: "cancel", option: "选项原值" }, { intent: "answer", text: "输入", approved: true }]) {
    assert.equal(parseGrillResponse(encodeGrillResponse(g, response), g), undefined);
  }
  const review = { ...g, screen: "final-review", questionId: undefined, actions: [{ kind: "confirm", option: "确认并继续" }, { kind: "pause", option: "暂停" }] };
  assert.equal(parseGrillResponse(encodeGrillResponse(review, { intent: "feedback", text: "需要修改" }), review).intent, "feedback");
  assert.equal(parseGrillResponse(encodeGrillResponse(review, { intent: "answer", text: "确认" }), review), undefined);
  assert.equal(acceptsGrillResponse("确认并继续", review), true);
});

test("grouped display must preserve every character of the full body", () => {
  const sections = [{ title: "你的需求", body: "全文\n末尾" }, { title: "本次执行", body: "<script>纯文本</script>" }];
  const raw = { ...context(), screen: "final-review", sections, body: sections.map(s => `${s.title}：\n${s.body}`).join("\n\n") };
  assert.deepEqual(normalizeGrillUi(raw, raw.actions.map(a => a.option)).sections, sections);
  assert.equal(normalizeGrillUi({ ...raw, body: raw.body + "不允许隐藏" }, raw.actions.map(a => a.option)), undefined);
  assert.equal(normalizeGrillUi({ ...raw, sections: [{ title: "删除正文", body: "只剩摘要" }] }, raw.actions.map(a => a.option)), undefined);
});

test("task status excludes invalid states and untrusted arbitrary fields", () => {
  const raw = { kind: GRILL_TASK_STATUS_KEY, version: 1, sessionId: "task", revision: "r1", status: "paused", title: "需求", hasFeedback: true, approved: true };
  const clean = parseGrillTaskStatus(JSON.stringify(raw));
  assert.equal(clean.status, "paused"); assert.equal(clean.hasFeedback, true); assert.equal("approved" in clean, false);
  for (const value of ["broken", null, { ...raw, version: 2 }, { ...raw, status: "archived" }, { ...raw, hasFeedback: "yes" }, { ...raw, title: "" }]) assert.equal(parseGrillTaskStatus(value), undefined);
});
