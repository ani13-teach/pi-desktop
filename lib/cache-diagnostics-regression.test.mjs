import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url);
const { CacheDiagnostics, describePayload, getCacheDiagnostics } = await jiti.import("./cache-diagnostics.ts");
const { createDesktopModelRuntime } = await jiti.import("./desktop-model-runtime.ts");
const model = { provider: "fixture", id: "fixture-model", api: "openai-responses", baseUrl: "https://cache.invalid/v1" };
async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), "cache-regression-"));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));
  return { dir, recorder: new CacheDiagnostics(dir) };
}
async function rows(recorder) { return JSON.parse(await recorder.snapshot()).events; }
async function send(recorder, body, { wire = body, sessionId = "session-A", usage = { input_tokens: 20, input_tokens_details: { cached_tokens: 80 } }, response = {}, options = {} } = {}) {
  const request = recorder.begin(model, { sessionId, fetch: async () => new Response("", { status: 200 }), ...options });
  await request.options.onPayload(body, model);
  await request.options.fetch("https://cache.invalid/v1/responses", { method: "POST", body: JSON.stringify(wire) });
  if (usage) await request.options.onProviderStreamEvent({ type: "response.completed", response: { usage } }, model);
  request.finish({ stopReason: "stop", usage: { input: 20, output: 1, cacheRead: 80, cacheWrite: 0, totalTokens: 101 }, ...response });
}

test("JSON snapshots omit undefined keys and exclude tool schema fields from cache identities", () => {
  const body = { prompt_cache_key: undefined, prompt_cache_retention: undefined, tools: [{ name: "inspect", parameters: { properties: { session_id: { type: "string" }, cache_key: { type: "string" } } } }] };
  const snapshot = describePayload(body);
  assert.deepEqual(snapshot.keys, []);
  assert.equal(snapshot.sha256, describePayload(JSON.parse(JSON.stringify(body))).sha256);
  assert.equal(Object.hasOwn(body, "prompt_cache_key"), true);
  const real = describePayload({ prompt_cache_key: "session-A", session_id: "A", config: { cachedContent: "cachedContents/123" } });
  assert.deepEqual(real.keys.map(k => k.path), ["config.cachedContent", "prompt_cache_key", "session_id"]);
  assert.deepEqual(real.keys, describePayload({ config: { cachedContent: "cachedContents/123" }, session_id: "A", prompt_cache_key: "session-A" }).keys);
});

test("hook and wire baselines stay separate and omitted SDK fields never trigger key changes", async t => {
  const { recorder } = await fixture(t);
  const body = { input: [{ role: "user", content: "private request" }], prompt_cache_key: undefined, prompt_cache_retention: undefined };
  await send(recorder, body);
  await send(recorder, body);
  const events = await rows(recorder);
  const payloads = events.filter(e => e.type === "request.payload");
  assert.equal(payloads.length, 4);
  for (const row of payloads.slice(2)) {
    assert.equal(row.previousRequestId, payloads[0].requestId);
    assert.equal(row.comparison.identical, true);
    assert.equal(row.comparison.cacheKeysChanged, false);
  }
  for (const row of events.filter(e => e.type === "request.end")) {
    assert.equal(row.comparisonSource, "http-wire");
    assert.equal(row.observations.includes("cache-key-changed"), false);
  }
});

test("wire comparison wins over hook changes and true wire key changes remain visible", async t => {
  const { recorder } = await fixture(t);
  const wire = { prompt_cache_key: "wire-A", input: [] };
  await send(recorder, { ...wire, prompt_cache_key: "hook-A" }, { wire });
  await send(recorder, { ...wire, prompt_cache_key: "hook-B" }, { wire });
  await send(recorder, { ...wire, prompt_cache_key: "hook-B" }, { wire: { ...wire, prompt_cache_key: "wire-B" } });
  const events = await rows(recorder);
  const hook = events.filter(e => e.type === "request.payload" && e.source === "provider-hook");
  assert.equal(hook[1].comparison.cacheKeysChanged, true);
  const ends = events.filter(e => e.type === "request.end");
  assert.equal(ends[1].observations.includes("cache-key-changed"), false);
  assert.equal(ends[2].observations.includes("cache-key-changed"), true);
});

