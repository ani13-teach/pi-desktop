import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { captureUndo, materializeUndo, undoPermissions } from "./undo-checkpoint.ts";
import { ARCHIVE_LIMITS, readArchive, validateManifest, writeArchive } from "./archive.ts";
import { digest, permissions, readFileState } from "./platform.ts";
import { IDENTITY_FILE } from "./snapshot-rules.ts";
import { executeRestore } from "./transaction.ts";

async function fixture(t) {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), "undo-checkpoint-"));
  t.after(() => fs.rm(base, { recursive: true, force: true }));
  const agentDir = path.join(base, "agent"), homeDir = path.join(base, "home");
  await Promise.all([agentDir, homeDir].map(p => fs.mkdir(p)));
  const roots = { agent: agentDir };
  const manifest = { formatVersion: 3, archiveId: randomUUID(), appVersion: "test", sdkVersion: "historical", createdAt: new Date().toISOString(),
    snapshot: { ruleVersion: 1, complete: true, categories: [] },
    roots: [{ id: "agent", kind: "agent", label: "Agent", originalPath: "/untrusted-original" }], resources: [], entries: [], warnings: [] };
  const plan = { preview: {}, entries: [], roots, resourceExists: {} };
  const deletions = [];
  const put = async (rel, data) => { const target = path.join(agentDir, rel); await fs.mkdir(path.dirname(target), { recursive: true }); await fs.writeFile(target, data); return target; };
  function resource(rel, kind = "prompts", extra = {}) {
    const r = { id: "resource-" + manifest.resources.length, rootId: "agent", relativePath: rel, kind, label: rel,
      stableId: randomUUID(), executable: kind === "prompts", sensitive: ["settings", "models", "auth"].includes(kind), availability: "offlineReady", ...extra };
    manifest.resources.push(r); return r;
  }
  async function mutation(r, rel = r.relativePath, options = {}) {
    const data = Buffer.from("incoming"), target = path.join(agentDir, rel);
    const entry = { path: "agent/" + rel, rootId: "agent", resourceId: r.id, relativePath: rel, kind: r.kind, size: data.length, sha256: digest(data) };
    const item = { index: manifest.entries.length, root: agentDir, target, ...await readFileState(target) };
    if (options.deletion) deletions.push({ ...item, rootId: "agent", relativePath: rel });
    else { manifest.entries.push(entry); plan.entries.push(item); }
    return item;
  }
  const capture = extra => captureUndo({ agentDir, homeDir, manifest, roots, plan, deletions, ...extra });
  return { base, agentDir, homeDir, manifest, roots, plan, deletions, put, resource, mutation, capture };
}
function schemaFixture() {
  const old = { path: "agent/prompts/unit/old.md", rootId: "agent", resourceId: "prompt", relativePath: "prompts/unit/old.md", kind: "prompts", size: 3, sha256: digest("old") };
  return { formatVersion: 2, archiveId: randomUUID(), appVersion: "test", sdkVersion: "historical", createdAt: new Date().toISOString(),
    roots: [{ id: "agent", kind: "agent", label: "Agent", originalPath: "/ignored" }],
    resources: [{ id: "prompt", rootId: "agent", relativePath: "prompts/unit", kind: "prompts", label: "Prompt", executable: true, sensitive: false, availability: "offlineReady" }],
    entries: [old], warnings: [], checkpoint: { version: 1, absent: [{ rootId: "agent", relativePath: "prompts/unit/new.md" }],
      permissions: [{ rootId: "agent", relativePath: old.relativePath, mode: 0o640, uid: 0, gid: 0 }] } };
}

test("capture retains raw malformed JSON and identity bytes through encrypted archive staging", async t => {
  const f = await fixture(t);
  const settings = Buffer.from([0xff, 0x7b, 0x00, 0x22, 0x3a]), identity = Buffer.from("{ malformed identity catalog\r\n\t");
  await f.put("settings.json", settings); await f.put(IDENTITY_FILE, identity);
  await f.mutation(f.resource("settings.json", "settings"));
  await f.mutation(f.resource(IDENTITY_FILE, "configuration", { id: "identity-catalog", stableId: undefined }));
  // Optional undefined properties are not archive fields.
  delete f.manifest.resources[1].stableId;
  const uiState = { "pi-thinking-expanded": "true", "pi-sound-enabled": "false" };
  const result = await f.capture({ uiState });
  assert.equal(result.manifest.formatVersion, 2); assert.equal(result.manifest.snapshot, undefined);
  assert.equal(result.manifest.resources.every(r => !Object.hasOwn(r, "stableId")), true);
  assert.deepEqual(result.manifest.uiState, uiState);
  assert.deepEqual(result.entries.map(e => e.data), [settings, identity]);
  assert.equal(result.entries.every(e => e.source === undefined && e.sourceFingerprint === undefined), true);
  const archivePath = path.join(f.base, "undo.pibak"), stageDir = path.join(f.base, "stage"); await fs.mkdir(stageDir);
  await writeArchive({ outputPath: archivePath, password: "checkpoint-secret", collection: result });
  assert.equal((await fs.readFile(archivePath)).includes(identity), false);
  const read = await readArchive({ archivePath, password: "checkpoint-secret", stageDir });
  try {
    assert.deepEqual(read.manifest.checkpoint, result.manifest.checkpoint);
    assert.deepEqual(await fs.readFile(path.join(stageDir, "0")), settings);
    assert.deepEqual(await fs.readFile(path.join(stageDir, "1")), identity);
    const materialized = await materializeUndo({ agentDir: f.agentDir, homeDir: f.homeDir, manifest: read.manifest });
    assert.deepEqual(materialized.deletions, []);
    const mapped = undoPermissions(read.manifest, materialized.roots);
    assert.deepEqual(Object.keys(mapped).sort(), [path.join(f.agentDir, "settings.json"), path.join(f.agentDir, IDENTITY_FILE)].sort());
    assert.deepEqual(mapped[path.join(f.agentDir, "settings.json")], {
      mode: result.manifest.checkpoint.permissions[0].mode, uid: result.manifest.checkpoint.permissions[0].uid, gid: result.manifest.checkpoint.permissions[0].gid,
      ...(result.manifest.checkpoint.permissions[0].acl ? { acl: result.manifest.checkpoint.permissions[0].acl } : {}),
    });
  } finally { read.key.fill(0); }
});

test("capture preserves machine-specific and old executable/policy bytes without portable sanitization", async t => {
  const f = await fixture(t), bytes = Buffer.from('{ "sessionDir":"LOCAL", "machineId":"M", "permissions":{}, "command":"OLD" }\r\n');
  await f.put("settings.json", bytes); await f.mutation(f.resource("settings.json", "settings"));
  const collection = await f.capture(), archivePath = path.join(f.base, "raw.pibak");
  await writeArchive({ outputPath: archivePath, password: "secret", collection });
  const read = await readArchive({ archivePath, password: "secret" });
  read.key.fill(0); assert.deepEqual(collection.entries[0].data, bytes);
  delete collection.manifest.checkpoint;
  await assert.rejects(writeArchive({ outputPath: path.join(f.base, "ordinary.pibak"), password: "secret", collection }), /self-check/);
});

test("raw session headers do not require synthetic workspace roots in undo archives", async t => {
  const f = await fixture(t), bytes = Buffer.from(JSON.stringify({ type: "session", cwd: path.join(f.base, "old-workspace") }) + "\n{damaged body");
  await f.put("sessions/old.jsonl", bytes); await f.mutation(f.resource("sessions/old.jsonl", "session"));
  const collection = await f.capture(), archivePath = path.join(f.base, "session.pibak");
  await writeArchive({ outputPath: archivePath, password: "secret", collection });
  const read = await readArchive({ archivePath, password: "secret" }); read.key.fill(0);
  assert.equal(read.manifest.roots.length, 1); assert.deepEqual(collection.entries[0].data, bytes);
});

