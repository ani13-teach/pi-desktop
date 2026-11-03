import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url);
const { buildEffectiveConfigFromSources, loadEffectiveConfigWithDiagnostics } = await jiti.import("../builtin/automode/src/config.ts");
const settings = await jiti.import("../lib/automode-settings/config.ts");
const { createPiAutomode } = await jiti.import("../builtin/automode/src/extension.ts");
const { buildClassifierTranscript } = await jiti.import("../builtin/automode/src/transcript.ts");
const { classifyInStages } = await jiti.import("../builtin/automode/src/classifier.ts");

const explicit = {
  enabled: false, classifierModel: "fixture/custom", classifierFallbackModels: [],
  classifierReasoningLevel: "high", classifierTimeoutMs: 45000, fastClassifierMaxTokens: 2048,
  maxUserTranscriptTokens: 12000, maxToolTranscriptTokens: 16000,
  classifyReadOnlyTools: true, allowInsideWorkingDirectory: true,
  log: { enabled: true, classifierIo: true },
};

test("all explicit scalar settings override source defaults in both loaders", () => {
  for (const build of [buildEffectiveConfigFromSources, settings.buildEffectiveConfigFromSources]) {
    const config = build({ globalSettings: [{ autoMode: explicit }] });
    for (const [key, value] of Object.entries(explicit)) assert.deepEqual(config[key], value, key);
    const reset = build({ globalSettings: [{ autoMode: explicit }], projectLocalSettings: [{ autoMode: {
      enabled: true, classifyReadOnlyTools: false, allowInsideWorkingDirectory: false,
      log: { enabled: false, classifierIo: false },
    } }] });
    assert.equal(reset.classifyReadOnlyTools, false);
    assert.equal(reset.allowInsideWorkingDirectory, false);
    assert.deepEqual(reset.log, { enabled: false, classifierIo: false });
    assert.equal(reset.classifierTimeoutMs, explicit.classifierTimeoutMs);
  }
});

function transcript(entries, maxUserTokens = 4000, maxToolTokens = 4000) {
  return buildClassifierTranscript({ sessionManager: { getBranch: () => entries } }, { maxUserTokens, maxToolTokens });
}

test("a configured user history budget is not reduced by a hidden per-message cap", () => {
  const content = `START_${"a".repeat(11000)}_MIDDLE_${"z".repeat(11000)}_END`;
  const result = transcript([{ type: "message", message: { role: "user", content } }], 12000);
  assert.ok(result.includes(content));
  assert.ok(!result.includes("truncated"));
});

test("a configured tool history budget is not reduced by hidden string or array caps", () => {
  const input = { note: `START_${"a".repeat(5000)}_MIDDLE_${"z".repeat(5000)}_END`, files: Array.from({ length: 80 }, (_, i) => `fixture-${i}`) };
  const result = transcript([{ type: "message", message: { role: "assistant", content: [{ type: "toolCall", name: "fixture", arguments: input }] } }], 4000, 16000);
  assert.ok(result.includes(input.note));
  assert.ok(result.includes("fixture-79"));
  assert.ok(!result.includes("truncated"));
});

test("tool history within the configured budget is not cut off at forty calls", () => {
  const entries = Array.from({ length: 60 }, (_, i) => ({ type: "message", message: { role: "assistant", content: [{ type: "toolCall", name: "read", arguments: { path: `history-${i}` } }] } }));
  const result = transcript(entries, 4000, 16000);
  for (let i = 0; i < 60; i++) assert.ok(result.includes(`history-${i}`));
  assert.ok(!result.includes("transcript_entries_omitted"));
});

function response(text) {
  return { role: "assistant", content: [{ type: "text", text }], stopReason: "stop" };
}