test("Gemini config sections distinguish stable instructions and tools from generation settings", async t => {
  const { recorder } = await fixture(t);
  const google = { ...model, api: "google-generative-ai" };
  const body = { contents: [{ role: "user", parts: [{ text: "private input" }] }], config: { systemInstruction: "private instructions", tools: [{ functionDeclarations: [{ name: "inspect", parameters: { properties: { session_id: { type: "string" } } } }] }], toolConfig: { functionCallingConfig: { mode: "AUTO" } }, temperature: 0.1, thinkingConfig: { thinkingBudget: 100 } } };
  const execute = async value => {
    const r = recorder.begin(google, { sessionId: "google-A" });
    assert.equal(r.options.fetch, undefined);
    await r.options.onPayload(value, google);
    r.finish({ stopReason: "stop" });
  };
  await execute(body);
  await execute({ ...body, config: { ...body.config, temperature: 0.2 } });
  await execute({ ...body, config: { ...body.config, systemInstruction: "changed private instructions" } });
  await execute({ ...body, config: { ...body.config, tools: [] } });
  await execute({ ...body, config: { ...body.config, toolConfig: { functionCallingConfig: { mode: "NONE" } } } });
  const events = await rows(recorder), payloads = events.filter(e => e.type === "request.payload"), ends = events.filter(e => e.type === "request.end");
  assert.deepEqual(payloads[1].comparison.changedSections, []);
  assert.equal(payloads[1].comparison.parametersChanged, true);
  assert.equal(ends[1].observations.includes("stable-prefix-section-changed"), false);
  for (const [index, section] of [[2, "config.systemInstruction"], [3, "config.tools"], [4, "config.toolConfig"]]) {
    assert.ok(payloads[index].comparison.changedSections.includes(section));
    assert.ok(ends[index].observations.includes("stable-prefix-section-changed"));
    assert.equal(ends[index].comparisonSource, "provider-hook");
  }
  const text = JSON.stringify(events);
  for (const privateText of ["private input", "private instructions", "changed private instructions"]) assert.equal(text.includes(privateText), false);
});

test("captures setup, transport and provider-result errors without exposing their original messages", async t => {
  const { recorder } = await fixture(t);
  const setup = recorder.begin(model, { sessionId: "setup" });
  setup.finish(undefined, new Error("No API key for provider: private-provider"));
  setup.finish();
  const transport = recorder.begin(model, { sessionId: "transport", fetch: async () => { throw Object.assign(new Error("private network request"), { code: "ETIMEDOUT" }); } });
  await transport.options.onPayload({ input: [] }, model);
  await assert.rejects(transport.options.fetch("https://cache.invalid/v1/responses", { body: "{}" }));
  transport.finish(undefined, new Error("private opaque SDK error"));
  const provider = recorder.begin(model, { sessionId: "provider", fetch: async () => new Response("", { status: 429 }) });
  await provider.options.onPayload({ input: [] }, model);
  await provider.options.fetch("https://cache.invalid/v1/responses", { body: "{}" });
  provider.finish({ stopReason: "error", errorMessage: "private service response" });
  const google = { ...model, api: "google-generative-ai" };
  const googleRequest = recorder.begin(google, { sessionId: "google-failed" });
  await googleRequest.options.onPayload({ contents: [], config: {} }, google);
  googleRequest.finish({ stopReason: "error", errorMessage: '{"error":{"code":403,"status":"PERMISSION_DENIED","message":"private credential"}}' });
  const events = await rows(recorder), ends = events.filter(e => e.type === "request.end");
  assert.equal(ends.length, 4);
  assert.deepEqual(ends.map(e => e.error.category), ["authentication", "timeout", "rate-limit", "authentication"]);
  assert.deepEqual(ends.map(e => e.error.phase), ["request-setup", "waiting-response", "reading-response", "waiting-response"]);
  assert.equal(ends[2].error.httpStatus, 429);
  assert.equal(ends[3].error.httpStatus, 403);
  assert.equal(JSON.stringify(events).includes("private"), false);
});

test("stream errors and cancellation are classified while successful retries have no final error", async t => {
  const { recorder } = await fixture(t);
  const stream = recorder.begin(model, { sessionId: "stream" });
  await stream.options.onProviderStreamEvent({ type: "response.failed", response: { error: { code: "rate_limit_exceeded", message: "private failure" } } }, model);
  stream.finish({ stopReason: "error", errorMessage: "opaque failure" });
  const cancelled = recorder.begin(model, { sessionId: "cancelled" });
  cancelled.finish({ stopReason: "aborted" });
  let attempts = 0;
  const retry = recorder.begin(model, { sessionId: "retry", fetch: async () => { if (++attempts === 1) throw Object.assign(new Error("private failure"), { code: "ECONNRESET" }); return new Response(""); } });
  await retry.options.onPayload({ input: [] }, model);
  await assert.rejects(retry.options.fetch("https://cache.invalid", { body: "{}" }));
  await retry.options.fetch("https://cache.invalid", { body: "{}" });
  retry.finish({ stopReason: "stop" });
  const events = await rows(recorder), ends = events.filter(e => e.type === "request.end");
  assert.equal(ends[0].error.category, "rate-limit");
  assert.equal(ends[0].error.phase, "reading-response");
  assert.equal(ends[1].error.category, "cancelled");
  assert.equal(ends[2].error, null);
  assert.equal(ends[2].attempts, 2);
});

