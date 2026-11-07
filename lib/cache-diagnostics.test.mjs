import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url);
const { CacheDiagnostics, CACHE_LOG_MAX_BYTES } = await jiti.import("./cache-diagnostics.ts");
const { createDesktopModelRuntime } = await jiti.import("./desktop-model-runtime.ts");
const { getCacheDiagnostics } = await jiti.import("./cache-diagnostics.ts");
const model = { provider: "fixture", id: "model", api: "anthropic-messages", baseUrl: "https://cache.invalid/v1?secret=hidden", headers: { "x-private": "private-header", authorization: "Bearer top-secret" }, compat: { sessionAffinityFormat: "openrouter" } };
const payload = (text = "private message", ttl = "5m") => ({ model: "model", system: [{ type: "text", text: "private system", cache_control: { type: "ephemeral", ttl } }], tools: [{ name: "inspect", description: "private tool", input_schema: { type: "object" }, cache_control: { type: "ephemeral", ttl } }], messages: [{ role: "user", content: [{ type: "text", text, cache_control: { type: "ephemeral", ttl } }] }], prompt_cache_key: "session-A" });
async function fixture(t, ...limits) {
  const dir = await mkdtemp(join(tmpdir(), "cache-diagnostics-test-"));
  t.after(() => rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));
  return { dir, recorder: new CacheDiagnostics(dir, ...limits) };
}
async function run(recorder, body = payload(), usage = { input_tokens: 20, cache_read_input_tokens: 80, cache_creation_input_tokens: 5 }, extra = {}) {
  const request = recorder.begin(model, { sessionId: "session-A", cacheRetention: "long", apiKey: "top-secret", fetch: async () => new Response("unused", { headers: { "x-route-id": "route-1", "set-cookie": "secret-cookie" } }), ...extra });
  const transformed = await request.options.onPayload(body, model);
  await request.options.fetch("https://cache.invalid/v1/messages?key=private-query", { method: "POST", headers: { authorization: "Bearer top-secret", "x-session-id": "session-A", "x-custom-route": "custom-route-value" }, body: JSON.stringify(transformed ?? body) });
  if (usage) await request.options.onProviderStreamEvent({ type: "message_start", message: { usage, content: "private result" } }, model);
  request.finish({ stopReason: "stop", usage: { input: 20, output: 1, cacheRead: 80, cacheWrite: 5, totalTokens: 106 } });
}

test("100 MB ceiling is fixed and retention removes the oldest complete records automatically", async t => {
  assert.equal(CACHE_LOG_MAX_BYTES, 100 * 1024 * 1024);
  const { recorder } = await fixture(t, 1024, 11, 2400);
  for (let i = 0; i < 35; i++) { recorder.record("fixture", { index: i, value: "x".repeat(90) }); await recorder.snapshot(); }
  const files = await readdir(recorder.directory);
  const sizes = await Promise.all(files.map(name => stat(join(recorder.directory, name)).then(s => s.size)));
  assert.ok(sizes.reduce((n, size) => n + size, 0) <= 2400);
  const snapshot = JSON.parse(await recorder.snapshot());
  const rows = snapshot.events.filter(e => e.type === "fixture");
  assert.equal(rows.at(-1).index, 34);
  assert.ok(rows[0].index > 0);
  assert.deepEqual(rows.map(r => r.index), Array.from({ length: rows.length }, (_, i) => rows[0].index + i));
  assert.equal(snapshot.recorder.malformedLines, 0);
});

