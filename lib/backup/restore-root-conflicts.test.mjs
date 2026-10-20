import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { createHash } from "node:crypto";
import { createBackup, restoreBackup, readArchive } from "./index.ts";
import { checkpointPath } from "./checkpoints.ts";
import { collectRestoreState, verifyRestoreState } from "./restore-state.ts";
import { validateManifest } from "./archive.ts";
import { automaticRoot, completeSnapshot, IDENTITY_FILE } from "./snapshot-rules.ts";

const password = "fixture-export-password", checkpointPassword = "fixture-checkpoint-password";
const oldIds = ["11111111-1111-4111-8111-111111111111", "22222222-2222-4222-8222-222222222222"];
const digest = data => createHash("sha256").update(data).digest("hex");
async function put(root, relative, data) {
  const file = path.join(root, relative);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, data);
  return file;
}
async function missing(file) { await assert.rejects(fs.lstat(file), error => error.code === "ENOENT"); }
async function loadManifest(archivePath, secret = password) {
  const archive = await readArchive({ archivePath, password: secret });
  try { return archive.manifest; } finally { archive.key.fill(0); }
}
async function fixture(t, nested = false) {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), "restore-root-conflicts-"));
  t.after(() => fs.rm(base, { recursive: true, force: true }));
  const source = path.join(base, "source"), target = path.join(base, "target"), home = path.join(base, "home");
  await Promise.all([source, target, home].map(dir => fs.mkdir(dir)));
  const external = path.join(base, "external"), archivePath = path.join(base, "incoming.pibak");
  const names = ["alpha", "beta"];
  const resourceSnapshot = [];
  for (const name of names) {
    const tool = path.join(external, name);
    await put(tool, "package.json", JSON.stringify({ name, version: "1.0.0", dependencies: { runtime: "1.0.0" } }));
    await put(tool, "SKILL.md", "# Incoming skill");
    await put(tool, "src/main.js", `NEW-${name}-BODY`);
    await put(tool, "node_modules/runtime/package.json", '{"name":"runtime","version":"1.0.0","main":"index.js"}');
    await put(tool, "node_modules/runtime/index.js", `NEW-${name}-RUNTIME`);
    resourceSnapshot.push({ path: tool, kind: "skills" });
  }
  const incomingUi = { "pi-thinking-expanded": "false" };
  await createBackup({ agentDir: source, homeDir: home, outputPath: archivePath, password, resourceSnapshot, uiState: incomingUi });
  const manifest = await loadManifest(archivePath);
  assert.equal(manifest.formatVersion, 3);
  assert.equal(completeSnapshot(manifest), true);
  const tools = manifest.resources.filter(resource => manifest.roots.find(root => root.id === resource.rootId)?.kind === "external");
  assert.equal(tools.length, 2);
  assert.equal(new Set(tools.map(tool => tool.rootId)).size, 2);
  for (const tool of tools) assert.equal(manifest.resources.filter(resource => resource.rootId === tool.rootId).length, 1);
  const parent = path.join(target, "backup-managed/external"), oldFiles = new Map(), items = [];
  for (const [index, tool] of tools.entries()) {
    const relativePath = nested && index === 0 ? tool.rootId : `legacy-${names[index]}`;
    const oldTool = path.join(parent, relativePath);
    const remember = async (relative, value) => { oldFiles.set(await put(oldTool, relative, value), Buffer.from(value)); };
    await remember("package.json", JSON.stringify({ name: `legacy-${names[index]}`, version: "0.1.0" }));
    await remember("SKILL.md", "# Existing skill");
    await remember("src/main.js", `OLD-${names[index]}-BODY`);
    await remember("node_modules/runtime/index.js", `OLD-${names[index]}-RUNTIME`);
    await remember("old-only.bin", `OLD-${names[index]}-EXTRA`);
    if (nested && index === 0) {
      await remember(`${tool.relativePath}/src/main.js`, "OLD-NESTED-BODY");
      await remember(`${tool.relativePath}/node_modules/runtime/index.js`, "OLD-NESTED-RUNTIME");
      await remember(`${tool.relativePath}/node_modules/runtime/old-only.bin`, "OLD-NESTED-EXTRA");
    }
    const state = await fs.lstat(oldTool);
    items.push({ id: oldIds[index], rootKind: "external", rootId: tool.rootId, rootPath: parent, relativePath,
      path: oldTool, kind: "skills", dev: state.dev, ino: state.ino, birthtimeMs: state.birthtimeMs });
  }
  const originalIdentity = Buffer.from(JSON.stringify({ version: 1, items, entities: [] }, null, 2) + "\n");
  await put(target, IDENTITY_FILE, originalIdentity);
  const originalUi = { "pi-thinking-expanded": "true", "pi-sound-enabled": "false" };
  let uiState = { ...originalUi };
  const ui = { read: async () => ({ ...uiState }), write: async value => { uiState = { ...value }; } };
  const roots = Object.fromEntries(manifest.roots.filter(root => root.kind !== "ui").map(root => [root.id, automaticRoot(root, target, home)]));
  const newFiles = new Map();
  for (const tool of tools) {
    newFiles.set(path.join(roots[tool.rootId], tool.relativePath, "src/main.js"), Buffer.from(`NEW-${tool.relativePath}-BODY`));
    newFiles.set(path.join(roots[tool.rootId], tool.relativePath, "node_modules/runtime/index.js"), Buffer.from(`NEW-${tool.relativePath}-RUNTIME`));
  }
  const restore = extra => restoreBackup({ agentDir: target, homeDir: home, archivePath, password, checkpointPassword, ui, mode: "full", ...extra });
  const exportTarget = outputPath => createBackup({ agentDir: target, homeDir: home, outputPath, password, uiState });
  // All discovery and restore roots are confined to this temporary fixture.
  await fs.rm(external, { recursive: true });
  return { base, target, home, manifest, tools, parent, oldFiles, newFiles, items, originalIdentity, originalUi, incomingUi,
    roots, restore, exportTarget, uiState: () => ({ ...uiState }) };
}
async function assertBytes(files) {
  for (const [file, expected] of files) assert.deepEqual(await fs.readFile(file), expected, file);
}
async function assertRestored(f, mode) {
  await assertBytes(f.newFiles);
  if (mode === "full") for (const file of f.oldFiles.keys()) {
    if (!f.newFiles.has(file)) await missing(file);
  }
  else await assertBytes(f.oldFiles);
  assert.deepEqual(f.uiState(), mode === "full" ? f.incomingUi : { ...f.originalUi, ...f.incomingUi });
  const catalog = JSON.parse(await fs.readFile(path.join(f.target, IDENTITY_FILE), "utf8"));
  for (const tool of f.tools) {
    const item = catalog.items.find(item => item.id === tool.stableId);
    assert.ok(item, tool.stableId);
    assert.equal(item.rootId, tool.rootId);
    assert.equal(item.rootPath, f.roots[tool.rootId]);
  }
  const rootBindings = new Map();
  for (const item of catalog.items) if (item.rootId && item.rootPath) {
    const binding = `${item.rootKind}:${item.rootPath}`;
    if (rootBindings.has(item.rootId)) assert.equal(rootBindings.get(item.rootId), binding, item.rootId);
    rootBindings.set(item.rootId, binding);
  }
}
async function assertRollback(f, result) {
  assert.ok(result.rollbackId);
  const archivePath = checkpointPath(f.target, result.rollbackId);
  const checkpoint = await loadManifest(archivePath, checkpointPassword);
  assert.equal(checkpoint.checkpoint.version, 1);
  const identity = checkpoint.entries.find(entry => entry.relativePath === IDENTITY_FILE);
  assert.ok(identity);
  assert.equal(identity.sha256, digest(f.originalIdentity));
  const rollback = await f.restore({ archivePath, password: checkpointPassword });
  assert.equal(rollback.committed, true);
  assert.notEqual(rollback.rollbackId, result.rollbackId);
  await assertBytes(f.oldFiles);
  assert.deepEqual(await fs.readFile(path.join(f.target, IDENTITY_FILE)), f.originalIdentity);
  assert.deepEqual(f.uiState(), f.originalUi);
  for (const file of f.newFiles.keys()) if (!f.oldFiles.has(file)) await missing(file);
}