test("signal timeouts differ from user cancellation and retry failures use their own phase", async t => {
  const { recorder } = await fixture(t);
  const controller = new AbortController();
  const timeout = recorder.begin(model, { sessionId: "timeout", signal: controller.signal });
  await timeout.options.onPayload({ input: [] }, model);
  controller.abort(new Error("Classifier request timed out after 1000 ms."));
  timeout.finish({ stopReason: "aborted", errorMessage: "Request aborted" });
  let attempt = 0;
  const retry = recorder.begin(model, { sessionId: "retry-phase", fetch: async () => { if (++attempt === 1) return new Response("", { status: 503 }); throw new Error("fetch failed"); } });
  await retry.options.onPayload({ input: [] }, model);
  await retry.options.fetch("https://cache.invalid", { body: "{}" });
  await assert.rejects(retry.options.fetch("https://cache.invalid", { body: "{}" }));
  retry.finish({ stopReason: "error", errorMessage: "Unknown failure" });
  const events = await rows(recorder), ends = events.filter(e => e.type === "request.end");
  assert.equal(ends[0].error.category, "timeout");
  assert.equal(ends[0].error.basis, "signal-timeout");
  assert.equal(ends[1].error.category, "network");
  assert.equal(ends[1].error.phase, "waiting-response");
  assert.equal(ends[1].error.httpStatus, null);
});

test("streamed export and snapshots share grouped summaries including pending requests", async t => {
  const { recorder, dir } = await fixture(t);
  await send(recorder, { input: [] }, { sessionId: "pi-automode-test" });
  await send(recorder, { input: [] }, { usage: null, response: { stopReason: "error", errorMessage: "private failure", usage: undefined } });
  recorder.begin(model, { sessionId: "pending" });
  const snapshot = JSON.parse(await recorder.snapshot());
  const path = join(dir, "export.jsonl");
  await recorder.exportTo(path);
  const exported = (await readFile(path, "utf8")).trim().split("\n").map(line => JSON.parse(line));
  const summary = exported.at(-1);
  assert.equal(exported[0].schemaVersion, 2);
  for (const key of Object.keys(snapshot.summary)) assert.deepEqual(summary[key], snapshot.summary[key], key);
  assert.equal(summary.unfinishedRequests, 1);
  assert.equal(summary.groups.find(g => g.purpose === "automode").hits, 1);
  assert.equal(summary.groups.find(g => g.purpose === "conversation").outcomes.error, 1);
  assert.equal(summary.notReportedWithoutRawUsage, 1);
  assert.equal(JSON.stringify(exported).includes("private failure"), false);
});

test("real SDK provider failures reach the journal with status and unchanged result semantics", async t => {
  const { dir } = await fixture(t);
  await writeFile(join(dir, "models.json"), JSON.stringify({ providers: { fixture: { api: "anthropic-messages", baseUrl: "https://cache.invalid", apiKey: "private-sdk-key", models: [{ id: "fixture-model" }] } } }));
  const runtime = await createDesktopModelRuntime({ agentDir: dir, refreshOnCreate: false });
  let calls = 0;
  const response = await runtime.completeSimple(runtime.getModel("fixture", "fixture-model"), { messages: [{ role: "user", content: "private SDK input", timestamp: 0 }] }, {
    sessionId: "pi-automode-sdk-failure", maxRetries: 0,
    fetch: async () => {
      calls++;
      return new Response(JSON.stringify({ type: "error", error: { type: "rate_limit_error", message: "private failure body" } }), { status: 429, headers: { "content-type": "application/json" } });
    },
  });
  assert.equal(calls, 1);
  assert.equal(response.stopReason, "error");
  assert.ok(response.errorMessage.includes("private failure body"));
  const snapshot = JSON.parse(await getCacheDiagnostics(dir).snapshot());
  const ends = snapshot.events.filter(e => e.type === "request.end");
  assert.equal(ends.length, 1);
  assert.equal(ends[0].error.category, "rate-limit");
  assert.equal(ends[0].error.httpStatus, 429);
  assert.equal(snapshot.summary.groups[0].purpose, "automode");
  assert.equal(snapshot.summary.groups[0].outcomes.error, 1);
  for (const secret of ["private-sdk-key", "private SDK input", "private failure body"]) assert.equal(JSON.stringify(snapshot).includes(secret), false);
});
