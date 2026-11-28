import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { collectBackup, restoreBackup, readArchive } from "./index.ts";
import { writeArchive } from "./archive.ts";
import { inspectRestorePlan } from "./inspect-plan.ts";
import { assertBackupSdkVersion, BACKUP_SDK_VERSION } from "./runtime.ts";
import { migrateStagedBackup } from "./sdk-migration.ts";
import { digest } from "./platform.ts";
import { SettingsManager } from "@earendil-works/pi-coding-agent";
import { checkpointPath } from "./checkpoints.ts";
import { preserveExtensionConfig } from "../../shared/backup-extension-rules.ts";

async function fixture(t) {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), "pi-sdk-migration-"));
  t.after(() => fs.rm(base, { recursive: true, force: true }));
  const source = path.join(base, "source"), homeDir = path.join(base, "home"), target = path.join(base, "target"), project = path.join(base, "project");
  await Promise.all([source, homeDir, target, project].map(dir => fs.mkdir(dir)));
  const put = async (root, rel, value) => {
    const file = path.join(root, rel); await fs.mkdir(path.dirname(file), { recursive: true }); await fs.writeFile(file, value);
  };
  return { base, source, homeDir, target, project, put, archivePath: path.join(base, "old.pibak") };
}
const expectedNotices = { cacheMisses: false, cacheWarming: true, compactionCosts: false, reasoningDrops: false };

for (const sdkVersion of ["1.5.2", "1.6.1"]) for (const mode of ["full", "merge", "decisions"]) test(`${sdkVersion} encrypted backup migrates through ${mode} restore without changing the source archive`, async t => {
  const f = await fixture(t);
  await f.put(f.source, "settings.json", JSON.stringify({ ...(sdkVersion === "1.5.2" ? { showCacheMissNotices: false, notices: { cacheWarming: true } } : { notices: expectedNotices }), customSetting: "saved" }));
  await f.put(f.source, "skills/saved/SKILL.md", "SAVED SKILL");
  await f.put(f.source, "skills/saved/settings.json", '{"showCacheMissNotices":true}');
  await f.put(f.project, ".pi/settings.json", JSON.stringify(sdkVersion === "1.5.2" ? { showCacheMissNotices: true } : { notices: { cacheMisses: true, cacheWarming: true, compactionCosts: true, reasoningDrops: true } }));
  const collection = await collectBackup({ agentDir: f.source, homeDir: f.homeDir, projectDirs: [f.project], sdkVersion });
  if (mode === "decisions") { collection.manifest.formatVersion = 2; delete collection.manifest.snapshot; }
  await writeArchive({ outputPath: f.archivePath, password: "export-password", collection });
  const original = await fs.readFile(f.archivePath);
  const localSettings = '{"localOnly":true,"notices":{"cacheMisses":true}}';
  await f.put(f.target, "settings.json", localSettings);
  const archive = await readArchive({ archivePath: f.archivePath, password: "export-password" });
  let manifest;
  try { manifest = archive.manifest; } finally { archive.key.fill(0); }
  const before = structuredClone(manifest);
  assert.ok(inspectRestorePlan({ manifest, agentDir: f.target, homeDir: f.homeDir }).fingerprint);
  assert.deepEqual(manifest, before);
  const decisions = manifest.resources.map(resource => ({ resourceId: resource.id, conflict: "replace", activation: "enable" }));
  const projectRoot = manifest.roots.find(root => root.kind === "project");
  const mappings = { [projectRoot.id]: path.join(f.target, "backup-managed", "project", projectRoot.id) };
  const result = await restoreBackup({ agentDir: f.target, homeDir: f.homeDir, archivePath: f.archivePath, password: "export-password", checkpointPassword: "checkpoint-password", configurationConsent: true, ...(mode === "decisions" ? { decisions, mappings } : { mode }) });
  assert.equal(result.committed, true);
  const settings = JSON.parse(await fs.readFile(path.join(f.target, "settings.json"), "utf8"));
  assert.equal(settings.customSetting, "saved");
  assert.equal(Object.hasOwn(settings, "showCacheMissNotices"), false);
  assert.deepEqual(settings.notices, expectedNotices);
  const sdkSettings = SettingsManager.create(f.target, f.target);
  assert.deepEqual(sdkSettings.drainErrors(), []);
  assert.deepEqual(sdkSettings.getNotices(), expectedNotices);
  const projectSettings = JSON.parse(await fs.readFile(path.join(f.target, "backup-managed", "project", projectRoot.id, ".pi/settings.json"), "utf8"));
  assert.deepEqual(projectSettings.notices, { cacheMisses: true, cacheWarming: true, compactionCosts: true, reasoningDrops: true });
  assert.deepEqual(JSON.parse(await fs.readFile(path.join(f.target, "skills/saved/settings.json"), "utf8")), { showCacheMissNotices: true });
  assert.deepEqual(await fs.readFile(f.archivePath), original);
  const unchanged = await readArchive({ archivePath: f.archivePath, password: "export-password" });
  try { assert.deepEqual(unchanged.manifest, before); } finally { unchanged.key.fill(0); }
  if (mode !== "decisions") {
    const rollback = await restoreBackup({ agentDir: f.target, homeDir: f.homeDir, archivePath: checkpointPath(f.target, result.rollbackId), password: "checkpoint-password", checkpointPassword: "checkpoint-password", mode: "full" });
    assert.equal(rollback.committed, true);
    assert.equal(await fs.readFile(path.join(f.target, "settings.json"), "utf8"), localSettings);
  }
});

