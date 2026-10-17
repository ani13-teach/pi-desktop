import test from "node:test";
import tokenAudit from "./index.ts";

function harness(cwd, tokenize) {
  const handlers = new Map();
  const commands = new Map();
  const notices = [];
  const ctx = {
    cwd, hasUI: true, ui: { notify: (...args) => notices.push(args) },
    sessionManager: { getSessionId: () => "session-one" },
    model: { id: "test-model", provider: "local-test" },
  };
  tokenAudit({
    on: (name, handler) => { handlers.set(name, handler); },
    registerCommand: (name, definition) => { commands.set(name, definition); },
  }, tokenize);
  return {
    ctx, notices,
    command: args => commands.get("token-audit").handler(args, ctx),
    emit: (name, event = {}) => handlers.get(name)?.(event, ctx),
  };
}

async function withHarness(run, tokenize = async () => ({ local_field_tokens: 10 })) {
  const cwd = await mkdtemp(join(tmpdir(), "pi-token-lifecycle-"));
  try { await run(harness(cwd, tokenize), cwd); }
  finally { await rm(cwd, { recursive: true, force: true }); }
}

test("一次性启用只捕获正常回合，钩子不替换payload，用量含缓存", async () => {
  let calls = 0;
  await withHarness(async (h, cwd) => {
    await h.command("next");
    const payload = { instructions: "protected", input: "question" };
    await h.emit("before_provider_request", { payload });
    assert.equal(calls, 0);
    await h.emit("agent_start");
    await h.emit("before_provider_request", { payload });
    assert.equal(calls, 0);
    await h.emit("turn_start");
    const original = JSON.stringify(payload);
    assert.equal(await h.emit("before_provider_request", { payload }), undefined);
    assert.equal(JSON.stringify(payload), original);
    assert.equal(calls, 1);
    const state = await readJson(join(cwd, ".pi/token-audit/control.json"));
    assert.equal(state.remaining, 0);
    await h.emit("message_end", { message: {
      role: "assistant", model: "test-model", responseId: "test-response", stopReason: "stop",
      usage: { input: 5, cacheRead: 10, cacheWrite: 2, output: 3 },
    } });
    const usage = await readJson(join(state.last_output, "usage.json"));
    assert.equal(usage.association, "single_request_turn");
    assert.equal(usage.reported_input_total, 17);
    assert.equal(usage.difference, 7);
    await h.emit("turn_end");
    await h.emit("turn_start");
    await h.emit("before_provider_request", { payload });
    assert.equal(calls, 1);
  }, async (_worker, _directory, data) => {
    calls += 1;
    assert.equal(data.capture_stage, "extension_before_provider_request");
    assert.equal(data.blocks.find(b => b.category === "system").visibility, "count_only");
    return { local_field_tokens: 10 };
  });
});

test("同一回合多次请求不冒充一对一用量", async () => {
  await withHarness(async (h, cwd) => {
    await h.command("next");
    await h.emit("agent_start");
    await h.emit("turn_start");
    await h.emit("before_provider_request", { payload: { input: "a" } });
    await h.emit("before_provider_request", { payload: { input: "b" } });
    await h.emit("message_end", { message: { role: "assistant", model: "test-model", usage: { input: 100 } } });
    const state = await readJson(join(cwd, ".pi/token-audit/control.json"));
    const usage = await readJson(join(state.last_output, "usage.json"));
    assert.equal(usage.association, "ambiguous");
    assert.equal(usage.request_attempts, 2);
    assert.equal(usage.reported_input_total, undefined);
  });
});

test("其他会话、关闭状态、未知格式不捕获原文", async () => {
  let calls = 0;
  await withHarness(async (h, cwd) => {
    await writeJson(join(cwd, ".pi/token-audit/control.json"), { session_id: "other", remaining: 1 });
    await h.emit("agent_start");
    await h.emit("turn_start");
    await h.emit("before_provider_request", { payload: { input: "text" } });
    assert.equal(calls, 0);
    await h.command("next");
    await h.command("off");
    await h.emit("before_provider_request", { payload: { input: "text" } });
    assert.equal(calls, 0);
    await h.command("next");
    await h.emit("before_provider_request", { payload: { secret: "unknown-format" } });
    assert.equal(calls, 0);
    assert.equal((await readJson(join(cwd, ".pi/token-audit/control.json"))).remaining, 0);
  }, async () => { calls += 1; return { local_field_tokens: 1 }; });
});

