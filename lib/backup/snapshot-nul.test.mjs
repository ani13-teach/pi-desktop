import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createBackup, restoreBackup, readArchive } from "./index.ts";
import { checkpointPath } from "./checkpoints.ts";
import { validateManifest } from "./archive.ts";

const diagnostic = Buffer.from("d0c5cfa23a20d3c3cce1b9a9b5c4c4a3cabdcedeb7a8d5d2b5bdcec4bcfea1a30d0a", "hex");
async function fixture(t) {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), "snapshot-nul-"));
  t.after(() => fs.rm(base, {recursive: true, force: true}));
  const agentDir = path.join(base, "agent"), homeDir = path.join(base, "home"), outputPath = path.join(base, "source.pibak");
  await fs.mkdir(agentDir); await fs.mkdir(homeDir);
  return {base, agentDir, homeDir, outputPath, password: "export-password"};
}
async function put(root, relative, data) {
  const file = path.join(root, relative); await fs.mkdir(path.dirname(file), {recursive: true}); await fs.writeFile(file, data); return file;
}
async function archiveManifest(archivePath, password) {
  const archive = await readArchive({archivePath, password});
  try { return archive.manifest; } finally { archive.key.fill(0); }
}
function noNulPaths(manifest) {
  for (const item of [...manifest.entries, ...manifest.resources, ...(manifest.checkpoint?.absent ?? []), ...(manifest.checkpoint?.permissions ?? []), ...(manifest.checkpoint?.removedDirectories ?? []), ...(manifest.checkpoint?.directories ?? [])])
    assert.ok(!item.relativePath?.split("/").some(part => /^nul$/i.test(part)), item.relativePath);
}
for (const mode of ["full", "merge"]) test(`same-machine ${mode} preserves NUL ancestors and reversible NUL-free checkpoint`, async t => {
  const f = await fixture(t), relative = "skills/subagent.disabled/retired/nested/NUL";
  const nul = await put(f.agentDir, relative, diagnostic);
  await put(f.agentDir, "skills/subagent.disabled/index.ts", "ARCHIVED");
  await createBackup(f);
  const exported = await archiveManifest(f.outputPath, f.password);
  noNulPaths(exported);
  assert.ok(exported.warnings.some(warning => warning.includes("Excluded generated command output: " + relative)));
  assert.deepEqual(await fs.readFile(nul), diagnostic);
  const originalStat = await fs.lstat(nul);
  const extra = await put(f.agentDir, "skills/subagent.disabled/retired/nested/old.txt", "UNDO-EXTRA");
  await put(f.agentDir, "skills/subagent.disabled/index.ts", "UNDO-BODY");
  const onlyRelative = "skills/local-only/deep/NUL", onlyNul = await put(f.agentDir, onlyRelative, diagnostic);
  const result = await restoreBackup({agentDir: f.agentDir, homeDir: f.homeDir, archivePath: f.outputPath, password: f.password, mode, checkpointPassword: "checkpoint"});
  assert.equal(result.committed, true);
  assert.equal(await fs.readFile(path.join(f.agentDir, "skills/subagent.disabled/index.ts"), "utf8"), "ARCHIVED");
  await assert.rejects(fs.lstat(extra), {code: "ENOENT"});
  assert.ok(result.warnings.some(warning => warning.includes("Preserved generated command output: " + relative) && warning.includes("WHERE")));
  if (mode === "full") assert.ok(result.warnings.some(warning => warning.includes(onlyRelative)));
  for (const file of [nul, onlyNul]) {
    assert.deepEqual(await fs.readFile(file), diagnostic);
    for (let parent = path.dirname(file); parent !== f.agentDir; parent = path.dirname(parent)) assert.equal((await fs.lstat(parent)).isDirectory(), true);
  }
  const unchanged = await fs.lstat(nul);
  for (const key of ["dev", "ino", "size", "mtimeMs", "ctimeMs"]) assert.equal(unchanged[key], originalStat[key], key);
  const undoPath = checkpointPath(f.agentDir, result.rollbackId), undo = await archiveManifest(undoPath, "checkpoint");
  noNulPaths(undo); validateManifest(undo);
  const preservedAncestors = [relative, onlyRelative].flatMap(rel => { const parts = rel.split("/"); return parts.slice(0, -1).map((_, i) => parts.slice(0, i + 1).join("/")); });
  assert.ok(!(undo.checkpoint.removedDirectories ?? []).some(item => preservedAncestors.includes(item.relativePath)));
  const rolledBack = await restoreBackup({agentDir: f.agentDir, homeDir: f.homeDir, archivePath: undoPath, password: "checkpoint", checkpointPassword: "next-checkpoint", mode: "full"});
  assert.equal(rolledBack.committed, true);
  assert.equal(await fs.readFile(extra, "utf8"), "UNDO-EXTRA");
  assert.equal(await fs.readFile(path.join(f.agentDir, "skills/subagent.disabled/index.ts"), "utf8"), "UNDO-BODY");
  assert.deepEqual(await fs.readFile(nul), diagnostic); assert.deepEqual(await fs.readFile(onlyNul), diagnostic);
});
test("replacing a skipped NUL in beforeCommit is detected before any restore mutation", async t => {
  const f = await fixture(t), nul = await put(f.agentDir, "skills/tool/NUL", diagnostic);
  const body = await put(f.agentDir, "skills/tool/index.ts", "ARCHIVED"); await createBackup(f);
  await fs.writeFile(body, "LOCAL");
  await assert.rejects(restoreBackup({agentDir: f.agentDir, homeDir: f.homeDir, archivePath: f.outputPath, password: f.password, checkpointPassword: "checkpoint", mode: "full", beforeCommit: async () => { await fs.writeFile(nul, "meaningful replacement"); }}), /Preserved command output changed/);
  assert.equal(await fs.readFile(body, "utf8"), "LOCAL"); assert.equal(await fs.readFile(nul, "utf8"), "meaningful replacement");
});
