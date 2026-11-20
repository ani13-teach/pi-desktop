import assert from "node:assert/strict";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, {
  jsx: { runtime: "automatic" },
  tsconfigPaths: true,
});
const React = await jiti.import("react");
const { renderToStaticMarkup } = await jiti.import("react-dom/server");
const {
  MessageView,
  ThinkingBlock,
  getModelDisplayName,
  getTokenEstimateText,
  getToolCallInputText,
  replaceUserMessageText,
} = await jiti.import("./MessageView.tsx");
const { I18nProvider } = await jiti.import("@/hooks/useI18n");
const { splitFinalAssistantBlocks } = await jiti.import("@/lib/message-display");

function renderMessage(message, props = {}) {
  return renderToStaticMarkup(
    React.createElement(
      I18nProvider,
      null,
      React.createElement(MessageView, { message, ...props }),
    ),
  );
}

test("completed average is after the price, before copy, and distinguishes estimates", () => {
  const base = {
    role: "assistant", content: [{ type: "text", text: "answer" }],
    usage: { input: 11396, output: 85, cacheRead: 70784, cacheWrite: 0, cost: { total: 0.0565 } },
    generationSummary: { durationMs: 2000, outputTokens: 85, estimated: false },
  };
  const html = renderMessage(base);
  assert.ok(html.indexOf("$0.0565") < html.indexOf("42.5 t/s"));
  assert.ok(html.indexOf("42.5 t/s") < html.indexOf("<button"));
  assert.match(html, /data-generation-average/);
  assert.doesNotMatch(html, /≈/);
  assert.match(renderMessage({ ...base, generationSummary: { ...base.generationSummary, estimated: true } }), /≈42.5 t\/s/);
  assert.doesNotMatch(renderMessage({ ...base, generationSummary: undefined }), /data-generation-average/);
  for (const durationMs of [500, 799, 800, 1000, 1199]) {
    assert.doesNotMatch(renderMessage({ ...base, generationSummary: { ...base.generationSummary, durationMs } }), /data-generation-average/);
  }
  assert.match(renderMessage({ ...base, generationSummary: { ...base.generationSummary, durationMs: 1200 } }), /data-generation-average/);
  assert.doesNotMatch(renderMessage(base, { isStreaming: true }), /data-generation-average/);
});

test("completed averages show formatted speeds", () => {
  for (const rate of [0.1, 9.9, 10, 39.9, 40, 99.9, 100, 200]) {
    const html = renderMessage({
      role: "assistant", content: [{ type: "text", text: "answer" }],
      generationSummary: { durationMs: 2000, outputTokens: rate * 2, estimated: false },
    });
    assert.match(html, /class="generation-average"/);
    assert.ok(html.includes(rate.toFixed(1) + " t/s"));
  }
});

test("streaming keeps the live token count but never shows a speed", () => {
  const base = {
    role: "assistant", content: [{ type: "text", text: "answer" }],
    generationMetrics: { estimatedTokens: 120 },
    generationSummary: { durationMs: 1000, outputTokens: 120, estimated: false },
  };
  const html = renderMessage(base, { isStreaming: true });
  assert.match(html, />120<\/span>/);
  assert.doesNotMatch(html, /data-token-rate|data-generation-average|t\/s/);
  assert.match(renderMessage({ ...base, generationMetrics: undefined }, { isStreaming: true }), />2<\/span>/);
});

test("hidden custom messages never render, including compaction summaries", () => {
  for (const customType of ["grill-me/state", "compaction", "other"]) {
    assert.equal(renderMessage({ role: "custom", customType, display: false, content: "PRIVATE CONTENT" }), "");
  }
  assert.notEqual(renderMessage({ role: "custom", customType: "compaction", display: true, content: "Visible summary" }), "");
});