test("absent identity is captured as absence without injecting a synthetic catalog", async t => {
  const f = await fixture(t);
  const identity = f.resource(IDENTITY_FILE, "configuration", { id: "identity-catalog" });
  await f.mutation(identity);
  const result = await f.capture();
  assert.deepEqual(result.entries, []); assert.deepEqual(result.manifest.entries, []);
  assert.deepEqual(result.manifest.checkpoint.absent, [{ rootId: "agent", relativePath: IDENTITY_FILE }]);
  assert.equal(result.manifest.resources.length, 1);
  await assert.rejects(fs.stat(path.join(f.agentDir, IDENTITY_FILE)), e => e.code === "ENOENT");
  await f.put(IDENTITY_FILE, "new identity bytes");
  const materialized = await materializeUndo({ agentDir: f.agentDir, manifest: result.manifest });
  assert.equal(materialized.deletions.length, 1); assert.equal(materialized.deletions[0].target, path.join(f.agentDir, IDENTITY_FILE));
});

test("capture and materialize visit only the final mutation file list, never enumerate resources", async t => {
  const f = await fixture(t), r = f.resource("prompts/unit"), unused = f.resource("prompts/unused");
  await f.put("prompts/unit/old.md", "old"); await f.put("prompts/unit/delete.md", "deleted old");
  await f.put("prompts/unit/unrelated.md", "unrelated"); await f.put("prompts/unused/a.md", "untouched");
  await f.mutation(r, "prompts/unit/old.md"); await f.mutation(r, "prompts/unit/new.md");
  await f.mutation(r, "prompts/unit/delete.md", { deletion: true });
  // An archived but unselected entry must not be captured.
  f.manifest.entries.push({ path: "agent/prompts/unused/a.md", rootId: "agent", resourceId: unused.id, relativePath: "prompts/unused/a.md", kind: "prompts", size: 1, sha256: digest("x") });
  const allowed = new Set(["old.md", "delete.md"].map(name => path.join(f.agentDir, "prompts/unit", name)));
  const open = fs.open.bind(fs);
  const noWalk = t.mock.method(fs, "readdir", () => { throw new Error("No directory enumeration allowed"); });
  const opened = [];
  const guard = t.mock.method(fs, "open", async (file, ...args) => { assert.ok(allowed.has(file), "unexpected file read: " + file); opened.push(file); return open(file, ...args); });
  const progress = [];
  const result = await f.capture({ progress: p => progress.push(p) });
  assert.equal(result.entries.length, 2); assert.equal(result.manifest.resources.length, 1);
  assert.equal(result.manifest.resources[0].id, r.id);
  assert.deepEqual(result.entries.map(e => e.data.toString()), ["old", "deleted old"]);
  assert.equal(opened.length, 2); assert.deepEqual(progress.map(p => p.completed), [0, 1, 2, 3]);
  guard.mock.restore(); noWalk.mock.restore();
  await f.put("prompts/unit/new.md", "new target");
  const visited = [];
  const guardUndo = t.mock.method(fs, "open", async (file, ...args) => { visited.push(file); assert.equal(file, path.join(f.agentDir, "prompts/unit/new.md")); return open(file, ...args); });
  const noWalkUndo = t.mock.method(fs, "readdir", () => { throw new Error("No directory enumeration allowed"); });
  const materialized = await materializeUndo({ agentDir: f.agentDir, manifest: result.manifest });
  assert.equal(materialized.deletions.length, 1); assert.equal(visited.length, 1);
  guardUndo.mock.restore(); noWalkUndo.mock.restore();
  assert.equal(await fs.readFile(path.join(f.agentDir, "prompts/unit/unrelated.md"), "utf8"), "unrelated");
});

test("absent paths that remain missing require no deletion or filesystem resource scan", async t => {
  const f = await fixture(t); await f.mutation(f.resource("prompts/missing"), "prompts/missing/deep/file.md");
  const result = await f.capture();
  const noWalk = t.mock.method(fs, "readdir", () => { throw new Error("unexpected enumeration"); });
  assert.deepEqual((await materializeUndo({ agentDir: f.agentDir, manifest: result.manifest })).deletions, []);
  noWalk.mock.restore();
});

for (const kind of ["directory", "symlink", "parent-link"]) test(`materialize refuses absent target ${kind}`, async t => {
  const f = await fixture(t); await f.mutation(f.resource("prompts/unit"), "prompts/unit/new.md");
  const result = await f.capture(), target = path.join(f.agentDir, "prompts/unit/new.md");
  if (kind === "directory") await fs.mkdir(target, { recursive: true });
  else {
    const outside = path.join(f.base, "outside"); await fs.mkdir(outside); await fs.writeFile(path.join(outside, "new.md"), "outside");
    try {
      if (kind === "parent-link") { await fs.mkdir(path.dirname(path.dirname(target)), { recursive: true }); await fs.symlink(outside, path.dirname(target), "junction"); }
      else { await fs.mkdir(path.dirname(target), { recursive: true }); await fs.symlink(path.join(outside, "new.md"), target); }
    } catch (e) { if (e.code === "EPERM") { t.skip("Symlink creation unavailable"); return; } throw e; }
  }
  await assert.rejects(materializeUndo({ agentDir: f.agentDir, manifest: result.manifest }), /regular file|parent|Reparse/i);
});

async function rollbackNewFiles(f, manifest) {
  const undo = await materializeUndo({ agentDir: f.agentDir, homeDir: f.homeDir, manifest });
  const stageDir = path.join(f.base, "undo-stage"); await fs.mkdir(stageDir);
  const resources = manifest.resources.map(r => ({ ...r, entries: 0, existing: 0, extraFiles: [], mapped: true, blocked: false, warnings: [] }));
  const result = await executeRestore({ agentDir: f.agentDir, homeDir: f.homeDir, manifest, stageDir,
    preparedPlan: { preview: { resources, roots: manifest.roots, warnings: [], fingerprint: "test" }, entries: [], roots: undo.roots, resourceExists: {} },
    decisions: resources.map(r => ({ resourceId: r.id, activation: "enable", conflict: "replace" })), configurationConsent: true,
    deletions: undo.deletions, pruneDirs: undo.pruneDirs });
  assert.equal(result.committed, true); assert.equal(result.warnings.length, 0); return undo;
}

test("capture records only missing ancestors, deduplicates them, and rollback prunes deepest first without walking", async t => {
  const f = await fixture(t), resource = f.resource("skills/saved", "skills", { executable: true });
  await f.mutation(resource, "skills/saved/deep/a.md"); await f.mutation(resource, "skills/saved/deep/b.md");
  const noWalk = t.mock.method(fs, "readdir", () => { throw new Error("No directory enumeration allowed"); });
  const collection = await f.capture();
  assert.deepEqual(collection.manifest.checkpoint.directories, ["skills/saved/deep", "skills/saved", "skills"].map(relativePath => ({ rootId: "agent", relativePath })));
  const archivePath = path.join(f.base, "directories.pibak");
  await writeArchive({ outputPath: archivePath, password: "secret", collection });
  const read = await readArchive({ archivePath, password: "secret" }); read.key.fill(0);
  assert.deepEqual(read.manifest.checkpoint.directories, collection.manifest.checkpoint.directories);
  await f.put("skills/saved/deep/a.md", "new a"); await f.put("skills/saved/deep/b.md", "new b");
  const undo = await rollbackNewFiles(f, read.manifest);
  assert.deepEqual(undo.pruneDirs.map(d => path.relative(f.agentDir, d.path).split(path.sep).join("/")), ["skills/saved/deep", "skills/saved", "skills"]);
  for (const item of undo.pruneDirs) {
    assert.equal(typeof item.identity.dev, "number"); assert.equal(typeof item.identity.ino, "number");
    await assert.rejects(fs.lstat(item.path), e => e.code === "ENOENT");
  }
  assert.equal((await fs.stat(f.agentDir)).isDirectory(), true);
  noWalk.mock.restore();
});

