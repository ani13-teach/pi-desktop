import assert from "node:assert/strict";
import test from "node:test";
import { normalizeGrillUi, grillKeyboardIntent } from "./grill-ui.ts";

const fixture = () => ({
  kind: "pi-grill-me", version: 1, sessionId: "s", revision: "r1", screen: "question",
  stages: [{ id: "scope", title: "使用范围", status: "active" }], stageId: "scope", questionId: "q1",
  body: "完整上下文\n推荐：本地", actions: [{ kind: "answer", option: "A" }, { kind: "edit", option: "返回上一项", targetId: "q0" }],
});

test("normalizes only serializable contract fields without truncating body", () => {
  const raw = { ...fixture(), heading: "当前问题", approved: true, boundary: "not a contract field" };
  raw.actions[0].untrusted = () => {};
  raw.stages[0].extra = "ignored";
  raw.body = "完整 query/answers/inactive/scopeChanges/boundary\n" + "字".repeat(1024 * 1024 - 100);
  const clean = normalizeGrillUi(raw, ["A", "返回上一项"]);
  assert.equal(clean.body, raw.body);
  assert.equal(clean.heading, "当前问题");
  assert.deepEqual(JSON.parse(JSON.stringify(clean)), clean);
  assert.equal("approved" in clean, false);
  assert.equal("extra" in clean.stages[0], false);
  assert.equal("untrusted" in clean.actions[0], false);
  assert.notEqual(clean.actions, raw.actions);
  for (const screen of ["question", "stage-review", "final-review"]) {
    assert.equal(normalizeGrillUi({ ...fixture(), screen }, ["A", "返回上一项"]).screen, screen);
  }
});

test("rejects malformed metadata, ambiguous actions, invalid edit targets and mismatched options", () => {
  const invalid = [null, [], {}, { ...fixture(), kind: "other" }, { ...fixture(), version: 2 }, { ...fixture(), screen: "approved" },
    { ...fixture(), sessionId: "" }, { ...fixture(), revision: 42 }, { ...fixture(), body: {} }, { ...fixture(), heading: {} }, { ...fixture(), heading: "" }, { ...fixture(), heading: "字".repeat(4001) }, { ...fixture(), body: "a".repeat(1024 * 1024 + 1) },
    { ...fixture(), stages: [] }, { ...fixture(), stages: Array(33).fill(fixture().stages[0]) },
    { ...fixture(), stages: [fixture().stages[0], fixture().stages[0]] },
    { ...fixture(), stages: [{ id: "scope", title: "a".repeat(81), status: "active" }] },
    { ...fixture(), stages: [{ id: "scope", title: "Scope", status: "approved" }] },
    { ...fixture(), stageId: "missing" }, { ...fixture(), questionId: false }, { ...fixture(), actions: [] },
    { ...fixture(), actions: [{ kind: "answer", option: "A" }, { kind: "edit", option: "返回上一项" }] },
    { ...fixture(), actions: [{ kind: "approved", option: "A" }, fixture().actions[1]] },
    { ...fixture(), actions: [{ kind: "answer", option: "A", targetId: 1 }, fixture().actions[1]] }];
  for (const raw of invalid) assert.equal(normalizeGrillUi(raw, ["A", "返回上一项"]), undefined);
  assert.equal(normalizeGrillUi(fixture(), ["返回上一项", "A"]), undefined);
  assert.equal(normalizeGrillUi(fixture(), ["A"]), undefined);
  assert.equal(normalizeGrillUi({ ...fixture(), actions: [{ kind: "answer", option: "A" }, { kind: "pause", option: "A" }] }, ["A", "A"]), undefined);
  assert.equal(normalizeGrillUi(new Proxy({}, { get() { throw Error("getter"); } }), []), undefined);
});

test("keyboard intents never authorize Enter or IME composition", () => {
  assert.equal(grillKeyboardIntent("Enter", false), "block-submit");
  assert.equal(grillKeyboardIntent("Escape", true), "block-submit");
  assert.equal(grillKeyboardIntent(" ", true), "block-submit");
  assert.equal(grillKeyboardIntent("ArrowDown", true), undefined);
  assert.equal(grillKeyboardIntent("Escape", false), "cancel");
  assert.equal(grillKeyboardIntent("ArrowRight", false), "next");
  assert.equal(grillKeyboardIntent("Tab", false), undefined);
});
