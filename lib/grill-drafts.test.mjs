import assert from "node:assert/strict";
import test from "node:test";
import { grillDraftKey, readGrillDraft, writeGrillDraft, grillDraftStamp, clearGrillDraft } from "./grill-drafts.ts";

const identity = { scope: "chat-a", taskId: "task-1", screen: "question", questionId: "q1", content: "Exact question and options" };
test("draft identity isolates scope, task, question, screen and content, not revision", () => {
  const key = grillDraftKey(identity);
  for (const field of ["scope", "taskId", "screen", "questionId", "content"]) {
    assert.notEqual(grillDraftKey({ ...identity, [field]: "different" }), key, field);
  }
  assert.equal(grillDraftKey({ ...identity, revision: "new" }), key);
});
test("storage exceptions retain draft and compare-and-delete protects newer edits", () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", { configurable: true, get() { throw Error("blocked"); } });
  try {
    const key = grillDraftKey({ ...identity, taskId: "blocked" });
    assert.deepEqual(readGrillDraft(key), { text: "" });
    const old = writeGrillDraft(key, { option: "exact option", text: "unsent" });
    assert.deepEqual(readGrillDraft(key), { option: "exact option", text: "unsent" });
    const current = writeGrillDraft(key, { text: "new draft" });
    clearGrillDraft(key, old);
    assert.equal(readGrillDraft(key).text, "new draft");
    assert.equal(grillDraftStamp(key), current);
    clearGrillDraft(key, current);
    assert.deepEqual(readGrillDraft(key), { text: "" });
  } finally {
    if (descriptor) Object.defineProperty(globalThis, "localStorage", descriptor);
    else delete globalThis.localStorage;
  }
});
test("valid storage reload, corrupt data, quota fallback and failed-remove tombstone", () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  const data = new Map();
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: {
    getItem: key => data.get(key) ?? null,
    setItem: () => { throw Error("quota"); },
    removeItem: () => { throw Error("blocked"); },
  } });
  try {
    const key = grillDraftKey({ ...identity, taskId: "reload" });
    data.set(key, JSON.stringify({ identity: key, option: "raw", text: "persisted", stamp: "stored" }));
    assert.deepEqual(readGrillDraft(key), { option: "raw", text: "persisted" });
    clearGrillDraft(key, "stored");
    assert.deepEqual(readGrillDraft(key), { text: "" });
    const corrupt = grillDraftKey({ ...identity, taskId: "corrupt" });
    for (const raw of ["{", "null", "3", JSON.stringify({ identity: corrupt, text: 3, stamp: "x" }), JSON.stringify({ identity: corrupt, text: "a".repeat(4001), stamp: "x" })]) {
      data.set(corrupt, raw);
      assert.deepEqual(readGrillDraft(corrupt), { text: "" });
    }
    writeGrillDraft(corrupt, { text: "quota survives" });
    assert.equal(readGrillDraft(corrupt).text, "quota survives");
  } finally {
    if (descriptor) Object.defineProperty(globalThis, "localStorage", descriptor);
    else delete globalThis.localStorage;
  }
});