for (const mode of ["full", "merge"]) test(`${mode} restores two external roots whose existing catalog bindings share their incoming parent, supports export and exact rollback`, async t => {
  const f = await fixture(t);
  const result = await f.restore({ mode });
  assert.equal(result.committed, true);
  await assertRestored(f, mode);
  const outputPath = path.join(f.base, "after-restore.pibak");
  await f.exportTarget(outputPath);
  assert.equal(completeSnapshot(await loadManifest(outputPath)), true);
  await assertRollback(f, result);
  const restoredAgain = await f.restore({ mode });
  assert.equal(restoredAgain.committed, true);
  await assertRestored(f, mode);
  const repeated = await f.restore({ mode });
  assert.equal(repeated.committed, true);
  await assertRestored(f, mode);
  await f.exportTarget(path.join(f.base, "after-repeat.pibak"));
});

test("full nested old external boundary crossing an incoming mapped root keeps body/runtime source paths in their resource root and rolls back exactly", async t => {
  const f = await fixture(t, true);
  assert.equal(f.items[0].path, f.roots[f.tools[0].rootId]);
  const current = await collectRestoreState({ agentDir: f.target, homeDir: f.home, mode: "full", manifest: f.manifest, roots: f.roots, uiState: f.originalUi });
  validateManifest(current.manifest);
  const capturedRoots = new Map(current.manifest.roots.map(root => [root.id, root]));
  const capturedResources = new Map(current.manifest.resources.map(resource => [resource.id, resource]));
  for (const [file, bytes] of f.oldFiles) {
    const matches = current.entries.filter(entry => entry.source === file);
    assert.equal(matches.length, 1, file);
    const entry = matches[0], root = capturedRoots.get(entry.rootId), resource = capturedResources.get(entry.resourceId);
    assert.equal(path.resolve(root.originalPath, entry.relativePath), file);
    assert.ok(entry.relativePath.startsWith(resource.relativePath + "/"));
    assert.equal(entry.sha256, digest(bytes));
  }
  await verifyRestoreState(current);
  const result = await f.restore();
  assert.equal(result.committed, true);
  await assertRestored(f, "full");
  await assertRollback(f, result);
  assert.equal((await f.restore()).committed, true);
  await assertRestored(f, "full");
  assert.equal((await f.restore()).committed, true);
  await assertRestored(f, "full");
});

