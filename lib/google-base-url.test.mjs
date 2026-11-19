import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { createJiti } from "jiti";

const root = fileURLToPath(new URL("../", import.meta.url));
const jiti = createJiti(import.meta.url, { alias: { "@": root, "next/server": join(root, "desktop/shims/next-server.ts") } });
const { createDesktopModelRuntime } = await jiti.import("./desktop-model-runtime.ts");

async function fixture(t, suffix = "", modelApi = "google-generative-ai") {
  const calls = [];
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    calls.push({ url: req.url, body: body ? JSON.parse(body) : undefined, headers: req.headers });
    if (/\/models\?pageSize=1000$/.test(req.url)) {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ models: [{ name: "models/gemini-fixture" }] }));
      return;
    }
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
  assert.equal(calls[0].url, "/v1/chat/completions");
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

test("connection test and model discovery accept both bare and explicit Gemini API URLs", async t => {
  const { config, calls, baseUrl, path } = await fixture(t);
  const oldAgentDir = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = dirname(path);
  t.after(() => {
    if (oldAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
    else process.env.PI_CODING_AGENT_DIR = oldAgentDir;
  });
  const { POST: testConnection } = await jiti.import("../app/api/models-config/test/route.ts");
  const { POST: discover } = await jiti.import("../app/api/models-config/discover/route.ts");
  const { POST: testClassifier } = await jiti.import("../app/api/automode/test/route.ts");
  const post = (route, body) => new Request(`http://localhost/api/${route}`, {
    method: "POST",
    headers: { host: "localhost", "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  for (const [suffix, version] of [["", "v1beta"], ["/v1/", "v1"], ["/v1beta/", "v1beta"]]) {
    const provider = { ...config.providers.gateway, baseUrl: baseUrl + suffix };
    const input = { providerName: "gateway", provider, model: provider.models[0] };
    const list = await (await discover(post("models-config/discover", input))).json();
    assert.deepEqual(list.models, [{ id: "gemini-fixture" }], list.error);
    assert.equal(calls.at(-1).url, `/${version}/models?pageSize=1000`);
    const probe = await (await testConnection(post("models-config/test", input))).json();
    assert.equal(probe.ok, true, probe.error);
    assert.equal(probe.responseText, "OK");
    assert.equal(calls.at(-1).url, `/${version}/models/gemini-fixture:streamGenerateContent?alt=sse`);
    writeFileSync(path, JSON.stringify({ providers: { gateway: provider } }));
    const classifier = await (await testClassifier(post("automode/test", { model: "gateway/gemini-fixture" }))).json();
    assert.equal(classifier.ok, true, classifier.error);
    assert.equal(calls.at(-1).url, `/${version}/models/gemini-fixture:streamGenerateContent?alt=sse`);
  }
});