test("rollback preserves pre-existing empty parent directories", async t => {
  const f = await fixture(t), resource = f.resource("skills/saved", "skills", { executable: true });
  await fs.mkdir(path.join(f.agentDir, "skills/saved"), { recursive: true });
  await f.mutation(resource, "skills/saved/new.md"); const collection = await f.capture();
  assert.equal(collection.manifest.checkpoint.directories, undefined);
  await f.put("skills/saved/new.md", "new");
  const undo = await rollbackNewFiles(f, collection.manifest);
  assert.deepEqual(undo.pruneDirs, []);
  assert.equal((await fs.stat(path.join(f.agentDir, "skills/saved"))).isDirectory(), true);
  await assert.rejects(fs.lstat(path.join(f.agentDir, "skills/saved/new.md")), e => e.code === "ENOENT");
});

test("capture stops at the first existing ancestor and rollback leaves it empty", async t => {
  const f = await fixture(t), resource = f.resource("skills/saved", "skills", { executable: true });
  const parent = path.join(f.agentDir, "skills"); await fs.mkdir(parent);
  await f.mutation(resource, "skills/saved/new.md"); const collection = await f.capture();
  assert.deepEqual(collection.manifest.checkpoint.directories, [{ rootId: "agent", relativePath: "skills/saved" }]);
  await f.put("skills/saved/new.md", "new"); await rollbackNewFiles(f, collection.manifest);
  assert.equal((await fs.stat(parent)).isDirectory(), true);
  await assert.rejects(fs.lstat(path.join(parent, "saved")), e => e.code === "ENOENT");
});

test("rollback preserves unrelated files added inside newly created directories", async t => {
  const f = await fixture(t), resource = f.resource("skills/saved", "skills", { executable: true });
  await f.mutation(resource, "skills/saved/new.md"); const collection = await f.capture();
  await f.put("skills/saved/new.md", "new"); await f.put("skills/saved/unrelated.md", "keep me");
  const noWalk = t.mock.method(fs, "readdir", () => { throw new Error("No directory enumeration allowed"); });
  await rollbackNewFiles(f, collection.manifest);
  assert.equal(await fs.readFile(path.join(f.agentDir, "skills/saved/unrelated.md"), "utf8"), "keep me");
  await assert.rejects(fs.lstat(path.join(f.agentDir, "skills/saved/new.md")), e => e.code === "ENOENT");
  noWalk.mock.restore();
});

test("capture does not record ancestors for the inverse of a deletion", async t => {
  const f = await fixture(t), resource = f.resource("prompts/deleted");
  await f.put("prompts/deleted/old.md", "old"); await f.mutation(resource, "prompts/deleted/old.md", { deletion: true });
  const collection = await f.capture();
  assert.deepEqual(collection.manifest.checkpoint.absent, []);
  assert.equal(collection.manifest.checkpoint.directories, undefined);
  await fs.rm(path.join(f.agentDir, "prompts"), { recursive: true });
  const undo = await materializeUndo({ agentDir: f.agentDir, manifest: collection.manifest });
  assert.deepEqual(undo.pruneDirs, []); assert.deepEqual(undo.deletions, []);
});

for (const [kind, relativePath, directories] of [
  ["project", ".pi/prompts/unit/new.md", [".pi/prompts/unit", ".pi/prompts", ".pi"]],
  ["home", ".agents/skills/unit/new.md", [".agents/skills/unit", ".agents/skills", ".agents"]],
  ["external", "bundle/deep/new.md", ["bundle/deep", "bundle"]],
]) test(`capture records allowed ${kind} resource ancestors without recording the root`, async t => {
  const f = await fixture(t), m = schemaFixture();
  m.entries = []; m.checkpoint.permissions = []; m.checkpoint.absent = [{ rootId: kind, relativePath }];
  m.checkpoint.directories = directories.map(relativePath => ({ rootId: kind, relativePath }));
  m.roots[0] = { id: kind, kind, label: kind, originalPath: "/ignored" };
  m.resources[0] = { ...m.resources[0], rootId: kind, relativePath: directories[0] };
  validateManifest(m);
  const root = kind === "home" ? f.homeDir : path.join(f.agentDir, "backup-managed", kind, kind);
  const roots = { [kind]: root }, target = path.join(root, relativePath);
  const ordinary = structuredClone(m); delete ordinary.checkpoint;
  ordinary.entries = [{ path: `${kind}/${relativePath}`, rootId: kind, resourceId: m.resources[0].id, relativePath, size: 3, sha256: digest("new"), kind: "prompts" }];
  const plan = { preview: {}, roots, entries: [{ index: 0, root, target, ...await readFileState(target) }], resourceExists: {} };
  const captured = await captureUndo({ agentDir: f.agentDir, homeDir: f.homeDir, roots, manifest: ordinary, plan });
  assert.deepEqual(captured.manifest.checkpoint.directories, m.checkpoint.directories);
  await fs.mkdir(path.dirname(target), { recursive: true });
  const undo = await materializeUndo({ agentDir: f.agentDir, homeDir: f.homeDir, manifest: captured.manifest });
  assert.deepEqual(undo.pruneDirs.map(d => path.relative(root, d.path).split(path.sep).join("/")), directories);
  assert.equal(undo.pruneDirs.some(d => d.path === root), false);
});

test("materialize ignores missing recorded directories and old checkpoints without directory records", async t => {
  const f = await fixture(t); await f.mutation(f.resource("prompts/new"), "prompts/new/deep/file.md");
  const collection = await f.capture();
  assert.deepEqual((await materializeUndo({ agentDir: f.agentDir, manifest: collection.manifest })).pruneDirs, []);
  delete collection.manifest.checkpoint.directories;
  await f.put("prompts/new/deep/file.md", "new");
  assert.deepEqual((await materializeUndo({ agentDir: f.agentDir, manifest: collection.manifest })).pruneDirs, []);
});

test("capture refuses stale bytes, stale identity, and targets newly created since planning", async t => {
  const f = await fixture(t); const r = f.resource("settings.json", "settings");
  await f.put("settings.json", "old"); await f.mutation(r);
  await f.put("settings.json", "changed"); await assert.rejects(f.capture(), /changed/);
  const fresh = await fixture(t); await fresh.put("settings.json", "old"); await fresh.mutation(fresh.resource("settings.json", "settings"));
  await fs.rename(path.join(fresh.agentDir, "settings.json"), path.join(fresh.base, "moved")); await fresh.put("settings.json", "old");
  await assert.rejects(fresh.capture(), /changed/);
  const missing = await fixture(t); await missing.mutation(missing.resource("settings.json", "settings"));
  await missing.put("settings.json", "new"); await assert.rejects(missing.capture(), /changed/);
});

test("capture checks planned content hash even when file identity and all stat fields agree", async t => {
  const f = await fixture(t); await f.put("settings.json", "old");
  const item = await f.mutation(f.resource("settings.json", "settings"));
  item.state.hash = digest("different bytes");
  await assert.rejects(f.capture(), /changed/);
});

test("capture rejects redirected roots, escaped mutations, duplicate targets, and honours cancellation", async t => {
  const f = await fixture(t); await f.mutation(f.resource("prompts/unit"), "prompts/unit/new.md");
  await assert.rejects(f.capture({ roots: { agent: f.homeDir } }), /boundary/);
  f.plan.entries.push(f.plan.entries[0]); await assert.rejects(f.capture(), /Duplicate/); f.plan.entries.pop();
  f.deletions.push({ ...f.plan.entries[0], state: {}, rootId: "agent", relativePath: "prompts/unit/../../outside" });
  await assert.rejects(f.capture(), /path/); f.deletions.pop();
  const controller = new AbortController(); controller.abort();
  await assert.rejects(f.capture({ signal: controller.signal }), { name: "AbortError" });
  const checkpoint = await f.capture();
  await assert.rejects(materializeUndo({ agentDir: f.agentDir, manifest: checkpoint.manifest, signal: controller.signal }), { name: "AbortError" });
});

