import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, { tsconfigPaths: true });
const draftDir = await mkdtemp(join(tmpdir(), "pi-grill-integration-drafts-"));
process.env.PI_CODING_AGENT_DIR = draftDir;
test.after(() => rm(draftDir, { recursive: true, force: true }));
const { AgentSessionWrapper } = await jiti.import("./rpc-manager.ts");
const { default: register } = await jiti.import("../builtin/pi-grill-me/extension.ts");

async function fixture(t, answer) {
  const cwd = await mkdtemp(join(tmpdir(), "pi-grill-integration-"));
  const branch = [], tools = new Map(), hooks = new Map(), events = [], errors = [];
  const sessionId = randomUUID();
  const inner = {
    sessionId, isStreaming: false, isCompacting: false, isBashRunning: false,
    sessionManager: { getCwd: () => cwd, getBranch: () => branch }, agent: { state: {} },
    extensionRunner: {}, dispose() {},
  };
  const wrapper = new AgentSessionWrapper(inner);
  t.after(async () => { wrapper.destroy(); await rm(cwd, { recursive: true, force: true, maxRetries: 3 }); });
  const pi = {
    registerTool: value => tools.set(value.name, value), registerCommand() {},
    on: (name, fn) => hooks.set(name, fn),
    appendEntry: (customType, data) => branch.push({ id: randomUUID(), type: "custom", customType, data: structuredClone(data) }),
    sendUserMessage() {}, getAllTools: () => [],
  };
  const ctx = {
    cwd, mode: "rpc", hasUI: true, ui: wrapper.createExtensionUiContext(),
    sessionManager: { getSessionId: () => sessionId, getBranch: () => branch },
  };
  const latest = () => branch.at(-1)?.data;
  register(pi);
  wrapper.onEvent(event => {
    if (event.type !== "extension_ui_request" || event.method !== "select") return;
    events.push(event);
    queueMicrotask(async () => {
      let response;
      try {
        assert.ok(event.grill, "Real plugin metadata must survive the Desktop bridge");
        assert.equal(event.grill.sessionId, latest().id);
        assert.equal(event.grill.revision, latest().revision);
        assert.ok(event.grill.heading && event.grill.heading.length < 4000);
        const selected = answer(event, latest());
        response = selected === undefined ? { cancelled: true } : { value: selected };
      } catch (error) { errors.push(error); response = { cancelled: true }; }
      await wrapper.send({ type: "extension_ui_response", id: event.id, ...response });
    });
  });
  const call = async (name, params) => {
    const result = await tools.get(name).execute("integration", params, undefined, undefined, ctx);
    if (errors.length) throw errors[0];
    return JSON.parse(result.content[0].text);
  };
  return { events, latest, call, guard: () => hooks.get("tool_call")({ toolName: "write" }, ctx) };
}
const pick = (event, kind, targetId) => {
  const action = event.grill.actions.find(a => a.kind === kind && (targetId === undefined || a.targetId === targetId));
  assert.ok(action, "Expected real action " + kind + " " + (targetId ?? ""));
  assert.ok(event.options.includes(action.option));
  return action.option;
};
const stages = [{ stage_id: "scope", title: "使用方式", questions_complete: true }, { stage_id: "details", title: "整理流程", questions_complete: true }];
const questions = [
  { question_id: "usage", stage_id: "scope", question: "这个工具给谁用？", options: ["自己使用", "团队共享"], recommendation: "自己使用", recommendation_reason: "本地运行，不需要服务器。" },
  { question_id: "permissions", stage_id: "details", question: "谁能修改共享文件？", options: ["仅负责人", "所有成员"], recommendation: "仅负责人", when: [{ question_id: "usage", op: "eq", values: ["团队共享"] }] },
  { question_id: "category", stage_id: "details", question: "你希望怎么分类？", options: ["按类型", "按日期"], recommendation: "按类型" },
];

