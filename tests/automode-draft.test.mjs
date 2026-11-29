/**
 * The auto-mode settings page keeps two files apart, so these cases cover the
 * rules that decide what a save actually writes:
 *
 * - a value the file does not set is shown from the inherited level, but is
 *   never written back until the user changes it;
 * - emptying a field means "drop this key here", not "set it to zero";
 * - the fallback list keeps its order, and an emptied list clears it.
 *
 * Run with: node --experimental-strip-types --test tests/automode-draft.test.mjs
 */
import assert from "node:assert/strict";
import test from "node:test";

const { buildPatch, changedKeys, draftFrom, lineList, modelListOf, withModelList, numberErrors, parseSessionStatus, sessionLine } = await import("../components/automode-draft.ts");

/** What the extension computes for the current files. */
function effective(overrides = {}) {
  return {
    enabled: true,
    classifierModel: "Free/openrouter/free",
    classifierFallbackModels: ["KBQ/glm-5.3-flash"],
    classifierReasoningLevel: "low",
    classifierTimeoutMs: 14000,
    fastClassifierMaxTokens: 512,
    maxUserTranscriptTokens: 4000,
    maxToolTranscriptTokens: 4000,
    classifyReadOnlyTools: false,
    allowInsideWorkingDirectory: true,
    deniedPaths: [],
    log: { enabled: false, classifierIo: false },
    ruleCounts: {},
    ...overrides,
  };
}

const translate = (key, params = {}) =>
  key === "automode.notAWholeNumber" ? `${params.field} is wrong` : key;

test("a value the file does not set is shown from the inherited level", () => {
  const draft = draftFrom({}, effective());

  assert.equal(draft.classifierModel, "Free/openrouter/free");
  assert.equal(draft.classifierTimeoutMs, "14000");
  assert.equal(draft.enabled, true);
});

test("a value the file does set wins over the inherited one", () => {
  const draft = draftFrom({ classifierTimeoutMs: 20000, enabled: false }, effective());

  assert.equal(draft.classifierTimeoutMs, "20000");
  assert.equal(draft.enabled, false);
});

test("inherited values are not written back on their own", () => {
  const draft = draftFrom({}, effective());

  assert.deepEqual(changedKeys(draft, draft), []);
  assert.deepEqual(buildPatch(draft, draft), {});
});

test("legacy model markers are removed from loaded and inherited draft values", () => {
  const values = {
    classifierModel: "desktop-v1:DeepSeek/deepseek-flash",
    classifierFallbackModels: ["desktop-v1:Free/openrouter/free", "KBQ/[0.2]glm"],
  };
  for (const draft of [draftFrom(values, effective()), draftFrom({}, effective(values))]) {
    assert.deepEqual(modelListOf(draft), ["DeepSeek/deepseek-flash", "Free/openrouter/free", "KBQ/[0.2]glm"]);
    assert.deepEqual(buildPatch(draft, draft), {});
    assert.deepEqual(buildPatch({ ...draft, enabled: false }, draft), { enabled: false });
  }
  assert.equal(values.classifierModel, "desktop-v1:DeepSeek/deepseek-flash");
});

test("editing a model list never writes legacy markers from unchanged rows", () => {
  const base = draftFrom({
    classifierModel: "desktop-v1:DeepSeek/deepseek-flash",
    classifierFallbackModels: ["desktop-v1:Free/openrouter/free"],
  }, effective());
  const next = withModelList(base, ["desktop-v1:DeepSeek/deepseek-flash", "desktop-v1:Free/openrouter/free", "desktop-v1:KBQ/backup"]);
  assert.deepEqual(buildPatch(next, base), {
    classifierFallbackModels: ["Free/openrouter/free", "KBQ/backup"],
  });
});

test("only the touched field is written", () => {
  const base = draftFrom({}, effective());
  const next = { ...base, classifierTimeoutMs: "25000" };

  assert.deepEqual(changedKeys(next, base), ["classifierTimeoutMs"]);
  assert.deepEqual(buildPatch(next, base), { classifierTimeoutMs: 25000 });
});

test("emptying a field drops the key instead of writing a zero", () => {
  const base = draftFrom({ classifierTimeoutMs: 25000 }, effective());
  const next = { ...base, classifierTimeoutMs: "" };

  assert.deepEqual(buildPatch(next, base), { classifierTimeoutMs: null });
});

test("clearing the first row promotes the next valid model, not an inherited model", () => {
  const base = draftFrom({}, effective());
  const next = { ...base, classifierModel: "  " };

  assert.deepEqual(buildPatch(next, base), { classifierModel: "KBQ/glm-5.3-flash", classifierFallbackModels: [] });
});

test("reordering across the first row updates both API fields", () => {
  const base = draftFrom({}, effective());
  const models = modelListOf(base);
  const next = withModelList(base, [models[1], models[0]]);
  assert.deepEqual(buildPatch(next, base), { classifierModel: models[1], classifierFallbackModels: [models[0]] });
});

test("deleting the first model promotes its successor and preserves order", () => {
  const base = draftFrom({}, effective({ classifierFallbackModels: ["KBQ/b", "KBQ/c"] }));
  const next = withModelList(base, modelListOf(base).slice(1));
  assert.deepEqual(buildPatch(next, base), { classifierModel: "KBQ/b", classifierFallbackModels: ["KBQ/c"] });
});