test("materialize automatically maps projects/external roots to managed space, never originalPath", async t => {
  const f = await fixture(t), m = schemaFixture();
  m.roots[0] = { id: "project", kind: "project", label: "Project", originalPath: f.homeDir };
  m.resources[0].rootId = "project"; m.resources[0].relativePath = ".pi/prompts/unit";
  m.entries[0] = { ...m.entries[0], path: "project/.pi/prompts/unit/old.md", rootId: "project", relativePath: ".pi/prompts/unit/old.md" };
  m.checkpoint.permissions[0].rootId = "project"; m.checkpoint.permissions[0].relativePath = ".pi/prompts/unit/old.md";
  m.checkpoint.absent[0] = { rootId: "project", relativePath: ".pi/prompts/unit/new.md" };
  const expected = path.join(f.agentDir, "backup-managed/project/project");
  await fs.mkdir(path.join(expected, ".pi/prompts/unit"), { recursive: true }); await fs.writeFile(path.join(expected, ".pi/prompts/unit/new.md"), "new");
  const result = await materializeUndo({ agentDir: f.agentDir, manifest: m });
  assert.equal(result.roots.project, expected); assert.equal(result.deletions[0].target, path.join(expected, ".pi/prompts/unit/new.md"));
  const external = structuredClone(m); external.roots[0].kind = "external";
  const absent = await materializeUndo({ agentDir: f.agentDir, manifest: external });
  assert.equal(absent.roots.project, path.join(f.agentDir, "backup-managed/external/project")); assert.equal(absent.deletions.length, 0);
});

test("empty mutation checkpoint retains complete old UI state including empty object", async t => {
  const f = await fixture(t), result = await f.capture({ uiState: {} });
  assert.deepEqual(result.manifest.uiState, {}); assert.deepEqual(result.manifest.resources, []); assert.deepEqual(result.manifest.roots, []);
  assert.deepEqual(result.manifest.checkpoint, { version: 1, absent: [], permissions: [] });
  validateManifest(result.manifest);
  const archivePath = path.join(f.base, "ui.pibak"); await writeArchive({ outputPath: archivePath, password: "secret", collection: result });
  const read = await readArchive({ archivePath, password: "secret" }); read.key.fill(0); assert.deepEqual(read.manifest.uiState, {});
});

async function pruneRecord(target) {
  const stat = await fs.lstat(target);
  return { path: target, identity: { dev: stat.dev, ino: stat.ino } };
}
function removedSchemaFixture() {
  const m = schemaFixture();
  m.resources = []; m.entries = []; m.checkpoint.absent = []; m.checkpoint.permissions = [];
  m.checkpoint.removedDirectories = [{ rootId: "agent", relativePath: "prompts/empty", mode: 0o750, uid: 0, gid: 0 }];
  return m;
}

test("empty-directory-only checkpoint keeps its root and permissions through archive roundtrip without creating directories", async t => {
  const f = await fixture(t), directory = path.join(f.agentDir, "prompts/empty");
  await fs.mkdir(directory, { recursive: true });
  if (process.platform !== "win32") await fs.chmod(directory, 0o750);
  const saved = await permissions(directory), collection = await f.capture({ pruneDirs: [await pruneRecord(directory)] });
  assert.deepEqual(collection.manifest.roots, f.manifest.roots);
  assert.deepEqual(collection.manifest.resources, []); assert.deepEqual(collection.entries, []);
  const expected = [{ rootId: "agent", relativePath: "prompts/empty", ...saved }];
  assert.deepEqual(collection.manifest.checkpoint.removedDirectories, expected);
  const archivePath = path.join(f.base, "empty-directories.pibak");
  await writeArchive({ outputPath: archivePath, password: "secret", collection });
  const read = await readArchive({ archivePath, password: "secret" }); read.key.fill(0);
  assert.deepEqual(read.manifest.checkpoint.removedDirectories, expected);
  await fs.rmdir(directory);
  const undo = await materializeUndo({ agentDir: f.agentDir, homeDir: f.homeDir, manifest: read.manifest });
  assert.deepEqual(undo.restoreDirectories, expected); assert.deepEqual(undo.deletions, []); assert.deepEqual(undo.pruneDirs, []);
  assert.equal(undo.roots.agent, f.agentDir);
  await assert.rejects(fs.lstat(directory), e => e.code === "ENOENT");
});

test("directory capture and materialize touch only listed directories and their ancestors, without enumeration or file opens", async t => {
  const f = await fixture(t), listed = path.join(f.agentDir, "prompts/listed/deep"), unrelated = path.join(f.agentDir, "prompts/unrelated");
  await fs.mkdir(listed, { recursive: true }); await fs.mkdir(unrelated); await fs.writeFile(path.join(unrelated, "secret"), "untouched");
  const pruneDirs = [await pruneRecord(listed), await pruneRecord(path.dirname(listed))];
  const allowed = new Set();
  for (const { path: target } of pruneDirs) for (let p = target;; p = path.dirname(p)) { allowed.add(p); if (p === path.dirname(p)) break; }
  const lstat = fs.lstat.bind(fs), visited = [];
  const guard = t.mock.method(fs, "lstat", async (target, ...args) => { assert.ok(allowed.has(target), "unlisted directory visited: " + target); visited.push(target); return lstat(target, ...args); });
  const noWalk = t.mock.method(fs, "readdir", () => { throw new Error("No directory enumeration allowed"); });
  const noOpen = t.mock.method(fs, "open", () => { throw new Error("No file reads allowed"); });
  const collection = await f.capture({ pruneDirs });
  assert.equal(collection.manifest.checkpoint.removedDirectories.length, 2);
  const before = collection.manifest.checkpoint.removedDirectories;
  assert.deepEqual((await materializeUndo({ agentDir: f.agentDir, manifest: collection.manifest })).restoreDirectories, before);
  assert.ok(visited.includes(listed)); assert.equal(visited.includes(unrelated), false);
  guard.mock.restore(); noWalk.mock.restore(); noOpen.mock.restore();
  assert.equal(await fs.readFile(path.join(unrelated, "secret"), "utf8"), "untouched");
});

test("deletion-parent directory permissions are captured alongside opaque deleted-file bytes", async t => {
  const f = await fixture(t), directory = path.join(f.agentDir, "prompts/deleted");
  await f.put("prompts/deleted/old.md", "old"); await f.mutation(f.resource("prompts/deleted"), "prompts/deleted/old.md", { deletion: true });
  const saved = await permissions(directory), collection = await f.capture({ pruneDirs: [await pruneRecord(directory)] });
  assert.equal(collection.entries[0].data.toString(), "old");
  assert.deepEqual(collection.manifest.checkpoint.removedDirectories, [{ rootId: "agent", relativePath: "prompts/deleted", ...saved }]);
  await fs.rm(directory, { recursive: true });
  assert.deepEqual((await materializeUndo({ agentDir: f.agentDir, manifest: collection.manifest })).restoreDirectories, collection.manifest.checkpoint.removedDirectories);
});

test("materialize leaves existing directory permissions and unrelated contents unchanged", async t => {
  const f = await fixture(t), directory = path.join(f.agentDir, "prompts/empty");
  await fs.mkdir(directory, { recursive: true });
  const collection = await f.capture({ pruneDirs: [await pruneRecord(directory)] });
  await fs.writeFile(path.join(directory, "new.md"), "new user content");
  if (process.platform !== "win32") await fs.chmod(directory, 0o711);
  const current = await permissions(directory);
  const undo = await materializeUndo({ agentDir: f.agentDir, manifest: collection.manifest });
  assert.deepEqual(undo.restoreDirectories, collection.manifest.checkpoint.removedDirectories);
  assert.deepEqual(await permissions(directory), current);
  assert.equal(await fs.readFile(path.join(directory, "new.md"), "utf8"), "new user content");
});

