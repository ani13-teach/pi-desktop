import assert from "node:assert/strict";
import test from "node:test";
import { captureChatViewport, getChatViewportTarget, createChatMessageKeys } from "./chat-viewport.ts";

function fixture() {
  const container = { scrollTop: 900, clientTop: 0, clientHeight: 600, scrollHeight: 2400, getBoundingClientRect: () => ({ top: 50 }) };
  let rows = [
    { key: "earlier", top: 0, height: 700 },
    { key: "reading", top: 700, height: 800 },
    { key: "next", top: 1500, height: 900 },
  ];
  const content = { querySelectorAll: () => rows.map(row => ({
    dataset: { scrollKey: row.key },
    getBoundingClientRect: () => ({ top: 50 + row.top - container.scrollTop, bottom: 50 + row.top + row.height - container.scrollTop, height: row.height }),
  })) };
  return { container, content, rows, setRows: next => { rows = next; } };
}

test("prepends preserve the current reading block rather than a request-time distance", () => {
  const f = fixture();
  const snapshot = captureChatViewport(f.container, f.content, "session|leaf", 1, false);
  assert.equal(snapshot.anchors[0].key, "reading");
  f.rows.forEach(row => row.top += 1800);
  f.container.scrollHeight += 1800;
  assert.equal(getChatViewportTarget(snapshot, f.container, f.content), 2700);
});

test("capture after further user motion preserves the newest reading location", () => {
  const f = fixture();
  captureChatViewport(f.container, f.content, "session|leaf", 1, false);
  f.container.scrollTop = 1750;
  const current = captureChatViewport(f.container, f.content, "session|leaf", 1, false);
  assert.equal(current.anchors[0].key, "next");
  f.rows.forEach(row => row.top += 500);
  assert.equal(getChatViewportTarget(current, f.container, f.content), 2250);
});

test("a removed primary uses a surviving neighbor's own offset", () => {
  const f = fixture();
  const snapshot = captureChatViewport(f.container, f.content, "session|leaf", 1, false);
  f.setRows([{ key: "next", top: 700, height: 900 }]);
  assert.equal(getChatViewportTarget(snapshot, f.container, f.content), 100);
});

test("all deleted anchors clamp the old coordinate instead of jumping to an arbitrary message", () => {
  const f = fixture();
  const snapshot = captureChatViewport(f.container, f.content, "session|leaf", 1, false);
  f.setRows([]);
  f.container.scrollHeight = 800;
  assert.equal(getChatViewportTarget(snapshot, f.container, f.content), 200);
});

test("live keys survive prepends and distinguish equal-text messages without inventing entry IDs", () => {
  const key = createChatMessageKeys();
  const live = { role: "assistant", content: "same" };
  const first = key(live);
  key({ role: "user", content: "older" });
  assert.equal(key(live), first);
  assert.notEqual(key({ ...live }), first);
  assert.equal(key(live, "saved-entry"), "entry:saved-entry");
});

test("zero-height hidden blocks cannot capture the viewport", () => {
  const f = fixture();
  f.rows.splice(1, 0, { key: "hidden", top: 900, height: 0 });
  const snapshot = captureChatViewport(f.container, f.content, "session|leaf", 1, false);
  assert.equal(snapshot.anchors[0].key, "reading");
  assert.ok(snapshot.anchors.every(row => row.key !== "hidden"));
});
