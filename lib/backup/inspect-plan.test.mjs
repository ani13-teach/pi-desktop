import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { inspectRestorePlan } from "./inspect-plan.ts";
import { BACKUP_SDK_VERSION } from "./runtime.ts";
import { IDENTITY_FILE, SNAPSHOT_CATEGORIES } from "./snapshot-rules.ts";

function manifest() {
  return {
    formatVersion: 2, archiveId: "fixture", appVersion: "test", sdkVersion: BACKUP_SDK_VERSION, createdAt: "2026-01-01T00:00:00.000Z",
    roots: [
      { id: "agent", kind: "agent", label: "Agent", originalPath: "Z:/foreign-agent" },
      { id: "home", kind: "home", label: "Home", originalPath: "Z:/foreign-home" },
      { id: "project", kind: "project", label: "Project", originalPath: "Z:/foreign-project" },
      { id: "external", kind: "external", label: "External", originalPath: "Z:/foreign-tool" },
    ],
    resources: [
      { id: "settings", rootId: "agent", relativePath: "settings.json", label: "Settings", kind: "settings", executable: false, sensitive: true, availability: "offlineReady" },
      { id: "skill", rootId: "project", relativePath: ".pi/skills/saved", label: "Skill", kind: "skills", executable: true, sensitive: false, availability: "offlineReady" },
      { id: "tool", rootId: "external", relativePath: "tool", label: "Tool", kind: "extensions", executable: true, sensitive: false, availability: "requiresReinstall", source: "foreign package" },
      { id: "package", rootId: "agent", relativePath: "extensions/package", label: "Package", kind: "package", executable: true, sensitive: false, availability: "unresolved" },
    ],
    entries: [{ path: "agent/settings.json", rootId: "agent", resourceId: "settings", relativePath: "settings.json", size: 2, sha256: "a".repeat(64), kind: "settings" }],
    warnings: ["Archived warning"], uiState: { "pi-theme": "dark" },
  };
}
const agentDir = path.resolve("inspect-target"), homeDir = path.resolve("inspect-home");

test("v2 preview automatically maps logical roots without touching any filesystem", t => {
  const input = manifest(), before = structuredClone(input);
  const calls = [];
  for (const name of ["open", "readFile", "readdir", "stat", "lstat", "access", "realpath"])
    t.mock.method(fs, name, (...args) => { calls.push([name, args[0]]); throw new Error(`Unexpected filesystem call: ${name}`); });
  const preview = inspectRestorePlan({ manifest: input, agentDir, homeDir });
  assert.deepEqual(calls, []);
  assert.deepEqual(input, before);
  assert.equal(preview.roots.find(r => r.id === "agent").originalPath, agentDir);
  assert.equal(preview.roots.find(r => r.id === "home").originalPath, homeDir);
  assert.equal(preview.roots.find(r => r.id === "project").originalPath, path.join(agentDir, "backup-managed", "project", "project"));
  assert.equal(preview.roots.find(r => r.id === "external").originalPath, path.join(agentDir, "backup-managed", "external", "external"));
  assert.ok(preview.resources.every(r => r.mapped && !r.blocked && r.existing === 0 && r.extraFiles.length === 0));
  assert.equal(preview.resources[0].entries, 1);
  assert.equal(preview.resources.at(-1).kind, "ui");
  assert.equal(preview.resources.at(-1).entries, 1);
  assert.equal(preview.resources.find(r => r.id === "tool").source, undefined);
  assert.match(preview.resources.find(r => r.id === "tool").warnings.join(), /requiresReinstall/);
  assert.deepEqual(preview.summary, { createdAt: input.createdAt, kinds: { settings: 1, skills: 1, extensions: 1 }, total: 3, complete: false });
  assert.deepEqual(preview.warnings, input.warnings);
});

test("fingerprint binds only the manifest and resolved mappings, never local files or a restore mode", async t => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), "pi-inspect-plan-"));
  t.after(() => fs.rm(base, { recursive: true, force: true }));
  const options = { manifest: manifest(), agentDir: path.join(base, "agent"), homeDir: path.join(base, "home") };
  const first = inspectRestorePlan(options);
  await fs.mkdir(options.agentDir);
  await fs.writeFile(path.join(options.agentDir, "settings.json"), "LOCAL CONTENT");
  await fs.mkdir(path.join(options.agentDir, "extensions", "node_modules"), { recursive: true });
  assert.deepEqual(inspectRestorePlan(options), first);
  assert.equal(inspectRestorePlan({ ...options, mode: "full" }).fingerprint, first.fingerprint);
  assert.equal(inspectRestorePlan({ ...options, mode: "merge" }).fingerprint, first.fingerprint);
  assert.equal(inspectRestorePlan({ ...options, mappings: { agent: options.agentDir, ignored: base } }).fingerprint, first.fingerprint);
  const mapped = inspectRestorePlan({ ...options, mappings: { project: base } });
  assert.equal(mapped.roots.find(r => r.id === "project").originalPath, base);
  assert.notEqual(mapped.fingerprint, first.fingerprint);
  assert.notEqual(inspectRestorePlan({ ...options, homeDir: base }).fingerprint, first.fingerprint);
  const changed = structuredClone(options.manifest); changed.entries[0].sha256 = "b".repeat(64);
  assert.notEqual(inspectRestorePlan({ ...options, manifest: changed }).fingerprint, first.fingerprint);
  assert.throws(() => inspectRestorePlan({ ...options, mappings: { project: "relative-target" } }), /absolute/);
});

test("snapshot counts and complete status come exclusively from the validated archive", () => {
  const input = manifest(); input.formatVersion = 3;
  input.snapshot = { ruleVersion: 1, complete: true, categories: [...SNAPSHOT_CATEGORIES], counts: { models: 7, skills: 4, ui: 1 } };
  input.resources = [{ id: "identity-catalog", rootId: "agent", relativePath: IDENTITY_FILE, label: "Identities", kind: "settings", executable: false, sensitive: false, availability: "offlineReady" }];
  input.entries = [{ path: `agent/${IDENTITY_FILE}`, rootId: "agent", resourceId: "identity-catalog", relativePath: IDENTITY_FILE, size: 2, sha256: "a".repeat(64), kind: "settings" }];
  input.roots = input.roots.filter(r => ["agent", "home"].includes(r.kind));
  input.uiState = {};
  const preview = inspectRestorePlan({ manifest: input, agentDir, homeDir });
  assert.deepEqual(preview.summary, { createdAt: input.createdAt, kinds: input.snapshot.counts, total: 12, complete: true });
  assert.ok(preview.resources.some(r => r.kind === "ui" && r.entries === 0));
});

test("archive boundary and SDK validation run before returning a preview", () => {
  const options = { manifest: manifest(), agentDir, homeDir };
  const invalid = structuredClone(options.manifest); invalid.entries[0].relativePath = "../outside";
  assert.throws(() => inspectRestorePlan({ ...options, manifest: invalid }));
  const incompatible = structuredClone(options.manifest); incompatible.sdkVersion = "incompatible-sdk";
  assert.throws(() => inspectRestorePlan({ ...options, manifest: incompatible }), /SDK version/);
  incompatible.sdkVersion = "historical";
  assert.ok(inspectRestorePlan({ ...options, manifest: incompatible }).fingerprint);
});