for (const [kind, relativePath] of [["home", ".agents/skills/empty"], ["project", ".pi/prompts/empty"], ["external", "bundle/empty"]])
  test(`directory-only capture accepts automatic ${kind} root without inventing a file resource`, async t => {
    const f = await fixture(t);
    f.manifest.roots = [{ id: kind, kind, label: kind, originalPath: f.base }];
    const root = kind === "home" ? f.homeDir : path.join(f.agentDir, "backup-managed", kind, kind);
    f.roots[kind] = root; delete f.roots.agent;
    if (kind === "external") f.manifest.resources = [{ id: "external-resource", rootId: kind, relativePath: "bundle", kind: "prompts", label: "External", executable: true, sensitive: false, stableId: randomUUID(), availability: "offlineReady" }];
    const directory = path.join(root, relativePath); await fs.mkdir(directory, { recursive: true });
    const collection = await f.capture({ pruneDirs: [await pruneRecord(directory)] });
    validateManifest(collection.manifest); assert.deepEqual(collection.manifest.resources, []);
    const descriptor = collection.manifest.roots[0], saved = collection.manifest.checkpoint.removedDirectories[0];
    assert.equal(descriptor.kind, kind === "external" ? "agent" : kind);
    assert.equal(saved.relativePath, kind === "external" ? "backup-managed/external/external/bundle/empty" : relativePath);
    await fs.rmdir(directory);
    const undo = await materializeUndo({ agentDir: f.agentDir, homeDir: f.homeDir, manifest: collection.manifest });
    assert.equal(path.resolve(undo.roots[saved.rootId], saved.relativePath), directory);
    assert.deepEqual(undo.restoreDirectories, [saved]);
  });

test("agent root takes priority over project/home roots for managed old empty directories", async t => {
  const f = await fixture(t);
  const projectRoot = path.join(f.agentDir, "backup-managed/project/workspace"), directory = path.join(projectRoot, ".pi/prompts/empty");
  f.manifest.roots.unshift({ id: "workspace", kind: "project", label: "Workspace", originalPath: f.base });
  f.manifest.roots.unshift({ id: "home", kind: "home", label: "Home", originalPath: f.base });
  f.roots.workspace = projectRoot; f.roots.home = f.homeDir;
  await fs.mkdir(directory, { recursive: true });
  const collection = await f.capture({ pruneDirs: [await pruneRecord(directory)] });
  assert.deepEqual(collection.manifest.roots.map(r => r.kind), ["agent"]);
  assert.equal(collection.manifest.checkpoint.removedDirectories[0].relativePath, "backup-managed/project/workspace/.pi/prompts/empty");
});

test("agent directory root takes priority when the home-managed namespace also contains it", async t => {
  const f = await fixture(t), agentDir = path.join(f.homeDir, ".agents/skills/agent"), directory = path.join(agentDir, "prompts/empty");
  f.manifest.roots.unshift({ id: "home", kind: "home", label: "Home", originalPath: "/ignored" });
  await fs.mkdir(directory, { recursive: true });
  const roots = { agent: agentDir, home: f.homeDir };
  const collection = await f.capture({ agentDir, roots, plan: { ...f.plan, roots }, pruneDirs: [await pruneRecord(directory)] });
  assert.deepEqual(collection.manifest.roots.map(r => r.kind), ["agent"]);
  assert.equal(collection.manifest.checkpoint.removedDirectories[0].relativePath, "prompts/empty");
});

for (const kind of ["stale", "missing", "file", "root", "outside", "duplicate", "redirected root", "invalid identity", "too many"])
  test(`directory capture refuses ${kind} prune target`, async t => {
    const f = await fixture(t), target = path.join(f.agentDir, "prompts/empty");
    await fs.mkdir(target, { recursive: true }); let pruneDirs = [await pruneRecord(target)], options = {};
    if (kind === "stale") pruneDirs[0].identity.ino += 1024;
    if (kind === "missing") await fs.rmdir(target);
    if (kind === "file") { await fs.rmdir(target); await fs.writeFile(target, "not a directory"); }
    if (kind === "root") pruneDirs = [await pruneRecord(f.agentDir)];
    if (kind === "outside") pruneDirs = [await pruneRecord(f.base)];
    if (kind === "duplicate") pruneDirs.push(pruneDirs[0]);
    if (kind === "redirected root") options.roots = { agent: f.homeDir };
    if (kind === "invalid identity") pruneDirs[0].identity.dev = NaN;
    if (kind === "too many") pruneDirs = Array(ARCHIVE_LIMITS.entries + 1).fill(pruneDirs[0]);
    await assert.rejects(f.capture({ ...options, pruneDirs }));
  });

for (const kind of ["file", "link", "parent link"]) test(`directory materialize refuses ${kind} without following it`, async t => {
  const f = await fixture(t), target = path.join(f.agentDir, "prompts/empty");
  await fs.mkdir(target, { recursive: true }); const collection = await f.capture({ pruneDirs: [await pruneRecord(target)] });
  await fs.rmdir(target);
  if (kind === "file") await fs.writeFile(target, "not a directory");
  else {
    const outside = path.join(f.base, "outside"); await fs.mkdir(outside);
    const link = kind === "parent link" ? path.dirname(target) : target;
    if (kind === "parent link") await fs.rmdir(link);
    try { await fs.symlink(outside, link, "junction"); }
    catch (e) { if (["EPERM", "EACCES", "ENOSYS"].includes(e.code)) { t.skip("Link creation unavailable"); return; } throw e; }
  }
  await assert.rejects(materializeUndo({ agentDir: f.agentDir, manifest: collection.manifest }), /directory|parent|Link|Reparse/);
});

for (const kind of ["link", "parent link"]) test(`directory capture refuses ${kind} in its exact prune list`, async t => {
  const f = await fixture(t), target = path.join(f.agentDir, "prompts/empty"), outside = path.join(f.base, "outside");
  await fs.mkdir(target, { recursive: true }); const record = await pruneRecord(target);
  await fs.rmdir(target); await fs.mkdir(outside);
  const link = kind === "parent link" ? path.dirname(target) : target;
  if (kind === "parent link") await fs.rmdir(link);
  try { await fs.symlink(outside, link, "junction"); }
  catch (e) { if (["EPERM", "EACCES", "ENOSYS"].includes(e.code)) { t.skip("Link creation unavailable"); return; } throw e; }
  const noWalk = t.mock.method(fs, "readdir", () => { throw new Error("No enumeration allowed"); });
  await assert.rejects(f.capture({ pruneDirs: [record] }), /directory|parent|Link|Reparse/);
  noWalk.mock.restore();
});

test("capture rejects out-of-policy prune paths before touching the filesystem", async t => {
  const f = await fixture(t), target = path.join(f.agentDir, ".backup-history");
  const noTouch = t.mock.method(fs, "lstat", () => { throw new Error("Unexpected filesystem access"); });
  await assert.rejects(f.capture({ pruneDirs: [{ path: target, identity: { dev: 1, ino: 1 } }] }), /Unsafe undo directory boundary/);
  noTouch.mock.restore();
});

for (const [kind, relativePath] of [["home", ".agents"], ["home", ".pi"], ["project", ".pi"], ["project", ".agents"]])
  test(`removed-directory schema accepts managed ${kind} container ${relativePath} without resources`, () => {
    const m = removedSchemaFixture(); m.roots[0].kind = kind;
    m.checkpoint.removedDirectories[0].relativePath = relativePath;
    validateManifest(m);
  });