test("worker故障不阻止请求且不回显秘密", async () => {
  await withHarness(async h => {
    await h.command("next");
    await h.emit("agent_start");
    await h.emit("turn_start");
    const payload = { input: "sensitive" };
    assert.equal(await h.emit("before_provider_request", { payload }), undefined);
    assert.deepEqual(payload, { input: "sensitive" });
    assert.ok(!JSON.stringify(h.notices).includes("secret-error"));
  }, async () => { throw new Error("secret-error"); });
});

test("结束/关停没有可关联响应时保留未匹配状态", async () => {
  for (const end of ["agent_end", "session_shutdown"]) {
    await withHarness(async (h, cwd) => {
      await h.command("next");
      await h.emit("agent_start");
      await h.emit("turn_start");
      await h.emit("before_provider_request", { payload: { input: "text" } });
      await h.emit(end);
      const state = await readJson(join(cwd, ".pi/token-audit/control.json"));
      assert.equal((await readJson(join(state.last_output, "usage.json"))).association, "unmatched");
    });
  }
});

test("取消本地worker不会回显输入", async () => {
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(runWorker("unused.py", tmpdir(), { secret: "hidden" }, controller.signal), /token_audit_cancelled/);
});

import assert from "node:assert/strict";
import { collectPayload, reconcileUsage, runWorker, readJson, writeJson } from "./core.ts";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("Responses分块不修改请求，系统内容只计数，凭据/图片/思考不被采集", () => {
  const payload = {
    instructions: 'base<project_context><project_instructions path="C:/work/AGENTS.md">rule</project_instructions></project_context><skills>list</skills><cwd>C:/work</cwd>',
    tools: [{ type: "function", name: "read", description: "description", parameters: { type: "object" }, headers: { authorization: "secret-header" } }],
    input: [
      { role: "user", content: [{ type: "input_text", text: "你好" }, { type: "input_image", image_url: "secret-image" }] },
      { role: "developer", content: "protected" },
      { type: "function_call", arguments: '{"path":"a"}' },
      { type: "function_call_output", output: "secret-result" },
      { type: "reasoning", encrypted_content: "secret-reasoning" },
    ],
    headers: { authorization: "secret" }, api_key: "secret-key",
  };
  const original = JSON.stringify(payload);
  const { blocks, excluded } = collectPayload(payload);
  assert.equal(JSON.stringify(payload), original);
  assert.deepEqual(blocks.filter(b => b.visibility === "text").map(b => b.text), ["你好"]);
  const serialized = JSON.stringify(blocks);
  for (const secret of ["secret-header", "secret-image", "secret-reasoning", "secret-key"]) assert.ok(!serialized.includes(secret));
  assert.ok(blocks.some(b => b.category === "project_rules" && b.source === "C:/work/AGENTS.md"));
  assert.ok(blocks.some(b => b.category === "skills"));
  assert.equal(excluded.non_text_content, 1);
  assert.equal(excluded.reasoning_content, 1);
});

test("独立系统分块拼接不丢失或重复原文", () => {
  const instructions = 'a<project_context>x<project_instructions path="z">中文</project_instructions>y</project_context>b<skills>s</skills>c';
  assert.equal(collectPayload({ instructions }).blocks.map(b => b.text).join(""), instructions);
});

test("Anthropic工具结果不能伪装成用户文本", () => {
  const { blocks } = collectPayload({
    system: [{ type: "text", text: "system" }],
    messages: [{ role: "user", content: [
      { type: "text", text: "question" },
      { type: "tool_result", content: [{ type: "text", text: "private-result" }] },
      { type: "tool_use", input: { key: "private-call" } },
      { type: "thinking", thinking: "private-thinking" },
    ] }],
  });
  assert.deepEqual(blocks.filter(b => b.visibility === "text").map(b => b.text), ["question"]);
  assert.equal(blocks.find(b => b.text === "private-result").category, "tool_results");
});

