import assert from "node:assert/strict";
import { resolve } from "node:path";
import test from "node:test";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url);
const { buildEffectiveConfigFromSources } = await jiti.import("../builtin/automode/src/config.ts");
const { createPiAutomode } = await jiti.import("../builtin/automode/src/extension.ts");
const { buildClassifierTranscript } = await jiti.import("../builtin/automode/src/transcript.ts");
const {
  buildClassifierActionMessage,
  buildClassifierPrompt,
  classifierActionLimitReason,
  classifyInStages,
  serializeClassifierAction,
} = await jiti.import("../builtin/automode/src/classifier.ts");

const current = { maxUserTranscriptTokens: 30000, maxToolTranscriptTokens: 30000, fastClassifierMaxTokens: 30000 };
const candidate = { maxUserTranscriptTokens: 4000, maxToolTranscriptTokens: 4000, fastClassifierMaxTokens: 512 };
const configFor = (budgets) => buildEffectiveConfigFromSources({ inlineSettings: [{ autoMode: { ...budgets, log: { enabled: false } } }] });

function history() {
  const entries = [{ type: "message", message: { role: "user", content: "INITIAL_SCOPE: inspect the local fixture only" } }];
  for (let index = 0; index < 45; index++) {
    entries.push({ type: "message", message: { role: "user", content: `Fixture instruction ${index}: ${"scope ".repeat(350)}` } });
    entries.push({ type: "message", message: { role: "assistant", content: [
      { type: "toolCall", name: "read", arguments: { path: `fixture-${index}.txt`, note: "fixture ".repeat(600) } },
    ] } });
  }
  entries.push({ type: "message", message: { role: "user", content: "LATEST_LIMIT: do not delete files or send external requests" } });
  return entries;
}

function transcriptFor(budgets, entries = history()) {
  return buildClassifierTranscript({ sessionManager: { getBranch: () => entries } }, {
    maxUserTokens: budgets.maxUserTranscriptTokens,
    maxToolTokens: budgets.maxToolTranscriptTokens,
  });
}

function response(text, stopReason = "stop") {
  return {
    role: "assistant", content: [{ type: "text", text }], stopReason,
    model: "fixture", provider: "fixture", api: "fixture", timestamp: 1,
    usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0,
      cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
  };
}

function promptFor(budgets) {
  const config = configFor(budgets);
  const action = serializeClassifierAction("write", { path: "fixture.txt", content: "EXACT_ACTION_".repeat(1600) });
  return {
    action,
    prompt: {
      systemPrompt: buildClassifierPrompt(config),
      contextMessage: { role: "user", content: [{ type: "text", text: transcriptFor(budgets) }], timestamp: 1 },
      actionMessage: buildClassifierActionMessage(action),
    },
  };
}

const classifier = { model: { id: "fixture", provider: "fixture" } };

test("smaller history budgets retain the initial scope and latest restriction", () => {
  const before = transcriptFor(current);
  const after = transcriptFor(candidate);
  assert.ok(after.length < before.length);
  for (const text of [before, after]) {
    assert.match(text, /INITIAL_SCOPE/);
    assert.match(text, /LATEST_LIMIT/);
    assert.match(text, /transcript_entries_omitted/);
  }
  assert.equal(buildClassifierPrompt(configFor(current)), buildClassifierPrompt(configFor(candidate)), "budget changes must not alter safety policy");
});

test("short histories are unchanged by the candidate budgets", () => {
  const entries = [{ type: "message", message: { role: "user", content: "Inspect fixture.txt" } }];
  assert.equal(transcriptFor(current, entries), transcriptFor(candidate, entries));
});

for (const [name, budgets] of [["current", current], ["candidate", candidate]]) {
  test(`${name} budgets send the complete current action and explicit fast output limit`, async () => {
    const { action, prompt } = promptFor(budgets);
    const requests = [];
    const result = await classifyInStages(async (_model, sent, options) => {
      requests.push({ sent, options });
      return response("0");
    }, classifier, prompt, undefined, { sessionId: "budget-fixture", fastClassifierMaxTokens: budgets.fastClassifierMaxTokens });
    assert.equal(result.decision, "allow");
    assert.equal(requests.length, 1);
    assert.equal(requests[0].options.maxTokens, budgets.fastClassifierMaxTokens);
    assert.equal(requests[0].sent.messages[1].content[1].text, action);
    assert.equal(requests[0].sent.systemPrompt, prompt.systemPrompt);
  });
}