test("production journal retains the newest complete records within the real 100 MB ceiling", async t => {
  const { dir, recorder } = await fixture(t);
  const padding = "x".repeat(1024 * 1024);
  for (let index = 0; index < 112; index++) {
    recorder.record("sized-fixture", { index, padding });
    await recorder.flush();
  }
  const files = await readdir(recorder.directory);
  const bytes = (await Promise.all(files.map(name => stat(join(recorder.directory, name)).then(s => s.size)))).reduce((sum, size) => sum + size, 0);
  assert.ok(bytes <= CACHE_LOG_MAX_BYTES);
  assert.ok(bytes > CACHE_LOG_MAX_BYTES - 2 * 1024 * 1024);
  const output = join(dir, "full-export.jsonl");
  const result = await recorder.exportTo(output);
  assert.ok(result.bytes >= bytes);
  const { createReadStream } = await import("node:fs");
  const { createInterface } = await import("node:readline");
  let first = null, last = null;
  for await (const line of createInterface({ input: createReadStream(output), crlfDelay: Infinity })) {
    const row = JSON.parse(line);
    if (row.type !== "sized-fixture") continue;
    if (first === null) first = row.index;
    if (last !== null) assert.equal(row.index, last + 1);
    last = row.index;
  }
  assert.ok(first > 0);
  assert.equal(last, 111);
});

test("records actual routing, cache keys, all markers, raw usage and correct cross-request prefix changes without secrets or content", async t => {
  const { recorder } = await fixture(t);
  await run(recorder);
  await run(recorder, payload("changed private message", "1h"));
  const snapshotText = await recorder.snapshot(), snapshot = JSON.parse(snapshotText);
  const wires = snapshot.events.filter(e => e.type === "request.wire");
  assert.equal(wires[0].headers["x-session-id"].value, "session-A");
  assert.equal(wires[0].routeAnnotations.affinityHeaders[0].matchesSessionId, true);
  assert.ok(wires[0].headers["x-custom-route"].sha256);
  const rows = snapshot.events.filter(e => e.type === "request.payload" && e.source === "http-wire");
  assert.equal(rows[0].markers.length, 3);
  assert.equal(rows[0].keys[0].value, "session-A");
  assert.equal(rows[1].previousRequestId, rows[0].requestId);
  assert.equal(rows[1].comparison.breakpointsChanged, true);
  assert.ok(rows[1].comparison.changedSections.includes("messages"));
  assert.equal(rows[1].comparison.firstChangedItems.messages.index, 0);
  assert.equal(rows[1].markers[0].effectiveTtl, "1h");
  assert.equal(snapshot.summary.hits, 2);
  const end = snapshot.events.find(e => e.type === "request.end");
  assert.deepEqual(end.cacheRead, { state: "hit", tokens: 80 });
  for (const secret of ["top-secret", "private message", "changed private message", "private system", "private tool", "private-header", "custom-route-value", "secret-cookie", "private-query", "private result"]) assert.equal(snapshotText.includes(secret), false, secret);
});

test("missing usage is not classified as zero; zero, errors and aborts remain distinct", async t => {
  const { recorder } = await fixture(t);
  await run(recorder, payload(), null);
  await run(recorder, payload(), { cache_read_input_tokens: 0 });
  const controller = new AbortController(); controller.abort();
  const r = recorder.begin(model, { signal: controller.signal, fetch: async () => { throw new Error("secret transport error"); } });
  await assert.rejects(r.options.fetch("https://cache.invalid", {})); r.finish({ stopReason: "aborted" });
  const snapshot = JSON.parse(await recorder.snapshot());
  const ends = snapshot.events.filter(e => e.type === "request.end");
  assert.equal(ends[0].cacheRead.state, "not-reported");
  assert.equal(ends[1].cacheRead.state, "zero");
  assert.equal(ends[2].stopReason, "aborted");
  assert.equal(snapshot.events.find(e => e.type === "request.transport-error").aborted, true);
});

test("existing transforms and hooks run exactly once; Google adapters keep their original transport", async t => {
  const { recorder } = await fixture(t);
  let payloadCalls = 0, responseCalls = 0, streamCalls = 0;
  const r = recorder.begin({ ...model, api: "google-generative-ai" }, {
    onPayload(p) { payloadCalls++; return { ...p, prompt_cache_key: "transformed-key" }; },
    onResponse() { responseCalls++; }, onProviderStreamEvent() { streamCalls++; },
  });
  assert.equal(r.options.fetch, undefined);
  assert.equal((await r.options.onPayload(payload(), model)).prompt_cache_key, "transformed-key");
  await r.options.onResponse({ status: 200, headers: {} }, model);
  await r.options.onProviderStreamEvent({ usageMetadata: { cachedContentTokenCount: 30, promptTokenCount: 50 } }, model);
  r.finish({ stopReason: "stop" });
  const snapshot = JSON.parse(await recorder.snapshot());
  assert.deepEqual([payloadCalls, responseCalls, streamCalls], [1, 1, 1]);
  assert.equal(snapshot.events.find(e => e.type === "request.end").cacheRead.tokens, 30);
});