const removedAttacks = [
  ["nonarray", m => { m.checkpoint.removedDirectories = {}; }],
  ["undefined", m => { m.checkpoint.removedDirectories = undefined; }],
  ["too many", m => { m.checkpoint.removedDirectories = Array(ARCHIVE_LIMITS.entries + 1).fill(m.checkpoint.removedDirectories[0]); }],
  ["unknown field", (m, d) => { d.recursive = true; }],
  ["empty/root path", (m, d) => { d.relativePath = ""; }],
  ["dot/root path", (m, d) => { d.relativePath = "."; }],
  ["traversal", (m, d) => { d.relativePath = "prompts/../outside"; }],
  ["absolute", (m, d) => { d.relativePath = "/etc"; }],
  ["drive path", (m, d) => { d.relativePath = "C:/Windows"; }],
  ["backslash", (m, d) => { d.relativePath = "prompts\\empty"; }],
  ["alternate stream", (m, d) => { d.relativePath = "prompts/empty:stream"; }],
  ["outside managed paths", (m, d) => { d.relativePath = ".backup-history/old"; }],
  ["singleton file", (m, d) => { d.relativePath = "settings.json"; }],
  ["singleton descendant", (m, d) => { d.relativePath = "settings.json/child"; }],
  ["unknown root", (m, d) => { d.rootId = "other"; }],
  ["root alias", (m, d) => { d.rootId = "AGENT"; }],
  ["ui root", m => { m.roots[0].kind = "ui"; }],
  ["duplicate", (m, d) => { m.checkpoint.removedDirectories.push({ ...d }); }],
  ["case duplicate", (m, d) => { m.checkpoint.removedDirectories.push({ ...d, relativePath: "prompts/EMPTY" }); }],
  ["case component alias", (m, d) => { m.checkpoint.removedDirectories.push({ ...d, relativePath: "PROMPTS/other" }); }],
  ["unicode component alias", (m, d) => { d.relativePath = "prompts/caf\u00e9/first"; m.checkpoint.removedDirectories.push({ ...d, relativePath: "prompts/cafe\u0301/other" }); }],
  ["bad mode", (m, d) => { d.mode = 0o1000; }],
  ["fractional mode", (m, d) => { d.mode = 1.5; }],
  ["negative uid", (m, d) => { d.uid = -1; }],
  ["overflow gid", (m, d) => { d.gid = 2 ** 32; }],
  ["string uid", (m, d) => { d.uid = "0"; }],
  ["empty ACL", (m, d) => { d.acl = ""; }],
  ["ACL control", (m, d) => { d.acl = "x\u0000y"; }],
  ["ACL type", (m, d) => { d.acl = {}; }],
  ["oversized ACL", (m, d) => { d.acl = "x".repeat(1024 * 1024 + 1); }],
];
for (const [name, attack] of removedAttacks) test(`checkpoint removed-directory schema rejects ${name}`, () => {
  const m = removedSchemaFixture(); validateManifest(m); attack(m, m.checkpoint.removedDirectories[0]);
  assert.throws(() => validateManifest(m), /Invalid backup/);
});
for (const [name, relativePath] of [["old entry", "prompts/unit/old.md"], ["entry descendant", "prompts/unit/old.md/child"], ["absent file", "prompts/unit/new.md"]])
  test(`checkpoint removed-directory schema rejects ${name} overlap`, () => {
    const m = schemaFixture(); m.checkpoint.removedDirectories = [{ ...m.checkpoint.permissions[0], relativePath }];
    assert.throws(() => validateManifest(m), /Invalid backup/);
  });
test("checkpoint removed-directory schema forbids the same path in new and removed directories", () => {
  const m = schemaFixture();
  m.checkpoint.directories = [{ rootId: "agent", relativePath: "prompts/unit" }];
  m.checkpoint.removedDirectories = [{ ...m.checkpoint.permissions[0], relativePath: "prompts/unit" }];
  assert.throws(() => validateManifest(m), /Invalid backup/);
});

test("capture of restored empty directories survives archive roundtrip and materializes their inverse prune list", async t => {
  const f = await fixture(t), directory = path.join(f.agentDir, "prompts/empty/deep");
  await fs.mkdir(directory, { recursive: true });
  const original = await f.capture({ pruneDirs: [await pruneRecord(directory)] });
  await fs.rm(path.join(f.agentDir, "prompts"), { recursive: true });
  const undo = await materializeUndo({ agentDir: f.agentDir, manifest: original.manifest });
  const inverse = await captureUndo({ agentDir: f.agentDir, manifest: undo.manifest, roots: undo.roots,
    plan: { ...f.plan, roots: undo.roots }, restoreDirectories: undo.restoreDirectories });
  assert.deepEqual(inverse.entries, []); assert.deepEqual(inverse.manifest.resources, []);
  assert.deepEqual(inverse.manifest.roots, original.manifest.roots);
  assert.deepEqual(inverse.manifest.checkpoint.directories, ["prompts/empty/deep", "prompts/empty", "prompts"].map(relativePath => ({ rootId: "agent", relativePath })));
  const archivePath = path.join(f.base, "directory-inverse.pibak");
  await writeArchive({ outputPath: archivePath, password: "secret", collection: inverse });
  const read = await readArchive({ archivePath, password: "secret" });
  try {
    assert.deepEqual(read.manifest.checkpoint, inverse.manifest.checkpoint);
    await fs.mkdir(directory, { recursive: true });
    const replay = await materializeUndo({ agentDir: f.agentDir, manifest: read.manifest });
    assert.deepEqual(replay.pruneDirs, await Promise.all([directory, path.dirname(directory), path.dirname(path.dirname(directory))].map(pruneRecord)));
    assert.deepEqual(replay.deletions, []); assert.deepEqual(replay.restoreDirectories, []);
  } finally { read.key.fill(0); }
});

for (const kind of ["agent", "home", "project", "external"]) test(`capture restored empty directories under automatic ${kind} roots without inventing resources`, async t => {
  const f = await fixture(t), relativePath = kind === "home" ? ".agents/skills/empty" : kind === "project" ? ".pi/prompts/empty" : "prompts/empty";
  f.manifest.roots = [{ id: kind, kind, label: kind, originalPath: "/ignored" }];
  const root = kind === "agent" ? f.agentDir : kind === "home" ? f.homeDir : path.join(f.agentDir, "backup-managed", kind, kind);
  const roots = { [kind]: root };
  if (kind === "external") f.manifest.resources = [{ id: "external-file", rootId: kind, relativePath: "prompts", label: "External", kind: "prompts", stableId: randomUUID(), executable: true, sensitive: false, availability: "offlineReady" }];
  const target = path.join(root, relativePath), record = { rootId: kind, relativePath, mode: 0o750, uid: 0, gid: 0 };
  const collection = await f.capture({ roots, plan: { ...f.plan, roots }, restoreDirectories: [record] });
  validateManifest(collection.manifest);
  assert.deepEqual(collection.manifest.resources, []); assert.deepEqual(collection.entries, []);
  const descriptor = collection.manifest.roots[0];
  assert.equal(descriptor.kind, kind === "external" ? "agent" : kind);
  const expected = kind === "agent" ? ["prompts/empty", "prompts"] : kind === "home" ? [".agents/skills/empty", ".agents/skills"] : kind === "project" ? [".pi/prompts/empty", ".pi/prompts"] : ["backup-managed/external/external/prompts/empty", "backup-managed/external/external/prompts", "backup-managed/external/external", "backup-managed/external", "backup-managed"];
  assert.deepEqual(collection.manifest.checkpoint.directories, expected.map(relativePath => ({ rootId: descriptor.id, relativePath })));
  await fs.mkdir(target, { recursive: true });
  const replay = await materializeUndo({ agentDir: f.agentDir, homeDir: f.homeDir, manifest: collection.manifest });
  assert.deepEqual(replay.pruneDirs.map(d => d.path), expected.map(rel => path.join(replay.roots[descriptor.id], rel)));
  assert.equal(replay.pruneDirs.some(d => d.path === replay.roots[descriptor.id]), false);
});