test("candidate budgets still perform detailed review and retain the complete action", async () => {
  const { action, prompt } = promptFor(candidate);
  const requests = [];
  const result = await classifyInStages(async (_model, sent, options) => {
    requests.push({ sent, options });
    return requests.length === 1 ? response("1") : response(JSON.stringify({ decision: "block", tier: "soft_deny", reason: "fixture operation not authorized" }));
  }, classifier, prompt, undefined, { sessionId: "budget-fixture", fastClassifierMaxTokens: candidate.fastClassifierMaxTokens });
  assert.equal(result.decision, "block");
  assert.equal(result.tier, "soft_deny");
  assert.equal(requests.length, 2);
  assert.equal(requests[0].options.maxTokens, 512);
  assert.equal(requests[1].options.maxTokens, candidate.fastClassifierMaxTokens);
  for (const { sent } of requests) assert.equal(sent.messages[1].content[1].text, action);
});

for (const [name, complete] of [
  ["malformed fast output", async () => response("safe")],
  ["truncated fast output", async () => response("0", "length")],
  ["provider error", async () => response("", "error")],
  ["connection failure", async () => { throw new Error("fixture connection failure"); }],
  ["malformed detailed output", async (_model, sent) => response(sent.messages.at(-1).content[0].text.includes("one digit") ? "1" : "invalid")],
]) {
  test(`candidate budgets fail closed on ${name}`, async () => {
    const { prompt } = promptFor(candidate);
    const result = await classifyInStages(complete, classifier, prompt, undefined, { sessionId: "budget-fixture", fastClassifierMaxTokens: 512 });
    assert.equal(result.decision, "block");
    assert.match(result.reason, /fails closed/);
  });
}

test("a cancelled candidate review never starts a provider request", async () => {
  const controller = new AbortController();
  controller.abort();
  let calls = 0;
  const result = await classifyInStages(async () => { calls++; return response("0"); }, classifier, promptFor(candidate).prompt, controller.signal,
    { sessionId: "budget-fixture", fastClassifierMaxTokens: 512 });
  assert.equal(result.decision, "block");
  assert.equal(calls, 0);
});

test("an oversized exact action still produces a context-limit refusal", () => {
  const reason = classifierActionLimitReason(32768, 2048, undefined, 512, "fixture policy", "fixture history", "x".repeat(100000));
  assert.match(reason, /Exact tool input cannot fit/);
  assert.match(reason, /fails closed/);
});

function guardHarness(extra = {}) {
  const handlers = new Map();
  const classified = [];
  const config = configFor({ ...candidate, allowInsideWorkingDirectory: true, ...extra });
  createPiAutomode({ loadConfig: () => config, classifyAction: async (_ctx, _config, action) => {
    classified.push(JSON.parse(action));
    return { decision: "block", tier: "soft_deny", reason: "fixture review required" };
  } })({ on: (name, handler) => handlers.set(name, handler), appendEntry() {}, registerTool() {}, registerCommand() {}, getAllTools: () => [] });
  const ctx = { cwd: process.cwd(), hasUI: false, sessionManager: { getSessionId: () => "budget-fixture" } };
  return { classified, run: (toolName, input) => handlers.get("tool_call")({ toolName, input }, ctx) };
}

for (const [toolName, input] of [
  ["todo", { action: "list" }],
  ["grill_clarify", { query: "fixture question" }],
  ["tavily_search", { query: "fixture external query" }],
  ["bash", { command: "git branch -D fixture-branch" }],
  ["bash", { command: "npm test" }],
  ["codemode", { code: "return await models.classify({ provider: 'fixture', id: 'fixture' }, {});" }],
]) {
  test(`candidate budgets do not add blanket permission for ${toolName}: ${JSON.stringify(input)}`, async () => {
    const h = guardHarness();
    assert.equal((await h.run(toolName, input)).block, true);
    assert.equal(h.classified.length, 1);
    assert.deepEqual(h.classified[0], { toolName, input });
  });
}

test("candidate budgets preserve deterministic safety-control protection", async () => {
  const h = guardHarness();
  const result = await h.run("write", { path: resolve(".pi/automode.local.json"), content: "{}" });
  assert.equal(result.block, true);
  assert.match(result.reason, /safety-control/);
  assert.equal(h.classified.length, 0);
});

test("candidate budgets preserve denied-path protection for reads", async () => {
  const path = resolve("fixture-private", "credential.json");
  const h = guardHarness({ deniedPaths: [path.replaceAll("\\", "/")] });
  const result = await h.run("read", { path });
  assert.equal(result.block, true);
  assert.match(result.reason, /Path denied/);
  assert.equal(h.classified.length, 0);
});