test("real plugin and Desktop bridge preserve stages, edit targets, conditional changes and complete final approval", { timeout: 30000 }, async t => {
  let usageAnswers = 0, edited = false, authorizing = false;
  const h = await fixture(t, (event, snapshot) => {
    const g = event.grill;
    if (g.screen === "question") {
      assert.equal((event.title.match(/第 /g) ?? []).length, 1);
      if (g.questionId === "usage") {
        usageAnswers++;
        if (usageAnswers === 2) {
          assert.equal(snapshot.approvedAt, undefined);
          assert.equal(snapshot.questions.find(q => q.id === "usage").answer, undefined);
          assert.equal(snapshot.questions.find(q => q.id === "category").answer, "按类型");
        }
        return g.actions.filter(a => a.kind === "answer")[usageAnswers === 1 ? 0 : 1].option;
      }
      return pick(event, "answer");
    }
    if (g.screen === "stage-review") return pick(event, "next");
    assert.equal(g.screen, "final-review");
    assert.ok(g.body.includes("做一个文件整理工具。"));
    assert.ok(g.heading.length < g.body.length, "Native heading must not repeat the full approval body");
    if (!edited) { edited = true; return pick(event, "edit", "usage"); }
    assert.ok(authorizing, "Editing cannot silently reuse the earlier approval");
    assert.ok(g.body.includes("团队共享") && g.body.includes("仅负责人") && g.body.includes("保留原文件"));
    return pick(event, "confirm");
  });
  const result = await h.call("grill_clarify", { query: "做一个文件整理工具。", reason: "明确使用和整理方式", stages, questions, requirements_complete: true });
  assert.equal(result.status, "open"); assert.equal(h.guard().block, true);
  assert.equal(h.latest().confirmation, "required");
  const asked = h.events.filter(e => e.grill.screen === "question").map(e => e.grill.questionId);
  assert.deepEqual(asked, ["usage", "category", "usage", "permissions"]);
  assert.equal(h.latest().questions.find(q => q.id === "category").answer, "按类型");
  authorizing = true;
  await h.call("grill_confirm", { session_id: result.session_id, boundary: "仅交付本地工具；团队共享权限仅负责人；按类型分类；预览后复制并保留原文件。" });
  assert.equal(h.latest().status, "archived"); assert.equal(h.guard(), undefined);
  assert.ok(h.events.every(e => e.grill.actions.every((a, i) => a.option === e.options[i])));
});



test("non-first recommendation labels survive the Desktop bridge without sorting or forcing the recommended answer", { timeout: 30000 }, async t => {
  for (const index of [1, 2]) {
    const options = ["在线服务", "本地工具", "命令行工具"];
    const recommendation = options[index];
    const labels = options.map((option, i) => (i + 1) + ". " + option + (i === index ? "（推荐）" : ""));
    const h = await fixture(t, event => {
      if (event.grill.screen === "question") {
        assert.deepEqual(event.grill.actions.filter(a => a.kind === "answer").map(a => a.option), labels);
        assert.deepEqual(event.options.slice(0, options.length), labels);
        return labels[0];
      }
      return pick(event, event.grill.screen === "stage-review" ? "next" : "confirm");
    });
    const result = await h.call("grill_clarify", { query: "交付方式", reason: "选择运行形式",
      stages: stages.slice(0, 1), requirements_complete: true,
      questions: [{ question_id: "delivery", stage_id: "scope", question: "如何交付？", options, recommendation }] });
    assert.equal(result.status, "archived");
    assert.deepEqual(h.latest().questions[0].options, options);
    assert.equal(h.latest().questions[0].recommendation, recommendation);
    assert.equal(h.latest().questions[0].answer, options[0]);
    assert.equal(h.guard(), undefined);
  }
});

test("cancel propagated through Desktop bridge pauses the real plugin without answering or authorizing", { timeout: 30000 }, async t => {
  const h = await fixture(t, () => undefined);
  const result = await h.call("grill_clarify", { query: "取消联调", reason: "取消路径", stages: stages.slice(0, 1), questions: questions.slice(0, 1), requirements_complete: true });
  assert.equal(result.status, "paused"); assert.equal(h.latest().questions[0].answer, undefined);
  assert.equal(h.latest().approvedAt, undefined); assert.equal(h.guard().block, true);
  const count = h.events.length;
  await h.call("grill_clarify", { session_id: result.session_id });
  assert.equal(h.events.length, count);
});