test("updates a reused message when its written files change", () => {
  const props = { message: { role: "assistant", content: [] } };
  assert.equal(MessageView.compare(props, props), true);
  assert.equal(MessageView.compare(props, { ...props, writtenFiles: [{ path: "/tmp/result.txt" }] }), false);
});

test("matches response model aliases and otherwise uses the model ID", () => {
  const names = {
    "gateway:claude-sonnet-5": "Sonnet 5",
    "custom-api:GLM-5.3": "GLM 5.3",
  };

  assert.equal(getModelDisplayName("gateway", "anthropic/claude-sonnet-5", names), "Sonnet 5");
  assert.equal(getModelDisplayName("CUSTOM-API", "glm-5.3", names), "GLM 5.3");
  assert.equal(getModelDisplayName("gateway", "unknown-model", names), "unknown-model");
});

test("model labels keep the message channel when the current configuration changes", () => {
  const message = { role: "assistant", provider: "old-channel", model: "shared-id", content: [{ type: "text", text: "Historical answer" }] };
  const html = renderMessage(message, { modelNames: {
    "old-channel:shared-id": "Shared Model",
    "new-channel:shared-id": "Other Model",
  } });
  assert.match(html, /title="Shared Model \(old-channel\)"/);
  assert.match(html, />\(old-channel\)<\/span>/);
  assert.doesNotMatch(html, /new-channel|Other Model/);
  const unknown = renderMessage({ ...message, model: "missing-model" });
  assert.match(unknown, /title="missing-model \(old-channel\)"/);
  assert.doesNotMatch(unknown, /old-channel\/missing-model/);
  const legacy = renderMessage({ ...message, provider: undefined });
  assert.match(legacy, /title="shared-id"/);
  assert.doesNotMatch(legacy, /\(undefined\)|old-channel/);
});

test("reply labels resolve internal channel IDs for saved and streaming messages", () => {
  const provider = "desktop-custom-legacy-bbccb9c002d5ed5994789fd8";
  const message = Object.freeze({ role: "assistant", provider, model: "gpt-6.1", content: [{ type: "text", text: "你好" }] });
  const props = {
    modelNames: { [provider + ":gpt-6.1"]: "GPT-6.1 Sol" },
    providerNames: { [provider]: "哈尔", "other-channel": "另一个渠道" },
  };
  for (const isStreaming of [false, true]) {
    const html = renderMessage(message, { ...props, isStreaming });
    assert.match(html, /title="GPT-6.1 Sol \(哈尔\)"/);
    assert.match(html, />\(哈尔\)<\/span>/);
    assert.doesNotMatch(html, /desktop-custom-|另一个渠道/);
  }
  assert.equal(message.provider, provider);
  const changed = { ...props, providerNames: { [provider]: "新名称" } };
  assert.equal(MessageView.compare({ message, ...props }, { message, ...changed }), false);
  assert.match(renderMessage(message, changed), /title="GPT-6.1 Sol \(新名称\)"/);
  assert.match(renderMessage({ ...message, provider: undefined }, props), /title="gpt-6.1"/);
});