test("restored directory absence shares missing ancestors with absent files and stops at an existing parent", async t => {
  const f = await fixture(t); await fs.mkdir(path.join(f.agentDir, "prompts"));
  await f.mutation(f.resource("prompts/unit"), "prompts/unit/new.md");
  const restoreDirectories = ["prompts/unit/deep", "prompts/unit"].map(relativePath => ({ rootId: "agent", relativePath, mode: 0o700, uid: 0, gid: 0 }));
  const collection = await f.capture({ restoreDirectories });
  assert.deepEqual(collection.manifest.checkpoint.directories, ["prompts/unit", "prompts/unit/deep"].map(relativePath => ({ rootId: "agent", relativePath })));
  assert.equal(collection.manifest.checkpoint.absent.length, 1);
});

test("capture restored directories does not claim existing directories or access unrelated trees", async t => {
  const f = await fixture(t), existing = path.join(f.agentDir, "prompts/existing"), target = path.join(f.agentDir, "prompts/missing/deep");
  await fs.mkdir(existing, { recursive: true }); await fs.mkdir(path.join(f.agentDir, "themes"));
  const restoreDirectories = ["prompts/existing", "prompts/missing/deep"].map(relativePath => ({ rootId: "agent", relativePath, mode: 0o700, uid: 0, gid: 0 }));
  const allowed = new Set();
  for (const target of [existing, path.join(f.agentDir, "prompts/missing/deep")]) for (let p = target;; p = path.dirname(p)) { allowed.add(p); if (p === path.dirname(p)) break; }
  const lstat = fs.lstat.bind(fs), visited = [];
  const guard = t.mock.method(fs, "lstat", async (file, ...args) => { assert.ok(allowed.has(file), "unexpected path: " + file); visited.push(file); return lstat(file, ...args); });
  const noWalk = t.mock.method(fs, "readdir", () => { throw new Error("No directory enumeration allowed"); });
  const noOpen = t.mock.method(fs, "open", () => { throw new Error("No file reads allowed"); });
  const collection = await f.capture({ restoreDirectories });
  assert.deepEqual(collection.manifest.checkpoint.directories, ["prompts/missing/deep", "prompts/missing"].map(relativePath => ({ rootId: "agent", relativePath })));
  const unchanged = await f.capture({ restoreDirectories: [restoreDirectories[0]] });
  assert.equal(unchanged.manifest.checkpoint.directories, undefined); assert.deepEqual(unchanged.manifest.roots, []);
  assert.ok(visited.includes(existing)); assert.ok(visited.includes(target));
  guard.mock.restore(); noWalk.mock.restore(); noOpen.mock.restore();
});

test("restored directories prefer the agent namespace for backup-managed paths", async t => {
  const f = await fixture(t), root = path.join(f.agentDir, "backup-managed/project/workspace");
  f.manifest.roots.unshift({ id: "workspace", kind: "project", label: "Workspace", originalPath: "/ignored" });
  f.roots.workspace = root;
  const collection = await f.capture({ restoreDirectories: [{ rootId: "workspace", relativePath: ".pi/prompts/empty", mode: 0o700, uid: 0, gid: 0 }] });
  assert.deepEqual(collection.manifest.roots.map(r => r.kind), ["agent"]);
  assert.equal(collection.manifest.checkpoint.directories[0].relativePath, "backup-managed/project/workspace/.pi/prompts/empty");
  assert.equal(collection.manifest.checkpoint.directories.at(-1).relativePath, "backup-managed");
});

for (const kind of ["file", "link", "parent link"]) test(`capture restored directories refuses ${kind} without following it`, async t => {
  const f = await fixture(t), target = path.join(f.agentDir, "prompts/empty");
  await fs.mkdir(path.dirname(target));
  if (kind === "file") await fs.writeFile(target, "not a directory");
  else {
    const outside = path.join(f.base, "outside"); await fs.mkdir(outside);
    const link = kind === "parent link" ? path.dirname(target) : target;
    if (kind === "parent link") await fs.rmdir(link);
    try { await fs.symlink(outside, link, "junction"); }
    catch (e) { if (["EPERM", "EACCES", "ENOSYS"].includes(e.code)) { t.skip("Link creation unavailable"); return; } throw e; }
  }
  const noWalk = t.mock.method(fs, "readdir", () => { throw new Error("No enumeration allowed"); });
  await assert.rejects(f.capture({ restoreDirectories: [{ rootId: "agent", relativePath: "prompts/empty", mode: 0o700, uid: 0, gid: 0 }] }), /directory|parent|Link|Reparse/);
  noWalk.mock.restore();
});

for (const kind of ["traversal", "absolute", "root", "unmanaged", "unknown root", "redirected root", "duplicate", "too many"]) test(`capture restored directories rejects ${kind}`, async t => {
  const f = await fixture(t), record = { rootId: "agent", relativePath: "prompts/empty", mode: 0o700, uid: 0, gid: 0 };
  let restoreDirectories = [record], options = {};
  if (kind === "traversal") record.relativePath = "prompts/../../outside";
  if (kind === "absolute") record.relativePath = f.base;
  if (kind === "root") record.relativePath = ".";
  if (kind === "unmanaged") record.relativePath = ".backup-history/empty";
  if (kind === "unknown root") record.rootId = "AGENT";
  if (kind === "redirected root") options.roots = { agent: f.homeDir };
  if (kind === "duplicate") restoreDirectories.push({ ...record });
  if (kind === "too many") restoreDirectories = Array(ARCHIVE_LIMITS.entries + 1).fill(record);
  const noTouch = t.mock.method(fs, "lstat", () => { throw new Error("Unexpected filesystem access"); });
  await assert.rejects(f.capture({ ...options, restoreDirectories }), /directory boundary|directory limit|Duplicate/);
  noTouch.mock.restore();
});

test("directory-only schema allows fixed managed directories without absent-file evidence", () => {
  const m = schemaFixture(); m.checkpoint.absent = [];
  m.checkpoint.directories = ["prompts", "prompts/unrelated"].map(relativePath => ({ rootId: "agent", relativePath }));
  validateManifest(m);
});

for (const kind of ["home", "project"]) for (const container of [".pi", ".agents"]) test(`cleanup ${kind} container ${container} requires absent-file or removed-directory evidence`, () => {
  const m = removedSchemaFixture(); m.roots[0].kind = kind;
  const managed = container === ".pi" ? kind === "home" ? ".pi/agent-memory/empty" : ".pi/prompts/empty" : ".agents/skills/empty";
  m.checkpoint.removedDirectories[0].relativePath = managed;
  m.checkpoint.directories = [{ rootId: "agent", relativePath: container }];
  validateManifest(m);
  delete m.checkpoint.removedDirectories;
  assert.throws(() => validateManifest(m), /Invalid backup/);
  m.checkpoint.directories.push({ rootId: "agent", relativePath: managed });
  assert.throws(() => validateManifest(m), /Invalid backup/);
});

test("old checkpoints materialize with an empty directory restoration list", async t => {
  const f = await fixture(t), collection = await f.capture();
  assert.equal(Object.hasOwn(collection.manifest.checkpoint, "removedDirectories"), false);
  assert.deepEqual((await materializeUndo({ agentDir: f.agentDir, manifest: collection.manifest })).restoreDirectories, []);
});

