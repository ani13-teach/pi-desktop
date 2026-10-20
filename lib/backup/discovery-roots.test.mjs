import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {collectBackup, createBackup, inspectBackup, restoreBackup} from "./index.ts";
import {validateManifest} from "./archive.ts";
import {checkpointPath, listCheckpoints} from "./checkpoints.ts";
import {IDENTITY_FILE, MANAGED_DIR} from "./snapshot-rules.ts";

async function fixture(t) {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), "pi-backup-roots-"));
  t.after(() => fs.rm(base, {recursive: true, force: true}));
  const source = path.join(base, "source"), target = path.join(base, "target"), homeDir = path.join(base, "home");
  await Promise.all([source, target, homeDir].map(p => fs.mkdir(p)));
  const archivePath = path.join(base, "source.pibak"), password = "synthetic-export-password";
  return {base, source, target, homeDir, archivePath, password};
}
async function put(base, rel, content) {
  const file = path.join(base, rel);
  await fs.mkdir(path.dirname(file), {recursive: true});
  await fs.writeFile(file, content);
  return file;
}
function uniqueRoots(manifest) {
  assert.equal(new Set(manifest.roots.map(r => r.id)).size, manifest.roots.length, "root IDs must be unique");
  const actual = manifest.roots.filter(r => r.originalPath).map(r => r.kind + ":" + r.originalPath +
    (r.kind === "external" ? ":" + manifest.resources.find(resource => resource.rootId === r.id)?.relativePath : ""));
  assert.equal(new Set(actual).size, actual.length, "a physical root must not depend on its display label");
  validateManifest(manifest);
}

test("imported absolute local packages survive recollection, re-export and restorable checkpoints", async t => {
  const f = await fixture(t), pkg = path.join(f.base, "external", "pkg");
  await put(pkg, "package.json", JSON.stringify({name: "synthetic-local-tool", version: "1.0.0", pi: {extensions: ["index.js"]}}));
  await put(pkg, "index.js", "// ORIGINAL LOCAL PACKAGE");
  await put(f.source, "settings.json", JSON.stringify({packages: [pkg]}));
  await createBackup({agentDir: f.source, homeDir: f.homeDir, outputPath: f.archivePath, password: f.password});
  const exported = await inspectBackup({archivePath: f.archivePath, password: f.password});
  const external = exported.manifest.roots.find(r => r.kind === "external" && r.originalPath === path.dirname(pkg));
  assert.ok(external);
  const restore = extra => restoreBackup({agentDir: f.target, homeDir: f.homeDir, archivePath: f.archivePath,
    password: f.password, mode: "full", checkpointPassword: "synthetic-checkpoint-password", ...extra});
  assert.equal((await restore()).committed, true);
  const imported = path.join(f.target, MANAGED_DIR, "external", external.id, "pkg");
  assert.deepEqual(JSON.parse(await fs.readFile(path.join(f.target, "settings.json"), "utf8")).packages, [imported]);
  assert.equal(await fs.readFile(path.join(imported, "index.js"), "utf8"), "// ORIGINAL LOCAL PACKAGE");
  const originalCatalog = JSON.parse(await fs.readFile(path.join(f.target, IDENTITY_FILE), "utf8"));
  assert.ok(originalCatalog.items.some(i => i.path === imported && i.rootId === external.id));

  const collected = await collectBackup({agentDir: f.target, homeDir: f.homeDir});
  assert.deepEqual(collected.preview.blockers, []);
  uniqueRoots(collected.manifest);
  const resource = collected.manifest.resources.find(r => r.kind === "extensions" && r.relativePath === "pkg");
  assert.ok(resource);
  assert.equal(collected.manifest.roots.find(r => r.id === resource.rootId).originalPath, path.dirname(imported));
  const recollectedCatalog = JSON.parse(collected.entries.find(e => e.relativePath === IDENTITY_FILE).data.toString());
  assert.equal(recollectedCatalog.items.find(i => i.path === imported).rootId, resource.rootId);

  const reexport = path.join(f.base, "reexport.pibak");
  await createBackup({agentDir: f.target, homeDir: f.homeDir, outputPath: reexport, password: f.password});
  uniqueRoots((await inspectBackup({archivePath: reexport, password: f.password})).manifest);
  await put(imported, "index.js", "// CHANGED BEFORE RESTORE");
  const beforeRestoreSettings = Buffer.from(JSON.stringify({packages: [imported], theme: "before-checkpoint"}) + "\n");
  await put(f.target, "settings.json", beforeRestoreSettings);
  const restored = await restore();
  assert.equal(restored.committed, true);
  assert.equal(await fs.readFile(path.join(imported, "index.js"), "utf8"), "// CHANGED BEFORE RESTORE");
  const checkpoint = checkpointPath(f.target, restored.rollbackId);
  assert.ok((await listCheckpoints({agentDir: f.target})).some(c => c.id === restored.rollbackId));
  const saved = await inspectBackup({archivePath: checkpoint, password: "synthetic-checkpoint-password"});
  uniqueRoots(saved.manifest);
  assert.ok(saved.manifest.entries.some(e => e.relativePath === "settings.json"));
  await put(f.target, "settings.json", JSON.stringify({packages: [], theme: "changed-after-checkpoint"}));
  assert.equal((await restore({archivePath: checkpoint, password: "synthetic-checkpoint-password"})).committed, true);
  assert.deepEqual(await fs.readFile(path.join(f.target, "settings.json")), beforeRestoreSettings);
  const rolledBack = JSON.parse(await fs.readFile(path.join(f.target, "settings.json"), "utf8")).packages[0];
  assert.equal(await fs.readFile(path.join(rolledBack, "index.js"), "utf8"), "// CHANGED BEFORE RESTORE");
});