test("streamed JSONL export survives restart, includes pending requests and reports corrupted records", async t => {
  const { dir, recorder } = await fixture(t);
  await run(recorder);
  await recorder.snapshot();
  await writeFile(join(recorder.directory, "cache.1.jsonl"), "broken\n");
  const restarted = new CacheDiagnostics(dir);
  restarted.begin(model, { sessionId: "pending" });
  const path = join(dir, "export.jsonl");
  const result = await restarted.exportTo(path);
  const rows = (await readFile(path, "utf8")).trim().split("\n").map(line => JSON.parse(line));
  assert.ok(result.events > 0);
  assert.equal(rows[0].type, "export.metadata");
  assert.equal(rows[0].activeRequestIds.length, 1);
  assert.equal(rows.at(-1).type, "export.summary");
  assert.equal(rows.at(-1).malformedLines, 1);
  assert.equal(rows.at(-1).hits, 1);
  assert.equal(rows[0].maxBytes, CACHE_LOG_MAX_BYTES);
});

test("real SDK runtime captures Anthropic HTTP attempts and cache usage without consuming or changing the stream", async t => {
  const { dir } = await fixture(t);
  await writeFile(join(dir, "models.json"), JSON.stringify({ providers: { fixture: { api: "anthropic-messages", baseUrl: "https://cache.invalid", apiKey: "sdk-secret", models: [{ id: "model" }] } } }));
  const runtime = await createDesktopModelRuntime({ agentDir: dir, refreshOnCreate: false });
  let calls = 0;
  const result = await runtime.completeSimple(runtime.getModel("fixture", "model"), { messages: [{ role: "user", content: "private-sdk-input", timestamp: 0 }] }, { sessionId: "sdk-session", maxRetries: 1, maxRetryDelayMs: 100,
    fetch: async () => {
      calls++;
      const events = [
        { type: "message_start", message: { id: "msg_fixture", role: "assistant", model: "model", content: [], usage: { input_tokens: 12, output_tokens: 0, cache_read_input_tokens: 90, cache_creation_input_tokens: 4 } } },
        { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
        { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "OK" } },
        { type: "content_block_stop", index: 0 },
        { type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 1 } },
        { type: "message_stop" },
      ];
      return new Response(events.map(e => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(""), { headers: { "content-type": "text/event-stream", "x-upstream-id": "node-3" } });
    } });
  assert.equal(result.stopReason, "stop", result.errorMessage);
  assert.equal(result.content[0].text, "OK");
  assert.equal(calls, 1);
  const text = await getCacheDiagnostics(dir).snapshot(), rows = JSON.parse(text).events;
  assert.equal(rows.filter(e => e.type === "request.start").length, 1);
  assert.equal(rows.find(e => e.type === "request.wire").attempt, 1);
  assert.equal(rows.find(e => e.type === "response.headers").headers["x-upstream-id"].value, "node-3");
  assert.equal(rows.find(e => e.type === "request.end").cacheRead.tokens, 90);
  assert.equal(rows.find(e => e.type === "request.end").cacheWrite.tokens, 4);
  assert.equal(text.includes("sdk-secret"), false);
  assert.equal(text.includes("private-sdk-input"), false);
});

test("recording failures do not break model requests and are visible in exports", async t => {
  const { dir, recorder } = await fixture(t);
  await recorder.snapshot();
  await rm(join(dir, "logs"), { recursive: true, force: true });
  await writeFile(join(dir, "logs"), "not a directory");
  await run(recorder);
  // Windows may report ENOENT where Unix reports ENOTDIR.
  await recorder.snapshot().catch(() => {});
  await rm(join(dir, "logs"));
  const snapshot = JSON.parse(await recorder.snapshot());
  assert.ok(snapshot.recorder.writeErrors > 0);
});