test("merge overlapping configuration roots preserves local accounts through repeat restores and exact rollback", async t => {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), "restore-config-root-conflicts-"));
  t.after(() => fs.rm(base, { recursive: true, force: true }));
  const source = path.join(base, "source"), target = path.join(base, "target"), home = path.join(base, "home");
  await Promise.all([source, target, home].map(dir => fs.mkdir(dir)));
  const provider = label => ({ baseUrl: `https://${label}.invalid`, models: [{ id: "model", name: label }] });
  const definitions = [
    { filename: "models.json", field: "providers", type: "provider", kind: "models", value: provider },
    { filename: "mcp.json", field: "mcpServers", type: "mcp", kind: "settings", value: label => ({ url: `https://${label}.invalid` }) },
  ];
  const resourceSnapshot = [];
  for (const definition of definitions) {
    const file = await put(path.join(base, "external"), definition.filename, JSON.stringify({ [definition.field]: { account: definition.value("incoming") } }));
    resourceSnapshot.push({ path: file, kind: "settings" });
  }
  const archivePath = path.join(base, "incoming.pibak");
  await createBackup({ agentDir: source, homeDir: home, outputPath: archivePath, password, resourceSnapshot });
  const manifest = await loadManifest(archivePath), parent = path.join(target, "backup-managed/external"), items = [], entities = [], originalFiles = new Map();
  for (const [index, definition] of definitions.entries()) {
    const resource = manifest.resources.find(resource => resource.relativePath === definition.filename && manifest.roots.find(root => root.id === resource.rootId)?.kind === "external");
    assert.ok(resource);
    const relativePath = `${resource.rootId}/${definition.filename}`;
    const data = Buffer.from(JSON.stringify({ [definition.field]: { account: definition.value("local") } }));
    const file = await put(parent, relativePath, data); originalFiles.set(file, data);
    definition.file = file; definition.rootId = resource.rootId;
    items.push({ id: oldIds[index], rootKind: "external", rootId: resource.rootId, rootPath: parent, relativePath, path: file, kind: definition.kind });
    entities.push({ id: oldIds[index], type: definition.type, scope: resource.rootId, key: "account" });
  }
  const originalIdentity = Buffer.from(JSON.stringify({ version: 1, items, entities }, null, 2) + "\n");
  await put(target, IDENTITY_FILE, originalIdentity);
  const restore = extra => restoreBackup({ agentDir: target, homeDir: home, archivePath, password, mode: "merge", checkpointPassword, ...extra });
  const first = await restore(); assert.equal(first.committed, true);
  const aliases = new Map();
  for (let round = 0; round < 2; round++) {
    if (round) assert.equal((await restore()).committed, true);
    const catalog = JSON.parse(await fs.readFile(path.join(target, IDENTITY_FILE), "utf8"));
    for (const [index, definition] of definitions.entries()) {
      const values = JSON.parse(await fs.readFile(definition.file, "utf8"))[definition.field];
      assert.deepEqual(values.account, definition.value("local"));
      const alias = Object.keys(values).find(key => key.startsWith("account-backup-"));
      assert.ok(alias); assert.deepEqual(Object.keys(values).sort(), ["account", alias].sort(), `${definition.filename}, merge round ${round + 1}`);
      assert.equal(catalog.items.filter(item => path.resolve(item.path) === definition.file).length, 1);
      assert.deepEqual(values[alias], definition.value("incoming"));
      if (round) assert.equal(alias, aliases.get(definition.filename));
      aliases.set(definition.filename, alias);
      assert.equal(catalog.entities.find(entity => entity.id === oldIds[index] && entity.type === definition.type).scope, definition.rootId);
      assert.equal(catalog.entities.filter(entity => entity.scope === definition.rootId && entity.type === definition.type).length, 2);
    }
  }
  const rollback = await restore({ archivePath: checkpointPath(target, first.rollbackId), password: checkpointPassword });
  assert.equal(rollback.committed, true);
  await assertBytes(originalFiles);
  assert.deepEqual(await fs.readFile(path.join(target, IDENTITY_FILE)), originalIdentity);
});
