import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createHash } from "node:crypto";
import { buildRestorePlan } from "./restore-plan.ts";
import { BACKUP_SDK_VERSION } from "./runtime.ts";
import { executeRestore, ensurePrivateDirectory } from "./transaction.ts";

async function fixture(t, archived = 36, extra = 0) {
  const home = await fs.mkdtemp(path.join(os.tmpdir(), "pi-parallel-plan-"));
  t.after(() => fs.rm(home, { recursive: true, force: true }));
  const agentDir = path.join(home, "agent"), relative = "extensions/test-tool", entries = [];
  for (let i = 0; i < archived + extra; i++) {
    const rel = `${relative}/node_modules/pkg/file-${i}.js`, target = path.join(agentDir, rel), data = `file ${i}`;
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, data);
    if (i < archived) entries.push({ path: `agent/${rel}`, relativePath: rel, rootId: "agent", resourceId: "tool", kind: "extensions", size: Buffer.byteLength(data), sha256: createHash("sha256").update(data).digest("hex") });
  }
  const manifest = { formatVersion: 2, archiveId: "fixture", appVersion: "test", sdkVersion: BACKUP_SDK_VERSION, createdAt: "2026-01-01T00:00:00.000Z", roots: [{ id: "agent", kind: "agent", label: "Agent", originalPath: "old" }], resources: [{ id: "tool", rootId: "agent", relativePath: relative, label: relative, kind: "extensions", executable: true, sensitive: false, availability: "offlineReady" }], entries, warnings: [] };
  return { agentDir, homeDir: home, manifest, mode: "merge" };
}

for (const [archived, extra] of [[36, 0], [0, 36], [18, 18]]) test(`parallel plans fingerprint archived=${archived}, extra=${extra} identically and cap open files`, async t => {
  const f = await fixture(t, archived, extra);
  const serial = await buildRestorePlan({ ...f, checkConcurrency: 1 });
  assert.equal(serial.preview.resources[0].blocked, false);
  assert.equal(serial.preview.resources[0].extraFiles.length, extra);
  for (const concurrency of [10, 16]) {
    let active = 0, peak = 0;
    const open = fs.open;
    fs.open = async function(file, ...args) {
      const handle = await open.call(this, file, ...args);
      if (String(file).startsWith(f.agentDir + path.sep)) {
        active++; peak = Math.max(peak, active);
        const close = handle.close.bind(handle);
        let counted = true;
        handle.close = async () => { try { return await close(); } finally { if (counted) { counted = false; active--; } } };
      }
      return handle;
    };
    let parallel;
    try { parallel = await buildRestorePlan({ ...f, checkConcurrency: concurrency }); }
    finally { fs.open = open; }
    assert.equal(parallel.preview.fingerprint, serial.preview.fingerprint);
    assert.deepEqual(parallel.entries, serial.entries);
    assert.ok(peak > 1, `peak ${peak}`);
    assert.ok(peak <= concurrency, `peak ${peak}, limit ${concurrency}`);
    assert.equal(active, 0);
  }
});

test("parallel plan cancellation closes all handles before rejecting", async t => {
  const f = await fixture(t), controller = new AbortController(), handles = [];
  const open = fs.open;
  fs.open = async function(file, ...args) {
    const handle = await open.call(this, file, ...args);
    if (String(file).startsWith(f.agentDir + path.sep)) {
      handles.push(handle);
      const create = handle.createReadStream.bind(handle);
      handle.createReadStream = options => {
        const stream = create(options);
        stream.once("data", () => controller.abort(new Error("cancel parallel planning")));
        return stream;
      };
    }
    return handle;
  };
  try { await assert.rejects(buildRestorePlan({ ...f, signal: controller.signal }), /cancel|abort/i); }
  finally { fs.open = open; }
  assert.ok(handles.length > 0);
  assert.ok(handles.every(handle => handle.fd === -1));
});

test("parallel plan rejects links and target-only mutations", async t => {
  const f = await fixture(t, 1, 1), extra = path.join(f.agentDir, "extensions/test-tool/node_modules/pkg/file-1.js");
  const open = fs.open;
  let changed = false;
  fs.open = async function(file, ...args) {
    if (file === extra && !changed) { changed = true; await fs.writeFile(extra, "CHANGED WHILE PLANNING"); }
    return open.call(this, file, ...args);
  };
  let plan;
  try { plan = await buildRestorePlan(f); }
  finally { fs.open = open; }
  assert.equal(changed, true);
  assert.equal(plan.preview.resources[0].blocked, true);
  assert.match(plan.preview.resources[0].warnings.join(), /changed during restore planning/);
  const link = path.join(f.agentDir, "extensions/test-tool/node_modules/link");
  await fs.symlink(path.dirname(extra), link, process.platform === "win32" ? "junction" : "dir");
  const linked = await buildRestorePlan(f);
  assert.equal(linked.preview.resources[0].blocked, true);
  assert.match(linked.preview.resources[0].warnings.join(), /Link\/reparse/);
});

test("failed resource fingerprints ignore parallel completion order and allow keeping the blocked resource", async t => {
  const f = await fixture(t, 24), failing = path.join(f.agentDir, f.manifest.entries[12].relativePath);
  const good = "auth.json", data = "NEW";
  await fs.writeFile(path.join(f.agentDir, good), "OLD");
  f.manifest.resources.push({ id: "good", rootId: "agent", relativePath: good, label: good, kind: "auth", executable: false, sensitive: true, availability: "offlineReady" });
  f.manifest.entries.push({ path: `agent/${good}`, relativePath: good, rootId: "agent", resourceId: "good", kind: "auth", size: 3, sha256: createHash("sha256").update(data).digest("hex") });
  const stageDir = path.join(f.homeDir, "stage");
  await ensurePrivateDirectory(stageDir);
  await fs.writeFile(path.join(stageDir, "24"), data);
  const open = fs.open, handles = [];
  let delay = 0;
  fs.open = async function(file, ...args) {
    if (file === failing) {
      for (let i = 0; i < delay; i++) await new Promise(resolve => setImmediate(resolve));
      throw Object.assign(new Error("fixture unreadable target"), { code: "EACCES" });
    }
    const handle = await open.call(this, file, ...args);
    handles.push(handle);
    return handle;
  };
  try {
    let fingerprint;
    for (const [concurrency, turns] of [[1, 0], [10, 0], [10, 40], [16, 4]]) {
      delay = turns;
      const plan = await buildRestorePlan({ ...f, checkConcurrency: concurrency });
      assert.equal(plan.preview.resources[0].blocked, true);
      assert.match(plan.preview.resources[0].warnings.join(), /fixture unreadable target/);
      assert.equal(plan.preview.resources[1].blocked, false);
      assert.deepEqual(plan.entries.map(entry => entry.index), [24]);
      fingerprint ??= plan.preview.fingerprint;
      assert.equal(plan.preview.fingerprint, fingerprint);
      assert.ok(handles.every(handle => handle.fd === -1));
    }
    const result = await executeRestore({ ...f, stageDir, expectedFingerprint: fingerprint, decisions: [{ resourceId: "tool", conflict: "keep", activation: "enable" }, { resourceId: "good", conflict: "replace", activation: "enable" }], configurationConsent: true });
    assert.equal(result.restored, 1);
    assert.equal(result.skipped, 24);
    assert.equal(await fs.readFile(path.join(f.agentDir, good), "utf8"), "NEW");
  } finally { fs.open = open; }
});
