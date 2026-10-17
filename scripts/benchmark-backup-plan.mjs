import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createHash } from "node:crypto";
import { performance } from "node:perf_hooks";
import { buildRestorePlan } from "../lib/backup/restore-plan.ts";
import { BACKUP_SDK_VERSION } from "../lib/backup/runtime.ts";

const count = Number(process.argv[2] ?? 256);
if (!Number.isSafeInteger(count) || count < 1 || count > 10000) throw new Error("File count must be 1..10000");
const home = await fs.mkdtemp(path.join(os.tmpdir(), "pi-backup-plan-bench-"));
try {
  const agentDir = path.join(home, "agent"), relative = "extensions/benchmark";
  const resources = [{ id: "tool", rootId: "agent", relativePath: relative, label: relative, kind: "extensions", executable: true, sensitive: false, availability: "offlineReady" }];
  const entries = [];
  const data = Buffer.alloc(4096, "x"), sha256 = createHash("sha256").update(data).digest("hex");
  for (let i = 0; i < count; i++) {
    const rel = `${relative}/node_modules/package-${Math.floor(i / 32)}/file-${i}.js`;
    const file = path.join(agentDir, rel);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, data);
    entries.push({ path: `agent/${rel}`, relativePath: rel, rootId: "agent", resourceId: "tool", kind: "extensions", size: data.length, sha256 });
  }
  const manifest = { formatVersion: 2, archiveId: "benchmark", appVersion: "test", sdkVersion: BACKUP_SDK_VERSION, createdAt: "2026-01-01T00:00:00.000Z", roots: [{ id: "agent", kind: "agent", label: "Agent", originalPath: "old" }], resources, entries, warnings: [] };
  const options = { agentDir, homeDir: home, manifest, mode: "merge" };
  // Warm the system worker and filesystem before comparing concurrency levels.
  await buildRestorePlan({ ...options, checkConcurrency: 1 });
  let fingerprint;
  for (const concurrency of [1, 10, 16]) {
    const started = performance.now();
    const plan = await buildRestorePlan({ ...options, checkConcurrency: concurrency });
    const milliseconds = Math.round(performance.now() - started);
    assert.equal(plan.preview.resources[0].blocked, false, plan.preview.resources[0].warnings.join());
    assert.equal(plan.entries.length, count);
    assert.equal(plan.preview.resources[0].existing, count);
    fingerprint ??= plan.preview.fingerprint;
    assert.equal(plan.preview.fingerprint, fingerprint);
    console.log(JSON.stringify({ files: count, concurrency, milliseconds }));
  }
} finally {
  await fs.rm(home, { recursive: true, force: true });
}
