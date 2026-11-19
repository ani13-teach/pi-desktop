import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";
const jiti = createJiti(import.meta.url);
const { CacheSummary } = await jiti.import("./cache-diagnostics-summary.ts");
const meta = { purpose: "automode", provider: "fixture", model: "model", api: "openai-responses" };
const start = (id, fields = {}) => ({ type: "request.start", requestId: id, ...meta, ...fields });
const end = (id, state, fields = {}) => ({ type: "request.end", requestId: id, stopReason: "stop", cacheRead: { state }, rawUsageCount: 1, ...fields });

test("separates request purpose, outcomes, absent cache fields and token ratios", () => {
  const summary = new CacheSummary();
  const events = [
    start("hit"), end("hit", "hit", { normalizedUsage: { input: 20, cacheRead: 80, cacheWrite: 0 } }),
    start("zero"), end("zero", "zero", { normalizedUsage: { input: 100, cacheRead: 0, cacheWrite: 0 } }),
    start("not-reported"), end("not-reported", "not-reported"),
    start("failure"), end("failure", "not-reported", { stopReason: "error", rawUsageCount: 0 }),
    start("aborted"), end("aborted", "not-reported", { stopReason: "aborted", rawUsageCount: 0 }),
    start("conversation", { purpose: "conversation" }), end("conversation", "hit", { stopReason: "toolUse", normalizedUsage: { input: 10, cacheRead: 90, cacheWrite: 0 } }),
    start("pending", { purpose: "conversation" }),
  ];
  for (const event of events) summary.add(event);
  const result = summary.finish();
  assert.equal(result.requests, 7);
  assert.equal(result.completedRequests, 6);
  assert.equal(result.unfinishedRequests, 1);
  assert.deepEqual(result.outcomes, { success: 4, error: 1, cancelled: 1, unfinished: 1 });
  assert.equal(result.notReportedWithRawUsage, 1);
  assert.equal(result.notReportedWithoutRawUsage, 2);
  assert.deepEqual(result.cacheByOutcome.success, { hit: 2, zero: 1, "not-reported": 1 });
  assert.deepEqual(result.cacheByOutcome.error, { "not-reported": 1 });
  assert.equal(result.completedRequestHitRatio, 2 / 6);
  assert.equal(result.reportedCacheHitRatio, 2 / 3);
  assert.equal(result.usage.inputTokens, 300);
  assert.equal(result.usage.cacheReadTokens, 170);
  assert.equal(result.usage.cacheReadInputRatio, 170 / 300);
  const auto = result.groups.find(g => g.purpose === "automode");
  assert.equal(auto.requests, 5);
  assert.equal(auto.usage.cacheReadInputRatio, 0.4);
  const chat = result.groups.find(g => g.purpose === "conversation");
  assert.equal(chat.unfinishedRequests, 1);
  assert.deepEqual(result, summary.finish());
});

test("recognizes legacy starts and retains rotated end identities with missing usage", () => {
  const summary = new CacheSummary();
  summary.add({ type: "request.start", requestId: "old", sessionId: "pi-automode-old", provider: "old-provider", model: "old-model", api: "google-generative-ai" });
  summary.add(end("old", "not-reported", { rawUsageCount: 0, stopReason: "exception" }));
  summary.add({ ...end("rotated", "zero"), ...meta });
  summary.add(end("orphan", "invalid", { normalizedUsage: { input: -1, cacheRead: -5 } }));
  const result = summary.finish();
  assert.equal(result.invalid, 1);
  assert.equal(result.notReported, 1);
  assert.equal(result.groups.find(g => g.provider === "old-provider").purpose, "automode");
  assert.equal(result.groups.find(g => g.provider === "fixture").reportedZero, 1);
  assert.equal(result.groups.find(g => g.provider === null).purpose, "unknown");
  assert.equal(result.usage.requestsWithUsage, 0);
  assert.equal(result.usage.cacheReadInputRatio, null);
});

test("cache-write tokens count toward total input and empty ratios remain unknown", () => {
  const summary = new CacheSummary();
  assert.equal(summary.finish().completedRequestHitRatio, null);
  summary.add({ ...end("write", "hit"), ...meta, normalizedUsage: { input: 10, cacheRead: 80, cacheWrite: 10 } });
  assert.equal(summary.finish().usage.inputTokens, 100);
  assert.equal(summary.finish().usage.cacheReadInputRatio, 0.8);
});