test("notice fields follow restore choices while extension-owned settings retain local values", () => {
  const local = { notices: { cacheMisses: true }, showCacheMissNotices: true, extensionSetting: "local", packages: ["npm:local"], extensions: ["local.ts"] };
  const incoming = { notices: expectedNotices, extensionSetting: "incoming", packages: ["npm:incoming"], extensions: ["incoming.ts"] };
  const restored = preserveExtensionConfig(local, incoming, incoming);
  assert.deepEqual(restored.notices, expectedNotices);
  assert.equal(Object.hasOwn(restored, "showCacheMissNotices"), false);
  assert.equal(restored.extensionSetting, "local");
  assert.deepEqual(restored.packages, ["npm:local", "npm:incoming"]);
  assert.deepEqual(restored.extensions, ["local.ts", "incoming.ts"]);
});

test("only the reviewed 1.5.2 and 1.6.1 routes to 1.7.0 are accepted alongside current and historical backups", () => {
  assert.equal(BACKUP_SDK_VERSION, "1.7.0");
  for (const version of ["1.5.2", "1.6.1", "1.7.0", "historical"]) assert.doesNotThrow(() => assertBackupSdkVersion(version));
  for (const version of ["1.5.1", "1.6.0", "1.6.2", "1.7.1", "2.0.0", "999.0.0", ""]) assert.throws(() => assertBackupSdkVersion(version), /incompatible/);
});

async function staged(t, contents) {
  const f = await fixture(t), stage = path.join(f.base, "stage"); await fs.mkdir(stage);
  const data = Buffer.from(contents); await fs.writeFile(path.join(stage, "0"), data);
  const manifest = { sdkVersion: "1.5.2", roots: [{ id: "agent", kind: "agent" }], entries: [{ rootId: "agent", relativePath: "settings.json", size: data.length, sha256: digest(data) }] };
  return { stage, manifest };
}

test("1.6.1 migration updates only the manifest version and preserves settings bytes, digests and checkpoints", async t => {
  const f = await staged(t, '{ "notices": { "cacheMisses": false }, "enableInstallTelemetry": false, "customSetting": "saved" }\n');
  f.manifest.sdkVersion = "1.6.1";
  const original = structuredClone(f.manifest), bytes = await fs.readFile(path.join(f.stage, "0"));
  const migrated = await migrateStagedBackup(f.manifest, f.stage);
  assert.deepEqual(f.manifest, original);
  assert.deepEqual(migrated, { ...original, sdkVersion: "1.7.0" });
  assert.deepEqual(await fs.readFile(path.join(f.stage, "0")), bytes);
  await assert.rejects(migrateStagedBackup(f.manifest, f.stage, AbortSignal.abort()), { name: "AbortError" });
  assert.equal(await migrateStagedBackup(migrated, f.stage), migrated);
  f.manifest.checkpoint = {};
  assert.equal(await migrateStagedBackup(f.manifest, f.stage), f.manifest);
});

test("migration preserves explicit notice overrides and updates staged digests without mutating the input manifest", async t => {
  const f = await staged(t, '{"showCacheMissNotices":true,"notices":{"cacheMisses":false},"other":{"saved":1}}');
  const original = structuredClone(f.manifest);
  const migrated = await migrateStagedBackup(f.manifest, f.stage);
  assert.deepEqual(f.manifest, original); assert.equal(migrated.sdkVersion, "1.7.0");
  const bytes = await fs.readFile(path.join(f.stage, "0"));
  assert.equal(bytes.length, migrated.entries[0].size); assert.equal(digest(bytes), migrated.entries[0].sha256);
  assert.deepEqual(JSON.parse(bytes).notices, { cacheMisses: false, cacheWarming: true, compactionCosts: true, reasoningDrops: true });
  assert.deepEqual(JSON.parse(bytes).other, { saved: 1 });
  assert.equal(await migrateStagedBackup(migrated, f.stage), migrated);
});

test("changed staging files and cancelled migrations are rejected before writes", async t => {
  const f = await staged(t, '{"showCacheMissNotices":true}');
  const original = await fs.readFile(path.join(f.stage, "0"));
  await assert.rejects(migrateStagedBackup(f.manifest, f.stage, AbortSignal.abort()), { name: "AbortError" });
  assert.deepEqual(await fs.readFile(path.join(f.stage, "0")), original);
  await fs.writeFile(path.join(f.stage, "0"), "changed");
  await assert.rejects(migrateStagedBackup(f.manifest, f.stage), /changed/);
  assert.equal(await fs.readFile(path.join(f.stage, "0"), "utf8"), "changed");
});

test("invalid settings are retained for normal restore quarantine, and checkpoints stay byte-exact", async t => {
  const f = await staged(t, "{invalid");
  assert.equal((await migrateStagedBackup(f.manifest, f.stage)).sdkVersion, "1.7.0");
  assert.equal(await fs.readFile(path.join(f.stage, "0"), "utf8"), "{invalid");
  f.manifest.checkpoint = {};
  assert.equal(await migrateStagedBackup(f.manifest, f.stage), f.manifest);
});
