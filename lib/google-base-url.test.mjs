import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url);
const { createDesktopModelRuntime } = await jiti.import("./desktop-model-runtime.ts");

async function fixture(t, suffix = "", modelApi = "google-generative-ai") {
  const calls = [];
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    calls.push({ url: req.url, body: JSON.parse(body), headers: req.headers });
    if (req.url.startsWith("/models/")) {
      res.writeHead(200, { "content-type": "text/html" });
      res.end("<!doctype html><html><body>Gateway</body></html>");
      return;
    }
    res.writeHead(200, { "content-type": "text/event-stream" });
    if (modelApi === "openai-completions") {
      res.end('data: {"choices":[{"index":0,"delta":{"content":"OK"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n');
    } else {
      res.end(`data: ${JSON.stringify({ candidates: [{ content: { role: "model", parts: [{ text: "OK" }] }, finishReason: "STOP" }] })}\n\n`);
    }
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const dir = mkdtempSync(join(tmpdir(), "pi-google-base-url-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const baseUrl = `http://127.0.0.1:${server.address().port}${suffix}`;
  const config = { providers: { gateway: {
    api: "google-generative-ai", baseUrl, apiKey: "fixture-key",
    models: [{ id: "gemini-fixture", api: modelApi }],
  } } };
  const path = join(dir, "models.json");
  const original = JSON.stringify(config);
  writeFileSync(path, original);
  const runtime = await createDesktopModelRuntime({ agentDir: dir });
  assert.equal(runtime.getError(), undefined);
  return { runtime, calls, config, path, original, baseUrl };
}

const context = { messages: [{ role: "user", content: "hi", timestamp: 0 }] };
async function request(runtime, method) {
  const model = runtime.getModel("gateway", "gemini-fixture");
  const options = { maxTokens: 32, maxRetries: 0 };
  const pending = runtime[method](model, context, options);
  const result = method.startsWith("stream") ? await pending.result() : await pending;
  assert.equal(result.stopReason, "stop", result.errorMessage);
  assert.equal(result.content[0]?.text, "OK");
}

for (const method of ["stream", "streamSimple", "complete", "completeSimple"]) {
  for (const suffix of ["", "/"]) {
    test(`${method}: Google site root ${JSON.stringify(suffix)} uses v1beta without changing saved configuration`, async t => {
      const { runtime, calls, path, original, baseUrl } = await fixture(t, suffix);
      await request(runtime, method);
      assert.equal(calls.length, 1);
      assert.equal(calls[0].url, "/v1beta/models/gemini-fixture:streamGenerateContent?alt=sse");
      assert.equal(calls[0].headers["x-goog-api-key"], "fixture-key");
      assert.equal(runtime.getModel("gateway", "gemini-fixture").baseUrl, baseUrl);
      assert.equal(readFileSync(path, "utf8"), original);
    });
  }
}

for (const suffix of ["/v1beta", "/v1", "/v1alpha", "/proxy/google", "/proxy/v1beta/"]) {
  test(`Google explicit base path ${suffix} is preserved`, async t => {
    const { runtime, calls } = await fixture(t, suffix);
    await request(runtime, "completeSimple");
    assert.equal(calls[0].url, `${suffix.replace(/\/$/, "")}/models/gemini-fixture:streamGenerateContent?alt=sse`);
  });
}

test("a model overriding the Google provider API keeps its own endpoint behavior", async t => {
  const { runtime, calls } = await fixture(t, "", "openai-completions");
  await request(runtime, "completeSimple");
  assert.equal(calls[0].url, "/chat/completions");
});

test("refresh picks up an explicit Google base path without rewriting the configuration", async t => {
  const { runtime, config, calls, path } = await fixture(t);
  await request(runtime, "completeSimple");
  config.providers.gateway.baseUrl += "/custom/v1";
  const updated = JSON.stringify(config);
  writeFileSync(path, updated);
  await runtime.refresh({ allowNetwork: false });
  await request(runtime, "completeSimple");
  assert.equal(calls[1].url, "/custom/v1/models/gemini-fixture:streamGenerateContent?alt=sse");
  assert.equal(readFileSync(path, "utf8"), updated);
});