test("a blank first row never hides the first valid item during save", () => {
  const base = draftFrom({}, effective());
  const next = withModelList(base, [" ", "", " KBQ/b ", "", "KBQ/c"]);
  assert.deepEqual(buildPatch(next, base), { classifierModel: "KBQ/b", classifierFallbackModels: ["KBQ/c"] });
});

test("an old empty primary with fallbacks is readable and untouched until edited", () => {
  const base = draftFrom({ classifierModel: "", classifierFallbackModels: ["KBQ/b", "KBQ/c"] }, effective());
  assert.deepEqual(modelListOf(base), ["", "KBQ/b", "KBQ/c"]);
  assert.deepEqual(buildPatch({ ...base, enabled: false }, base), { enabled: false });
  const next = withModelList(base, ["", "KBQ/c", "KBQ/b"]);
  assert.deepEqual(buildPatch(next, base), { classifierModel: "KBQ/c", classifierFallbackModels: ["KBQ/b"] });
});

test("removing every model clears the list without leaving stale fallbacks", () => {
  const base = draftFrom({}, effective());
  assert.deepEqual(buildPatch(withModelList(base, []), base), { classifierModel: null, classifierFallbackModels: [] });
});

test("adding and removing a blank row leaves the original list unchanged", () => {
  const base = draftFrom({}, effective());
  const models = modelListOf(base);
  assert.deepEqual(buildPatch(withModelList(base, [...models, ""]), base), {});
  assert.deepEqual(changedKeys(withModelList(base, models), base), []);
});

test("the fallback list keeps its order and drops blank rows", () => {
  const base = draftFrom({}, effective());
  const next = { ...base, classifierFallbackModels: ["KBQ/b", "", "KBQ/a"] };

  assert.deepEqual(buildPatch(next, base), { classifierFallbackModels: ["KBQ/b", "KBQ/a"] });
});

test("an emptied fallback list clears the fallbacks", () => {
  const base = draftFrom({}, effective());
  const next = { ...base, classifierFallbackModels: [] };

  assert.deepEqual(buildPatch(next, base), { classifierFallbackModels: [] });
});

test("both log switches travel together as one object", () => {
  const base = draftFrom({}, effective());
  const next = { ...base, logEnabled: true };

  assert.deepEqual(buildPatch(next, base), { log: { enabled: true, classifierIo: false } });
});

test("denied paths are written one per line", () => {
  const base = draftFrom({}, effective());
  const next = { ...base, deniedPaths: "**/id_rsa\n\n  .env  \n" };

  assert.deepEqual(buildPatch(next, base), { deniedPaths: ["**/id_rsa", ".env"] });
  assert.deepEqual(lineList("a\n\n b \n"), ["a", "b"]);
});

test("a switch is always written as a boolean, never as text", () => {
  const base = draftFrom({}, effective());
  const next = { ...base, allowInsideWorkingDirectory: false };

  assert.deepEqual(buildPatch(next, base), { allowInsideWorkingDirectory: false });
});

test("non-numeric text is caught before the request", () => {
  const draft = { ...draftFrom({}, effective()), classifierTimeoutMs: "14s", maxUserTranscriptTokens: "-5" };
  const errors = numberErrors(draft, translate);

  assert.equal(errors.length, 2);
  assert.match(errors[0], /automode\.timeout is wrong/);
  assert.match(errors[1], /automode\.transcriptUser is wrong/);
});

test("an empty field is inherited, not an error", () => {
  const draft = { ...draftFrom({}, effective()), classifierTimeoutMs: "", fastClassifierMaxTokens: "  " };

  assert.deepEqual(numberErrors(draft, translate), []);
});

test("the live session's own switch is read from its status line", () => {
  const on = parseSessionStatus("AM\u25cf a:3 d:0 ca:1 cd:2");
  assert.deepEqual(on, { enabled: true, allowed: 3, blocked: 0, classifierAllowed: 1, classifierDenied: 2 });

  const off = parseSessionStatus("\u001b[2mAM\u25cb a:0 d:0\u001b[0m");
  assert.equal(off.enabled, false);
  assert.equal(off.classifierAllowed, null, "absent counts stay unknown instead of reading as zero");
});

test("a line without the marker says unknown, not off", () => {
  assert.equal(parseSessionStatus(undefined), null);
  assert.equal(parseSessionStatus("AM a:1 d:0"), null);
  assert.match(sessionLine(null, true, translate), /automode\.sessionUnknown/);
});

test("the session line separates the file's value from the session's own switch", () => {
  const running = parseSessionStatus("AM\u25cf a:12 d:1 ca:1 cd:2");
  const stopped = parseSessionStatus("AM\u25cb a:0 d:0");
  assert.match(sessionLine(running, true, translate), /sessionOn/);
  assert.match(sessionLine(stopped, false, translate), /sessionOff/);
  assert.match(sessionLine(stopped, true, translate), /sessionForcedOff/);
  assert.match(sessionLine(running, false, translate), /sessionForcedOn/);
  // The counts and the classifier breakdown only show once they are known.
  assert.match(sessionLine(running, true, translate), /automode\.sessionCounts.*automode\.sessionClassifierCounts/);
  assert.ok(!sessionLine(parseSessionStatus("AM\u25cf a:0 d:0"), true, translate).includes("sessionClassifierCounts"));
});
