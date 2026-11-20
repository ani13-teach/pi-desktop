import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, appendFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { createJiti } from "jiti";
const jiti = createJiti(import.meta.url, { alias: { "@": process.cwd() } });
const { openSessionPage } = await jiti.import("./session-page-index.ts");
const { buildSessionContext, buildBranchQuestions } = await jiti.import("./session-reader.ts");
const { SessionManager } = await import("@earendil-works/pi-coding-agent");

test("large indexed history preserves branch pages, binary attachments and refreshed offsets", t => {
  const dir = mkdtempSync(join(tmpdir(), "pi-page-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const path = join(dir, "session.jsonl");
  const timestamp = new Date().toISOString();
  const row = (id, parentId, content) => ({ type: "message", timestamp, id, parentId, message: { role: "user", content, timestamp: 1 } });
  const rows = [{ type: "session", version: 3, cwd: dir, timestamp, id: "test" }, row("a", null, "中文"),
    row("b", "a", "b".repeat(1024 * 1024)), row("c", "a", [{type:"image",data:"AQID",mimeType:"image/png"}]), row("d", "c", "last")];
  writeFileSync(path, rows.map(x => JSON.stringify(x)).join("\r\n") + "\r\n");
  const sdk = SessionManager.open(path);
  for (const [tail, leaf, before] of [[2], [1,"b"], [2,"d","d"], [2,"missing"]]) {
    const read = openSessionPage(path, tail, leaf, before);
    const options = { tail, excludeLeaf: Boolean(before) };
    assert.deepEqual(buildSessionContext(read.getEntries(), before ?? leaf, options), buildSessionContext(sdk.getEntries(), before ?? leaf, options));
  }
  const summary = openSessionPage(path, 0);
  assert.ok(summary.getEntry("b").message.content.length < 1024);
  assert.deepEqual(buildBranchQuestions(summary.getEntries(), "b"), buildBranchQuestions(sdk.getEntries(), "b"));
  appendFileSync(path, JSON.stringify(row("e", "d", "追加")));
  assert.equal(openSessionPage(path, 1).getLeafEntry().message.content, "追加");
});