test("external sibling boundaries and metadata roots stay distinct", async t => {
  const f = await fixture(t), parent = path.join(f.base, "packages");
  for (const name of ["first", "second"]) {
    await put(parent, name + "/package.json", JSON.stringify({name, version: "1.0.0"}));
    await put(f.source, "npm/node_modules/" + name + "/package.json", JSON.stringify({name, version: "1.0.0"}));
  }
  await put(f.source, "settings.json", JSON.stringify({packages: [path.join(parent, "first"), path.join(parent, "second"), "npm:first@1.0.0", "npm:second@1.0.0"]}));
  const collected = await collectBackup({agentDir: f.source, homeDir: f.homeDir});
  assert.deepEqual(collected.preview.blockers, []);
  uniqueRoots(collected.manifest);
  const physical = collected.manifest.roots.filter(r => r.kind === "external" && r.originalPath === parent);
  assert.equal(physical.length, 2);
  for (const root of physical) assert.equal(collected.manifest.resources.filter(r => r.rootId === root.id).length, 1);
  const metadata = collected.manifest.resources.filter(r => r.kind === "package");
  assert.equal(metadata.length, 2);
  assert.equal(new Set(metadata.map(r => r.rootId)).size, 2);
  await createBackup({agentDir: f.source, homeDir: f.homeDir, outputPath: f.archivePath, password: f.password});
  uniqueRoots((await inspectBackup({archivePath: f.archivePath, password: f.password})).manifest);
});

for (const caseAlias of [false, true]) test(`conflicting imported root IDs cannot represent different paths (${caseAlias ? "case alias" : "exact ID"})`, async t => {
  const f = await fixture(t), snapshots = [];
  for (const name of ["first", "second"]) {
    const tool = path.join(f.base, name, "tool");
    await put(tool, "index.js", "// " + name);
    snapshots.push({path: tool, kind: "extensions"});
  }
  await createBackup({agentDir: f.source, homeDir: f.homeDir, outputPath: f.archivePath, password: f.password, resourceSnapshot: snapshots});
  assert.equal((await restoreBackup({agentDir: f.target, homeDir: f.homeDir, archivePath: f.archivePath,
    password: f.password, mode: "full", checkpointPassword: "synthetic-checkpoint-password"})).committed, true);
  const file = path.join(f.target, IDENTITY_FILE), catalog = JSON.parse(await fs.readFile(file, "utf8"));
  const imported = catalog.items.filter(i => i.rootKind === "external");
  assert.equal(imported.length, 2);
  assert.notEqual(imported[0].rootPath, imported[1].rootPath);
  imported[1].rootId = caseAlias ? imported[0].rootId.toUpperCase() : imported[0].rootId;
  await fs.writeFile(file, JSON.stringify(catalog));
  await assert.rejects(collectBackup({agentDir: f.target, homeDir: f.homeDir}), /Conflicting backup root ID/);
  const outputPath = path.join(f.base, "invalid.pibak");
  await assert.rejects(createBackup({agentDir: f.target, homeDir: f.homeDir, outputPath, password: f.password}), /Conflicting backup root ID/);
  await assert.rejects(fs.stat(outputPath), {code: "ENOENT"});
  assert.deepEqual(JSON.parse(await fs.readFile(file, "utf8")), catalog);
});