test("Google系统与函数结果分类，未知格式不落原始请求", () => {
  const { blocks } = collectPayload({
    systemInstruction: { parts: [{ text: "system" }] },
    contents: [{ role: "user", parts: [{ text: "question" }, { functionResponse: { response: { secret: "value" } } }, { inlineData: { data: "image" } }] }],
  });
  assert.deepEqual(blocks.filter(b => b.visibility === "text").map(b => b.text), ["question"]);
  assert.equal(blocks.find(b => b.category === "tool_results").visibility, "count_only");
  assert.deepEqual(collectPayload({ unknown: "secret" }).blocks, []);
});

test("对账包含缓存输入，不把未知用量当0", () => {
  assert.equal(reconcileUsage({ input: 120, cacheRead: 1000, cacheWrite: 50, output: 2 }, 1100).reported_input_total, 1170);
  assert.equal(reconcileUsage({ input: 120, cacheRead: 1000, cacheWrite: 50 }, 1100).difference, 70);
  assert.equal(reconcileUsage({}, 12).reported_input_total, null);
  assert.equal(reconcileUsage({ input: -1 }, 12).difference, null);
});

test("本地JSON读写，损坏状态不自动启动", async () => {
  const directory = await mkdtemp(join(tmpdir(), "pi-token-audit-"));
  try {
    const file = join(directory, "control.json");
    assert.deepEqual(await readJson(file), {});
    await writeJson(file, { remaining: 1 });
    assert.equal((await readJson(file)).remaining, 1);
    assert.equal(JSON.parse(await readFile(file, "utf8")).remaining, 1);
  } finally { await rm(directory, { recursive: true, force: true }); }
});

test("真实Python离线端到端导出与用量对账", async () => {
  const cwd = await mkdtemp(join(tmpdir(), "pi-token-real-"));
  const { fileURLToPath } = await import("node:url");
  const worker = fileURLToPath(new URL("./worker.py", import.meta.url));
  try {
    const h = harness(cwd, (_path, directory, data, signal) => runWorker(worker, directory, data, signal));
    await h.command("next");
    await h.emit("agent_start");
    await h.emit("turn_start");
    await h.emit("before_provider_request", { payload: {
      instructions: "SYSTEM_PRIVATE_NOT_EXPORTED",
      tools: [{ type: "function", name: "test", description: "TOOL_PRIVATE_NOT_EXPORTED", parameters: { type: "object" } }],
      input: [{ role: "user", content: [{ type: "input_text", text: "中文正常文字 API_KEY=SecretNeverExport123" }] }],
    } });
    const state = await readJson(join(cwd, ".pi/token-audit/control.json"));
    const summary = await readJson(join(state.last_output, "summary.json"));
    assert.ok(summary.local_field_tokens > 0, JSON.stringify(h.notices));
    assert.ok(summary.redacted_tokens > 0);
    assert.ok(summary.count_only_tokens > 0);
    assert.equal(summary.encoding_match, "unverified");
    const csv = await readFile(join(state.last_output, "tokens.csv"), "utf8");
    for (const secret of ["SYSTEM_PRIVATE_NOT_EXPORTED", "TOOL_PRIVATE_NOT_EXPORTED", "SecretNeverExport123"]) assert.ok(!csv.includes(secret));
    await h.emit("message_end", { message: {
      role: "assistant", model: "test-model", responseId: "local-only",
      stopReason: "stop", usage: { input: summary.local_field_tokens + 9, cacheRead: 100, cacheWrite: 0, output: 1 },
    } });
    const usage = await readJson(join(state.last_output, "usage.json"));
    assert.equal(usage.difference, 109);
    assert.equal(usage.association, "single_request_turn");
  } finally { await rm(cwd, { recursive: true, force: true }); }
});

test("SDK真实扩展加载器可加载安装入口", async () => {
  const { loadExtensions } = await import("../../node_modules/@earendil-works/pi-coding-agent/dist/core/extensions/loader.js");
  const { fileURLToPath } = await import("node:url");
  const path = fileURLToPath(new URL("../../.pi/extensions/token-audit.ts", import.meta.url));
  const result = await loadExtensions([path], process.cwd());
  assert.deepEqual(result.errors, []);
  assert.equal(result.extensions.length, 1);
  assert.ok(result.extensions[0].commands.has("token-audit"));
});

test("worker不可用必须失败，不回显请求或秘密", async () => {
  await assert.rejects(runWorker("missing-worker-does-not-exist.py", tmpdir(), { secret: "sk-sensitive" }), /token_audit_worker_failed|token_audit_worker_unavailable/);
});
