import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { createBackup, readArchive, restoreBackup, checkpointPath } from "../lib/backup/index.ts";
import { withBackupTiming } from "../lib/backup/timing.ts";

const counts = process.argv.slice(2).map(Number);
if (!counts.length) counts.push(10, 100);
if (counts.some(count => !Number.isInteger(count) || count < 1 || count > 1000)) throw new Error("File count must be between 1 and 1000");
const base = await fs.mkdtemp(path.join(os.tmpdir(), "pi-backup-benchmark-"));
const password = "synthetic-benchmark-only", checkpointPassword = "synthetic-device-key";
try {
  for (const [index, count] of counts.entries()) {
    const root = path.join(base, String(index)), agentDir = path.join(root, "source"), homeDir = path.join(root, "home"), target = path.join(root, "target");
    const tool = path.join(agentDir, "extensions", "bench"), outputPath = path.join(root, "fixture.pibak");
    const content = "export const value = 1;\n".repeat(20);
    await fs.mkdir(tool, { recursive: true }); await fs.mkdir(homeDir); await fs.mkdir(target);
    await Promise.all(Array.from({ length: count }, (_, i) => fs.writeFile(path.join(tool, "file-" + i + ".ts"), content)));
    let exportTiming, restoreTiming;
    await withBackupTiming(() => createBackup({ agentDir, homeDir, outputPath, password }), report => { exportTiming = report; });
    const unlockStart = performance.now();
    const archive = await readArchive({ archivePath: outputPath, password });
    const unlockMs = Math.round(performance.now() - unlockStart);
    let result;
    try {
      result = await withBackupTiming(() => restoreBackup({
        agentDir: target, homeDir, archivePath: outputPath, key: archive.key, archiveHash: archive.archiveHash,
        mode: "full", checkpointPassword,
      }), report => { restoreTiming = report; });
    } finally { archive.key.fill(0); }
    assert.equal(result.committed, true);
    for (let i = 0; i < count; i++) assert.equal(await fs.readFile(path.join(target, "extensions", "bench", "file-" + i + ".ts"), "utf8"), content);
    const checkpoint = await readArchive({ archivePath: checkpointPath(target, result.rollbackId), password: checkpointPassword });
    checkpoint.key.fill(0);
    console.log(JSON.stringify({ files: count, sourceBytes: count * Buffer.byteLength(content), unlockMs, export: exportTiming, restore: restoreTiming }));
  }
} finally { await fs.rm(base, { recursive: true, force: true }); }
