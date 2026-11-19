import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url);
const { createDesktopModelRuntime } = await jiti.import("./desktop-model-runtime.ts");
const { withProviderRequestBaseUrl } = await jiti.import("./provider-base-url.ts");
const context = { messages: [{ role: "user", content: "hi", timestamp: 0 }] };
const origin = "https://gateway.example.test";

const eventStream = events => events.map(event => `event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`).join("");
const fixtures = [
  ["openai-completions", "/v1/chat/completions", 'data: {"choices":[{"index":0,"delta":{"content":"OK"},"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n'],
  ["openai-responses", "/v1/responses", eventStream([
    { type: "response.output_item.done", output_index: 0, item: { type: "message", id: "msg_fixture", role: "assistant", content: [{ type: "output_text", text: "OK" }] } },
    { type: "response.completed", response: { id: "resp_fixture", status: "completed", output: [] } },
  ])],
  ["anthropic-messages", "/v1/messages", eventStream([
    { type: "message_start", message: { id: "msg_fixture", role: "assistant", model: "fixture", content: [], usage: { input_tokens: 1, output_tokens: 0 } } },
    { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } },
    { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "OK" } },
    { type: "content_block_stop", index: 0 },
    { type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 1 } },
    { type: "message_stop" },
  ])],
];

for (const [api, pathname, stream] of fixtures) {
  test(`${api}: a bare base URL and an explicit /v1 resolve to the same request path`, async t => {
    const agentDir = mkdtempSync(join(tmpdir(), "pi-provider-base-url-"));
    t.after(() => rmSync(agentDir, { recursive: true, force: true }));
    const otherPaths = api === "anthropic-messages"
      ? [["/proxy/", `/proxy${pathname}`]]
      : [["/proxy/", `/proxy${pathname.slice(3)}`]];
    const cases = [["", pathname], ["/", pathname], ["/v1", pathname], ["/v1/", pathname], ["/proxy/v1/", `/proxy${pathname}`], ...otherPaths];
    const modelDefinitions = cases.map(([suffix], idx) => ({ id: `fixture-${idx}`, ...(idx === 0 ? {} : { baseUrl: origin + suffix }) }));
    const config = { providers: { gateway: { api, baseUrl: origin, apiKey: "fixture-key", models: modelDefinitions } } };
    const runtime = await createDesktopModelRuntime({ agentDir, config });
    assert.equal(runtime.getError(), undefined);

    for (const [idx, [suffix, expected]] of cases.entries()) {
      const model = runtime.getModel("gateway", `fixture-${idx}`);
      const urls = [];
      const result = await runtime.completeSimple(model, context, {
        maxTokens: 32,
        maxRetries: 0,
        fetch: async (url) => {
          urls.push(new URL(url).pathname);
          return new Response(stream, { headers: { "content-type": "text/event-stream" } });
        },
      });
      assert.equal(result.stopReason, "stop", result.errorMessage);
      assert.equal(result.content[0]?.text, "OK");
      assert.deepEqual(urls, [expected], `base URL suffix: ${suffix}`);
      assert.equal(model.baseUrl, origin + suffix);
    }
  });
}

test("unconfigured OpenAI bases and APIs with their own routes are left alone", () => {
  const builtin = { api: "openai-completions", baseUrl: "https://ai-gateway.vercel.sh" };
  assert.equal(withProviderRequestBaseUrl(builtin, false), builtin);
  const codex = { api: "openai-codex-responses", baseUrl: "https://chatgpt.com/backend-api" };
  assert.equal(withProviderRequestBaseUrl(codex, true), codex);
});