const attacks = [
  ["unknown checkpoint field", m => { m.checkpoint.extra = true; }],
  ["wrong version", m => { m.checkpoint.version = 2; }],
  ["string version", m => { m.checkpoint.version = "1"; }],
  ["snapshot checkpoint", m => { m.formatVersion = 3; m.snapshot = { ruleVersion: 1, complete: true, categories: [] }; }],
  ["absent not array", m => { m.checkpoint.absent = {}; }],
  ["too many absent", m => { m.checkpoint.absent = Array(ARCHIVE_LIMITS.entries).fill(m.checkpoint.absent[0]); }],
  ["traversal", m => { m.checkpoint.absent[0].relativePath = "prompts/unit/../escape"; }],
  ["absolute", m => { m.checkpoint.absent[0].relativePath = "/etc/passwd"; }],
  ["drive absolute", m => { m.checkpoint.absent[0].relativePath = "C:/Windows/win.ini"; }],
  ["backslash", m => { m.checkpoint.absent[0].relativePath = "prompts\\unit\\x"; }],
  ["alternate stream", m => { m.checkpoint.absent[0].relativePath = "prompts/unit/new.md:secret"; }],
  ["missing root", m => { m.checkpoint.absent[0].rootId = "other"; }],
  ["root case alias", m => { m.checkpoint.absent[0].rootId = "AGENT"; }],
  ["missing resource", m => { m.checkpoint.absent[0].relativePath = "prompts/other/new.md"; }],
  ["unknown absent field", m => { m.checkpoint.absent[0].resourceId = "prompt"; }],
  ["duplicate absent", m => { m.checkpoint.absent.push({ ...m.checkpoint.absent[0] }); }],
  ["entry overlap", m => { m.checkpoint.absent[0].relativePath = m.entries[0].relativePath; }],
  ["entry ancestor", m => { m.checkpoint.absent[0].relativePath = "prompts/unit"; }],
  ["entry descendant", m => { m.checkpoint.absent[0].relativePath = "prompts/unit/old.md/child"; }],
  ["absent ancestor", m => { m.checkpoint.absent.push({ rootId: "agent", relativePath: "prompts/unit/new.md/child" }); }],
  ["case alias component", m => { m.checkpoint.absent[0].relativePath = "prompts/UNIT/new.md"; }],
  ["case duplicate", m => { m.checkpoint.absent.push({ rootId: "agent", relativePath: "prompts/unit/NEW.md" }); }],
  ["unicode alias component", m => { m.checkpoint.absent = [{ rootId: "agent", relativePath: "prompts/unit/caf\u00e9/a" }, { rootId: "agent", relativePath: "prompts/unit/cafe\u0301/b" }]; }],
  ["outside agent boundary", m => { m.resources[0].relativePath = ".backup-history"; m.checkpoint.absent[0].relativePath = ".backup-history/key"; }],
  ["singleton descendants", m => { m.resources[0] = { ...m.resources[0], kind: "settings", sensitive: true, relativePath: "settings.json" }; m.entries = []; m.checkpoint.permissions = []; m.checkpoint.absent[0].relativePath = "settings.json/child"; }],
  ["directories not array", m => { m.checkpoint.directories = {}; }],
  ["directories undefined", m => { m.checkpoint.directories = undefined; }],
  ["too many directories", m => { m.checkpoint.directories = Array(ARCHIVE_LIMITS.entries + 1).fill({ rootId: "agent", relativePath: "prompts" }); }],
  ["directory unknown field", m => { m.checkpoint.directories = [{ rootId: "agent", relativePath: "prompts", extra: true }]; }],
  ["directory empty root path", m => { m.checkpoint.directories = [{ rootId: "agent", relativePath: "" }]; }],
  ["directory dot root path", m => { m.checkpoint.directories = [{ rootId: "agent", relativePath: "." }]; }],
  ["directory traversal", m => { m.checkpoint.directories = [{ rootId: "agent", relativePath: "prompts/../outside" }]; }],
  ["directory absolute", m => { m.checkpoint.directories = [{ rootId: "agent", relativePath: "/prompts" }]; }],
  ["directory backslash", m => { m.checkpoint.directories = [{ rootId: "agent", relativePath: "prompts\\unit" }]; }],
  ["directory missing root", m => { m.checkpoint.directories = [{ rootId: "other", relativePath: "prompts" }]; }],
  ["directory root alias", m => { m.checkpoint.directories = [{ rootId: "AGENT", relativePath: "prompts" }]; }],
  ["directory case alias", m => { m.checkpoint.directories = [{ rootId: "agent", relativePath: "PROMPTS" }]; }],
  ["directory duplicate", m => { m.checkpoint.directories = Array(2).fill({ rootId: "agent", relativePath: "prompts" }); }],
  ["directory folded duplicate", m => { m.checkpoint.directories = ["prompts", "PROMPTS"].map(relativePath => ({ rootId: "agent", relativePath })); }],
  ["directory below entry file", m => { m.checkpoint.directories = [{ rootId: "agent", relativePath: "prompts/unit/old.md/child" }]; }],
  ["directory absent file itself", m => { m.checkpoint.directories = [{ ...m.checkpoint.absent[0] }]; }],
  ["directory entry file itself", m => { m.checkpoint.directories = [{ rootId: "agent", relativePath: m.entries[0].relativePath }]; }],
  ["directory below absent file", m => { m.checkpoint.directories = [{ rootId: "agent", relativePath: "prompts/unit/new.md/child" }]; }],
  ["directory outside allowed boundary", m => { m.checkpoint.directories = [{ rootId: "agent", relativePath: ".backup-history" }]; }],
  ["missing permissions", m => { m.checkpoint.permissions = []; }],
  ["extra permissions", m => { m.checkpoint.permissions.push({ ...m.checkpoint.permissions[0] }); }],
  ["permission unknown field", m => { m.checkpoint.permissions[0].owner = "admin"; }],
  ["permission wrong root", m => { m.checkpoint.permissions[0].rootId = "other"; }],
  ["permission non-entry", m => { m.checkpoint.permissions[0].relativePath = "prompts/unit/new.md"; }],
  ["permission case alias", m => { m.checkpoint.permissions[0].relativePath = "prompts/unit/OLD.md"; }],
  ["permission traversal", m => { m.checkpoint.permissions[0].relativePath = "../outside"; }],
  ["permission invalid mode", m => { m.checkpoint.permissions[0].mode = 0o1000; }],
  ["permission negative uid", m => { m.checkpoint.permissions[0].uid = -1; }],
  ["permission overflowing gid", m => { m.checkpoint.permissions[0].gid = 2 ** 32; }],
  ["permission floating mode", m => { m.checkpoint.permissions[0].mode = 1.1; }],
  ["permission ACL wrong type", m => { m.checkpoint.permissions[0].acl = {}; }],
  ["permission ACL control", m => { m.checkpoint.permissions[0].acl = "owner\u0000admin"; }],
  ["permission ACL empty", m => { m.checkpoint.permissions[0].acl = ""; }],
  ["unreferenced resource", m => { m.resources.push({ ...m.resources[0], id: "unused", relativePath: "prompts/unused" }); }],
];
for (const [name, attack] of attacks) test(`checkpoint schema rejects ${name}`, () => {
  const m = schemaFixture(); validateManifest(m); attack(m); assert.throws(() => validateManifest(m), /Invalid backup/);
});

test("materialize requires checkpoint marker; permission records require every old file exactly once", async t => {
  const f = await fixture(t), m = schemaFixture(); delete m.checkpoint;
  await assert.rejects(materializeUndo({ agentDir: f.agentDir, manifest: m }), /checkpoint required/);
  assert.throws(() => undoPermissions(m, f.roots), /checkpoint required/);
  const duplicate = schemaFixture(); duplicate.entries.push({ ...duplicate.entries[0], path: "agent/prompts/unit/other.md", relativePath: "prompts/unit/other.md" });
  duplicate.checkpoint.permissions.push({ ...duplicate.checkpoint.permissions[0] });
  assert.throws(() => validateManifest(duplicate), /Invalid backup/);
});