for (const maxTokens of [128, 2048]) {
  test(`all review stages and retries use the configured output limit ${maxTokens}`, async () => {
    const calls = [];
    const result = await classifyInStages(async (_model, _prompt, options) => {
      calls.push(options);
      return response(calls.length === 1 ? "1" : calls.length === 2 ? "invalid" : '{"decision":"allow","tier":"none","reason":"fixture"}');
    }, { model: { id: "fixture", provider: "fixture" } }, {
      systemPrompt: "fixture", contextMessage: { role: "user", content: "fixture", timestamp: 1 }, actionMessage: { role: "user", content: "fixture", timestamp: 1 },
    }, undefined, { sessionId: "priority-fixture", fastClassifierMaxTokens: maxTokens, timeoutMs: 45000, reasoningLevel: "high" });
    assert.equal(result.decision, "allow");
    assert.equal(calls.length, 3);
    for (const call of calls) {
      assert.equal(call.maxTokens, maxTokens);
      assert.equal(call.timeoutMs, 45000);
      assert.equal(call.reasoning, "high");
    }
  });
}

function guard(loadConfig) {
  const handlers = new Map();
  const commands = new Map();
  const classified = [];
  createPiAutomode({ loadConfig, classifyAction: async (_ctx, config) => {
    classified.push(config);
    return { decision: "block", tier: "soft_deny", reason: "fixture review" };
  } })({ on: (name, handler) => handlers.set(name, handler), registerCommand: (name, command) => commands.set(name, command), registerTool() {}, appendEntry() {}, getAllTools: () => [] });
  const ctx = { cwd: process.cwd(), hasUI: false, isProjectTrusted: () => true, sessionManager: { getSessionId: () => "priority-fixture", getBranch: () => [] } };
  return { handlers, commands, classified, ctx, run: (toolName, input) => handlers.get("tool_call")({ toolName, input }, ctx) };
}

test("saved numeric settings reach a running session without reloading extensions", async t => {
  const root = await mkdtemp(join(tmpdir(), "automode-priority-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const file = join(root, "config.json");
  await writeFile(file, JSON.stringify({ autoMode: { classifierTimeoutMs: 20000 } }));
  const h = guard(() => loadEffectiveConfigWithDiagnostics(root, true, file).config);
  await h.run("bash", { command: "git push origin main" });
  assert.equal(h.classified.at(-1).classifierTimeoutMs, 20000);
  await writeFile(file, JSON.stringify({ autoMode: { ...explicit, enabled: true, log: { enabled: false } } }));
  await h.run("bash", { command: "git push origin main" });
  for (const key of ["classifierTimeoutMs", "fastClassifierMaxTokens", "maxUserTranscriptTokens", "maxToolTranscriptTokens", "classifierReasoningLevel"]) {
    assert.equal(h.classified.at(-1)[key], explicit[key], key);
  }
});

test("saved file exemption switch takes effect but does not exempt commands or denied paths", async () => {
  let autoMode = { allowInsideWorkingDirectory: false };
  const h = guard(() => buildEffectiveConfigFromSources({ globalSettings: [{ autoMode }] }));
  const input = { path: resolve("priority-fixture.txt"), content: "fixture" };
  assert.equal((await h.run("write", input)).block, true);
  autoMode = { allowInsideWorkingDirectory: true };
  assert.equal(await h.run("write", input), undefined);
  assert.equal((await h.run("bash", { command: "npm test" })).block, true);
  autoMode = { allowInsideWorkingDirectory: true, deniedPaths: [input.path.replaceAll("\\", "/")] };
  assert.equal((await h.run("write", input)).block, true);
  assert.equal((await h.run("write", { path: resolve(".pi/automode.local.json"), content: "{}" })).block, true);
});

test("saved read-only review switch overrides the source fast path in both directions", async () => {
  let autoMode = { classifyReadOnlyTools: false };
  const h = guard(() => buildEffectiveConfigFromSources({ globalSettings: [{ autoMode }] }));
  assert.equal(await h.run("read", { path: "fixture.txt" }), undefined);
  autoMode = { classifyReadOnlyTools: true };
  assert.equal((await h.run("read", { path: "fixture.txt" })).block, true);
  autoMode = { classifyReadOnlyTools: false };
  assert.equal(await h.run("read", { path: "fixture.txt" }), undefined);
});
