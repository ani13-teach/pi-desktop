import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { SessionManager } from "@earendil-works/pi-coding-agent";
import { createJiti } from "jiti";

const jiti = createJiti(import.meta.url, { tsconfigPaths: true });
const { forkSessionHistory, navigateSessionHistory } = await jiti.import("./session-history.ts");
const { buildSessionContext, resolveSessionPath } = await jiti.import("./session-reader.ts");
const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } };
const user = content => ({ role: "user", content, timestamp: Date.now() });
const assistant = text => ({ role: "assistant", content: [{ type: "text", text }], api: "openai-completions", provider: "removed-provider", model: "removed-model", stopReason: "stop", timestamp: Date.now(), usage });

async function fixture(t, settings = true) {
  const root = await mkdtemp(join(tmpdir(), "pi-history-command-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const manager = SessionManager.create(root, root);
  if (settings) {
    manager.appendModelChange("removed-provider", "removed-model");
    manager.appendThinkingLevelChange("high");
  }
  const firstUser = manager.appendMessage(user("first prompt"));
  const firstAssistant = manager.appendMessage(assistant("first answer"));
  const secondUser = manager.appendMessage(user("second prompt"));
  const secondAssistant = manager.appendMessage(assistant("second answer"));
  const file = manager.getSessionFile();
  const original = await readFile(file, "utf8");
  return { root, manager, file, original, firstUser, firstAssistant, secondUser, secondAssistant };
}
const messages = manager => manager.getBranch().filter(e => e.type === "message").map(e => e.message);

test("fork copies only the history before the selected prompt without changing its source", async t => {
  const f = await fixture(t);
  const sourceId = f.manager.getSessionId();
  const result = forkSessionHistory(f.manager, f.file, f.secondUser);
  assert.equal(result.cancelled, false);
  assert.notEqual(result.newSessionId, sourceId);
  const childFile = await resolveSessionPath(result.newSessionId);
  const child = SessionManager.open(childFile);
  assert.equal(child.getHeader().parentSession, f.file);
  assert.equal(child.getCwd(), f.manager.getCwd());
  assert.equal(child.getLeafId(), f.firstAssistant);
  assert.deepEqual(messages(child), messages(f.manager).slice(0, 2));
  assert.deepEqual(child.getEntries(), f.manager.getBranch(f.firstAssistant));
  assert.equal(f.manager.getSessionId(), sourceId);
  assert.equal(f.manager.getLeafId(), f.secondAssistant);
  assert.equal(await readFile(f.file, "utf8"), f.original);
});

for (const settings of [true, false]) {
  test("fork before the first prompt persists an empty child, settings=" + settings, async t => {
    const f = await fixture(t, settings);
    const result = forkSessionHistory(f.manager, f.file, f.firstUser);
    const childFile = await resolveSessionPath(result.newSessionId);
    const child = SessionManager.open(childFile);
    assert.equal(child.getHeader().parentSession, f.file);
    assert.deepEqual(messages(child), []);
    assert.equal(child.getLeafId(), f.manager.getEntry(f.firstUser).parentId);
    assert.equal(await readFile(f.file, "utf8"), f.original);
  });
  test("editing the first prompt survives reopen and retains every original entry, settings=" + settings, async t => {
    const f = await fixture(t, settings);
    const ids = f.manager.getEntries().map(e => e.id);
    assert.deepEqual(navigateSessionHistory(f.manager, f.firstUser), { cancelled: false });
    const reopened = SessionManager.open(f.file);
    const marker = reopened.getEntry(reopened.getLeafId());
    assert.equal(marker.parentId, f.manager.getEntry(f.firstUser).parentId);
    assert.equal(marker.type, "custom");
    assert.equal(marker.customType, "pi-desktop:branch-navigation");
    assert.deepEqual(messages(reopened), []);
    assert.deepEqual(buildSessionContext(reopened.getEntries(), reopened.getLeafId()).messages, []);
    assert.deepEqual(reopened.getEntries().slice(0, -1).map(e => e.id), ids);
    assert.ok((await readFile(f.file, "utf8")).startsWith(f.original));
  });
}

test("editing a later prompt persists its parent and never sends metadata as context", async t => {
  const f = await fixture(t);
  const previous = messages(f.manager).slice(0, 2);
  navigateSessionHistory(f.manager, f.secondUser);
  const reopened = SessionManager.open(f.file);
  assert.equal(reopened.getEntry(reopened.getLeafId()).parentId, f.firstAssistant);
  assert.deepEqual(messages(reopened), previous);
  assert.deepEqual(buildSessionContext(reopened.getEntries(), reopened.getLeafId()).entryIds, [f.firstUser, f.firstAssistant]);
  assert.deepEqual(reopened.buildSessionContext().messages, previous);
  reopened.appendMessage(user("edited second prompt"));
  const afterSend = SessionManager.open(f.file);
  assert.equal(messages(afterSend).at(-1).content, "edited second prompt");
  assert.ok(afterSend.getEntry(f.secondAssistant), "abandoned branch is preserved");
  assert.equal(messages(afterSend).some(m => m.content === "second prompt"), false);
});

test("assistant navigation includes its target and custom-message navigation edits before it", async t => {
  const f = await fixture(t);
  navigateSessionHistory(f.manager, f.firstAssistant);
  let reopened = SessionManager.open(f.file);
  assert.equal(messages(reopened).at(-1).content[0].text, "first answer");
  const injected = reopened.appendCustomMessageEntry("injected", "editable custom text", true);
  navigateSessionHistory(reopened, injected);
  reopened = SessionManager.open(f.file);
  assert.equal(reopened.getBranch().some(e => e.id === injected), false);
  assert.ok(reopened.getEntry(injected));
});

test("invalid targets and nonpersistent forks leave history untouched", async t => {
  const f = await fixture(t);
  const files = await readdir(f.root);
  assert.throws(() => forkSessionHistory(f.manager, f.file, "missing"), /Invalid entry ID/);
  assert.throws(() => navigateSessionHistory(f.manager, "missing"), /Invalid entry ID/);
  assert.deepEqual(forkSessionHistory(SessionManager.inMemory(), undefined, "missing"), { cancelled: true });
  assert.equal(await readFile(f.file, "utf8"), f.original);
  assert.deepEqual(await readdir(f.root), files);
});