test("previews the first thinking line and reveals the full text with the saved default", () => {
  const previousWindow = globalThis.window;
  try {
    for (const expanded of [false, true]) {
      globalThis.window = Object.assign(new EventTarget(), { localStorage: { getItem: () => String(expanded) } });
      const html = renderToStaticMarkup(React.createElement(
        I18nProvider,
        null,
        React.createElement(ThinkingBlock, {
          block: { type: "thinking", thinking: "**Independent reasoning**\n\nDetailed second line." },
          blockIndex: 2,
          duration: 3,
        }),
      ));
      assert.match(html, new RegExp(`aria-expanded="${expanded}"`));
      assert.equal((html.match(/>[^<]*Independent reasoning[^<]*</g) ?? []).length, 1);
      assert.equal(html.includes("Detailed second line."), expanded);
      assert.match(html, /aria-label="Thinking: /);
      assert.match(html, /3s/);
    }
  } finally {
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
});

test("shows deferred thinking previews without loading the full content", () => {
  const html = renderMessage({
    role: "assistant",
    content: [{ type: "thinking", thinking: "Historical first line", deferred: true }],
  });
  assert.match(html, />Historical first line<\/span>/);
  assert.match(html, /aria-expanded="false"/);
});

test("marks only the matched text block after splitting thinking and the final answer", () => {
  const message = {
    role: "assistant",
    content: [
      { type: "thinking", thinking: "" },
      { type: "thinking", thinking: "Thinking about the result" },
      { type: "text", text: "Process text" },
      { type: "toolCall", toolCallId: "read-1", toolName: "read", input: {} },
      { type: "text", text: "First answer" },
      { type: "text", text: "Matched pi-cwd-spark answer" },
    ],
  };
  const { processBlocks, answerBlocks } = splitFinalAssistantBlocks(message);
  for (const index of [2, 4, 5]) {
    const searchBlock = message.content[index];
    for (const content of [processBlocks, answerBlocks]) {
      const html = renderMessage({ ...message, content }, { searchBlock });
      assert.equal((html.match(/data-search-target="true"/g) ?? []).length, content.includes(searchBlock) ? 1 : 0);
      if (content.includes(searchBlock)) {
        assert.match(html, new RegExp(`data-search-target="true">(?:(?!data-message-text)[\\s\\S])*${searchBlock.text}`));
      }
    }
  }
});

test("keeps streamed tool input out of collapsed markup while counting it", () => {
  const block = {
    type: "toolCall",
    toolCallId: "call-write-1",
    toolName: "write",
    input: {},
    rawInput: '{"path":"/tmp/file","content":"secret-stream-fragment',
  };
  const html = renderMessage({
    role: "assistant",
    provider: "anthropic",
    model: "claude-test",
    content: [block],
  }, { isStreaming: true });

  assert.match(html, /write/);
  assert.match(html, /Generating parameters/);
  assert.doesNotMatch(html, /secret-stream-fragment/);
  assert.equal(getToolCallInputText(block), block.rawInput);
  assert.equal(getTokenEstimateText(block), block.rawInput);
});

test("renders subagents as standard tool calls with only an extra session button", () => {
  const block = {
    type: "toolCall",
    toolCallId: "call-agent-1",
    toolName: "Agent",
    input: {
      subagent_type: "Explore",
      prompt: "Find the parser",
      description: "Find parser",
    },
  };
  const result = {
    role: "toolResult",
    toolCallId: block.toolCallId,
    content: [{ type: "text", text: "Parser is in lib/parser.ts" }],
    details: {
      kind: "pi-desktop-subagent",
      sessionId: "child-session",
      profile: "Explore",
      description: "Find parser",
      status: "completed",
      runInBackground: false,
      createdAt: "2026-01-01T00:00:00.000Z",
    },
  };
  const html = renderMessage({
    role: "assistant",
    provider: "anthropic",
    model: "claude-test",
    content: [block],
  }, {
    toolResults: new Map([[block.toolCallId, result]]),
    onOpenSession() {},
  });

  assert.match(html, /border:1px solid rgba\(34,197,94,0\.25\)/);
  assert.match(html, />Agent</);
  assert.match(html, />Explore</);
  assert.match(html, /aria-label="Open sub-agent session"/);
  assert.doesNotMatch(html, />completed</);
  assert.doesNotMatch(html, />Find parser</);

  const nativeHtml = renderMessage({
    role: "assistant", provider: "anthropic", model: "claude-test", content: [block],
  }, {
    toolResults: new Map([[block.toolCallId, { ...result, details: { ...result.details, kind: "pi-subagents", agentId: "native-run" } }]]),
    onOpenSession() {},
  });
  assert.match(nativeHtml, /aria-label="Open sub-agent session"/);

  const ordinaryHtml = renderMessage({
    role: "assistant",
    provider: "anthropic",
    model: "claude-test",
    content: [{ ...block, toolCallId: "call-extension-1", toolName: "extension_tool" }],
  }, {
    toolResults: new Map(),
    onOpenSession() {},
  });
  assert.doesNotMatch(ordinaryHtml, /Open sub-agent session/);
});

const COMPLETE_SKILL_EXPANSION = `<skill name="review" location="/skills/review/SKILL.md">
References are relative to /skills/review.

Review the supplied files.
</skill>

src/main.ts`;

test("renders a provider error when the assistant message has no content", () => {
  const html = renderMessage({
    role: "assistant",
    provider: "openai",
    model: "gpt-test",
    content: [],
    stopReason: "error",
    errorMessage: "OpenAI API error (403): <html>request forbidden</html>",
  });

  assert.match(html, /role="alert"/);
  assert.match(html, /Error: OpenAI API error \(403\)/);
  assert.match(html, /&lt;html&gt;request forbidden&lt;\/html&gt;/);
});

test("renders partial assistant content before the provider error", () => {
  const html = renderMessage({
    role: "assistant",
    provider: "openai",
    model: "gpt-test",
    content: [{ type: "text", text: "Partial response" }],
    stopReason: "error",
    errorMessage: "Connection closed",
  });

  assert.match(html, /Partial response/);
  assert.match(html, /Error: Connection closed/);
});

test("marks persisted assistant messages with their source entry", () => {
  const html = renderMessage({
    role: "assistant",
    provider: "openai",
    model: "gpt-test",
    content: [{ type: "text", text: "Select this response" }],
  }, { entryId: "assistant-entry" });

  assert.match(html, /data-message-role="assistant"/);
  assert.match(html, /data-entry-id="assistant-entry"/);
});

test("renders a complete SDK skill expansion as a compact command", () => {
  const html = renderMessage({
    role: "user",
    content: COMPLETE_SKILL_EXPANSION,
  });

  assert.match(html, /\/skill:review/);
  assert.match(html, /src\/main\.ts/);
  assert.match(html, /aria-expanded="false"/);
  assert.doesNotMatch(html, /Review the supplied files/);
});

test("does not collapse incomplete skill-looking user text", () => {
  const html = renderMessage({
    role: "user",
    content: '<skill name="review" location="/skills/review/SKILL.md">\nordinary user text',
  });

  assert.match(html, /ordinary user text/);
  assert.doesNotMatch(html, /aria-expanded/);
});

test("keeps attached images when restoring a compact command for editing", () => {
  const image = {
    type: "image",
    source: { type: "base64", media_type: "image/png", data: "QUJDRA==" },
  };
  const restored = replaceUserMessageText({
    role: "user",
    content: [{ type: "text", text: COMPLETE_SKILL_EXPANSION }, image],
  }, "/skill:review src/main.ts");

  assert.deepEqual(restored.content, [
    { type: "text", text: "/skill:review src/main.ts" },
    image,
  ]);
});

test("renders user-message images as buttons that open a larger preview", () => {
  const html = renderMessage({
    role: "user",
    content: [
      { type: "text", text: "inspect this" },
      { type: "image", data: "YWJj", mimeType: "image/png" },
    ],
    timestamp: Date.now(),
  });

  assert.match(html, /<button[^>]+aria-label="Preview image"[^>]*>/);
  assert.match(html, /<img[^>]+src="data:image\/png;base64,YWJj"/);
});

test("renders custom-message images as buttons that open a larger preview", () => {
  const html = renderMessage({
    role: "custom",
    customType: "extension",
    content: [{ type: "image", data: "YWJj", mimeType: "image/png" }],
    timestamp: Date.now(),
  });

  assert.match(html, /<button[^>]+aria-label="Preview image"[^>]*>/);
  assert.match(html, /<img[^>]+src="data:image\/png;base64,YWJj"/);
});
