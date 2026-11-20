import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";
const { GenerationMetricsTracker, averageTokenRate, estimateTokens } = await createJiti(import.meta.url).import("./generation-metrics.ts");

const emit = (tracker, time, delta, type = "text_delta", contentIndex = 0) =>
  tracker.observe({ type, contentIndex, delta }, time);
const message = (usage, stopReason = "stop") => ({
  role: "assistant", content: [{ type: "text", text: "测试英文abcd" }], usage, stopReason,
});

test("counts Chinese, Latin, thinking and raw tool arguments", () => {
  const tracker = new GenerationMetricsTracker();
  emit(tracker, 1000, "测试");
  emit(tracker, 2000, "abcd", "thinking_delta", 1);
  emit(tracker, 3000, '{"x":12}', "toolcall_delta", 2);
  assert.equal(tracker.snapshot().estimatedTokens, 5);
});

test("handles CJK characters and emoji split across UTF-16 deltas", () => {
  for (const value of ["𠀀", "😀"]) {
    const tracker = new GenerationMetricsTracker();
    emit(tracker, 0, value[0]);
    emit(tracker, 1000, value[1]);
    assert.equal(tracker.snapshot().estimatedTokens, estimateTokens(value));
  }
});

test("does not start the clock for role, empty or block-start events", () => {
  const tracker = new GenerationMetricsTracker();
  tracker.observe({ type: "text_start", contentIndex: 0 }, 0);
  emit(tracker, 1000, "");
  assert.equal(tracker.snapshot(), undefined);
  emit(tracker, 10000, "测");
  emit(tracker, 12000, "试");
  assert.equal(tracker.finish(message({ output: 100 })).durationMs, 2000);
  assert.equal(averageTokenRate(tracker.finish(message({ output: 100 }))), 50);
});

test("official output count replaces the estimate only at completion", () => {
  const tracker = new GenerationMetricsTracker();
  emit(tracker, 0, "测");
  emit(tracker, 2000, "试");
  const summary = tracker.finish(message({ output: 120 }));
  assert.deepEqual(summary, { durationMs: 2000, outputTokens: 120, estimated: false });
  assert.equal(tracker.snapshot().estimatedTokens, 2);
});

test("completion metadata delay is excluded but an in-stream stall remains part of generation time", () => {
  const tracker = new GenerationMetricsTracker();
  emit(tracker, 1000, "测");
  emit(tracker, 11000, "试");
  assert.equal(tracker.snapshot(30000).observedAtMs, 30000);
  assert.equal(tracker.finish(message({ output: 100 })).durationMs, 10000);
});

test("missing, zero or invalid usage falls back to the final full content", () => {
  for (const usage of [undefined, { output: 0 }, { output: NaN }, { output: -1 }]) {
    const tracker = new GenerationMetricsTracker();
    emit(tracker, 0, "测");
    emit(tracker, 1000, "试");
    const summary = tracker.finish(message(usage));
    assert.equal(summary.estimated, true);
    assert.equal(summary.outputTokens, estimateTokens("测试英文abcd"));
  }
});

test("fallback counts SDK-native tool arguments as well as normalized tool input", () => {
  const tracker = new GenerationMetricsTracker();
  emit(tracker, 0, '{"command":', "toolcall_delta");
  emit(tracker, 1000, '"echo hello"}', "toolcall_delta");
  const toolMessage = { role: "assistant", content: [{ type: "toolCall", id: "id", name: "bash", arguments: { command: "echo hello" } }], stopReason: "toolUse" };
  const summary = tracker.finish(toolMessage);
  assert.equal(summary.outputTokens, estimateTokens(JSON.stringify({ command: "echo hello" })));
  assert.equal(summary.estimated, true);
});

test("single batches, errors, cancellation and short histories do not produce misleading averages", () => {
  const tracker = new GenerationMetricsTracker();
  assert.equal(tracker.finish(message()), undefined);
  emit(tracker, 0, "测");
  assert.equal(tracker.finish(message()), undefined);
  emit(tracker, 500, "试");
  assert.equal(averageTokenRate(tracker.finish(message({ output: 200 }))), null);
  for (const reason of ["aborted", "error"]) assert.equal(tracker.finish(message(undefined, reason)), undefined);
  for (const summary of [undefined, { durationMs: Infinity, outputTokens: 20 }, { durationMs: 1000, outputTokens: NaN }]) {
    assert.equal(averageTokenRate(summary), null);
  }
});

test("average speed requires at least 1.2 seconds for official and estimated counts", () => {
  for (const estimated of [false, true]) {
    for (const durationMs of [0, 500, 799, 800, 1000, 1199]) {
      assert.equal(averageTokenRate({ durationMs, outputTokens: 100, estimated }), null);
    }
    for (const durationMs of [1200, 1201, 1999, 2000, 5000]) {
      assert.equal(averageTokenRate({ durationMs, outputTokens: 100, estimated }), 100 * 1000 / durationMs);
    }
  }
});

test("each model response uses a fresh clock, excluding tool execution and the next request wait", () => {
  const first = new GenerationMetricsTracker();
  emit(first, 1000, "测");
  emit(first, 2000, "试");
  const next = new GenerationMetricsTracker();
  emit(next, 60000, "测");
  emit(next, 61000, "试");
  assert.equal(first.finish(message({ output: 40 })).durationMs, 1000);
  assert.equal(next.finish(message({ output: 40 })).durationMs, 1000);
});

test("finished blocks and usage corrections are not new generated chunks", () => {
  const tracker = new GenerationMetricsTracker();
  emit(tracker, 0, "测");
  emit(tracker, 1000, "试");
  tracker.observe({ type: "text_end", contentIndex: 0, delta: "duplicated" }, 9000);
  assert.equal(tracker.snapshot().lastTokenAtMs, 1000);
  assert.equal(tracker.snapshot().estimatedTokens, 2);
});
