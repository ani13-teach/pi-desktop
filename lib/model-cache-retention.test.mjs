import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url);
const { createDesktopModelRuntime } = await jiti.import("./desktop-model-runtime.ts");
const { readModelsConfig, writeModelsConfig } = await jiti.import("./models-config-store.ts");

async function fixture(t, retention) {
  const dir = mkdtempSync(join(tmpdir(), "pi-cache-retention-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, "models.json");
  const config = { providers: { "缓存测试": {
    api: "anthropic-messages", baseUrl: "https://cache.example.test", apiKey: "fixture-key",
    models: [
      { id: "selected", ...(retention ? { desktopCacheRetention: retention } : {}) },
      { id: "other" },
    ],
  } } };
  writeModelsConfig(config, path);
  assert.deepEqual(readModelsConfig(path), config);
  const runtime = await createDesktopModelRuntime({ agentDir: dir, refreshOnCreate: false });
  assert.equal(runtime.getError(), undefined);
  return { runtime, config, path };
}

const context = {
  systemPrompt: "Fixture system prompt",
  tools: [{ name: "inspect", description: "Inspect fixture", parameters: { type: "object", properties: {} } }],
  messages: [{ role: "user", content: "Fixture message", timestamp: 0 }],
};

async function capture(runtime, method, options = {}, modelId = "selected") {
  const requests = [];
  const model = runtime.getModel("缓存测试", modelId);
  assert.ok(model);
  const response = await runtime[method](model, context, {
    maxRetries: 0,
    env: { PI_CACHE_RETENTION: "short" },
    ...options,
    fetch: async (url, init) => {
      assert.match(String(url), /^https:\/\/cache\.example\.test\//);
      requests.push(JSON.parse(init.body));
      const events = [
        { type: "message_start", message: { id: "msg_fixture", role: "assistant", model: model.id, content: [], usage: { input_tokens: 1, output_tokens: 0 } } },
        { type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 0 } },
        { type: "message_stop" },
      ];
      return new Response(events.map(event => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join(""), {
        headers: { "content-type": "text/event-stream" },
      });
    },
  });
  assert.equal(response.stopReason, "stop", response.errorMessage);
  assert.equal(requests.length, 1);
  return requests[0];
}

function assertRetention(body, ttl) {
  for (const [location, value] of [
    ["tools", body.tools?.at(-1)?.cache_control],
    ["system", body.system?.at(-1)?.cache_control],
    ["messages", body.messages?.at(-1)?.content?.at(-1)?.cache_control],
  ]) {
    if (ttl === "none") assert.equal(value, undefined, location);
    else {
      assert.equal(value?.type, "ephemeral", location);
      assert.equal(value.ttl ?? "5m", ttl, location);
    }
  }
  assert.equal(JSON.stringify(body).includes("desktopCacheRetention"), false);
}

for (const method of ["completeSimple", "complete"]) {
  for (const [retention, ttl, inherited] of [["short", "5m", "long"], ["long", "1h", "short"]]) {
    test(`${method}: saved ${retention} overrides environment and request defaults for every cache marker`, async t => {
      const { runtime } = await fixture(t, retention);
      const body = await capture(runtime, method, { env: { PI_CACHE_RETENTION: "long" }, cacheRetention: inherited });
      assertRetention(body, ttl);
    });
  }
}

test("a model without a selection retains the environment default and other models stay independent", async t => {
  const { runtime } = await fixture(t, "short");
  assertRetention(await capture(runtime, "completeSimple", { env: { PI_CACHE_RETENTION: "long" } }, "other"), "1h");
  assertRetention(await capture(runtime, "completeSimple", { env: { PI_CACHE_RETENTION: "long" } }), "5m");
});

test("explicit no-cache calls remain uncached for connection tests and classifiers", async t => {
  const { runtime } = await fixture(t, "long");
  assertRetention(await capture(runtime, "completeSimple", { cacheRetention: "none" }), "none");
  assertRetention(await capture(runtime, "complete", { cacheRetention: "none" }), "none");
});

test("refresh applies changed and reset selections without recreating the runtime", async t => {
  const { runtime, config, path } = await fixture(t, "short");
  const options = { env: { PI_CACHE_RETENTION: "long" } };
  assertRetention(await capture(runtime, "completeSimple", options), "5m");
  config.providers["缓存测试"].models[0].desktopCacheRetention = "long";
  writeModelsConfig(config, path);
  await runtime.refresh({ allowNetwork: false });
  assertRetention(await capture(runtime, "completeSimple", options), "1h");
  delete config.providers["缓存测试"].models[0].desktopCacheRetention;
  writeModelsConfig(config, path);
  await runtime.refresh({ allowNetwork: false });
  assertRetention(await capture(runtime, "completeSimple", { env: { PI_CACHE_RETENTION: "short" } }), "5m");
  assertRetention(await capture(runtime, "completeSimple", options), "1h");
});

test("switching to another API does not apply the saved Anthropic duration", async t => {
  const { runtime } = await fixture(t, "short");
  let received;
  runtime.registerProvider("缓存测试", {
    api: "fixture-cache-api", baseUrl: "https://cache.example.test", apiKey: "fixture-key",
    models: [{ id: "selected", name: "fixture", reasoning: false, input: ["text"], cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }, contextWindow: 128000, maxTokens: 1024 }],
    streamSimple(model, _context, options) {
      received = options.cacheRetention;
      throw new Error("fixture-stop");
    },
  });
  const response = await runtime.completeSimple(runtime.getModel("缓存测试", "selected"), context, { cacheRetention: "long" });
  assert.equal(response.stopReason, "error");
  assert.equal(received, "long");
});
