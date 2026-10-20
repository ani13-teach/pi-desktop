import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { createHash } from "node:crypto";
import { collectRestoreState, restoreStateFiles, restoreStateDirectories, restoreStatePreservedPaths, verifyRestoreState } from "./restore-state.ts";
import { validateManifest, writeArchive, readArchive } from "./archive.ts";
import { prepareSnapshot } from "./prepare-snapshot.ts";
import { BACKUP_SDK_VERSION } from "./runtime.ts";
import { IDENTITY_FILE } from "./snapshot-rules.ts";
const uuid = "11111111-1111-4111-8111-111111111111", other = "22222222-2222-4222-8222-222222222222";
const hash = data => createHash("sha256").update(data).digest("hex");
async function fixture(t) {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), "restore-state-"));
  t.after(() => fs.rm(base, { recursive: true, force: true }));
  const agent = path.join(base, "agent"), home = path.join(base, "home");
  await fs.mkdir(agent); await fs.mkdir(home);
  const manifest = { formatVersion: 2, archiveId: "incoming", appVersion: "test", sdkVersion: BACKUP_SDK_VERSION, createdAt: new Date().toISOString(),
    roots: [{ id: "agent", kind: "agent", label: "Agent", originalPath: agent }, { id: "home", kind: "home", label: "Home", originalPath: home }], resources: [], entries: [], warnings: [] };
  const options = { agentDir: agent, homeDir: home, manifest, roots: { agent, home }, mode: "merge" };
  return { base, agent, home, manifest, options, collect: extra => collectRestoreState({ ...options, ...extra }) };
}
async function put(root, relative, text) { const file = path.join(root, relative); await fs.mkdir(path.dirname(file), { recursive: true }); await fs.writeFile(file, text); return file; }
function resource(f, relativePath, kind = "skills", stableId = uuid, rootId = "agent") {
  const value = { id: "incoming-" + f.manifest.resources.length, rootId, relativePath, kind, label: relativePath, executable: true, sensitive: true, availability: "offlineReady", stableId };
  f.manifest.resources.push(value); return value;
}
async function catalog(f, items = [], entities = []) {
  const recorded = await Promise.all(items.map(async item => {
    const state = await fs.lstat(item.path).catch(() => undefined);
    return {...(state?.isDirectory() ? {dev: state.dev, ino: state.ino, birthtimeMs: state.birthtimeMs} : {}), ...item};
  }));
  await put(f.agent, IDENTITY_FILE, JSON.stringify({ version: 1, items: recorded, entities }));
}
function decoded(collection) { return JSON.parse(collection.entries.find(e => e.resourceId === "identity-catalog").data.toString()); }
function guard(t, forbidden, methods = ["lstat", "stat", "realpath", "readFile", "readdir", "open"]) {
  const accessed = [];
  for (const method of methods) {
    const original = fs[method];
    fs[method] = async function(file, ...args) {
      const name = typeof file === "string" ? path.resolve(file) : "";
      accessed.push([method, name]);
      assert.ok(!forbidden.some(p => name === path.resolve(p) || name.startsWith(path.resolve(p) + path.sep)), `unexpected ${method}: ${name}`);
      return original.call(this, file, ...args);
    };
    t.after(() => { fs[method] = original; });
  }
  return accessed;
}
function valid(collection) { validateManifest(collection.manifest); assert.equal(collection.entries.length, collection.manifest.entries.length); }

test("merge never accesses unrelated large dependencies, malformed configurations or linked trees", async t => {
  const f = await fixture(t);
  const unrelated = await put(f.agent, "extensions/unrelated/node_modules/large/payload", Buffer.alloc(4 * 1024 * 1024));
  const bad = await put(f.agent, "models.json", "{invalid");
  await put(f.agent, "settings.json", '{"machineId":"RAW","sessionDir":"outside","setting":1}');
  const external = path.join(f.base, "outside"); await put(external, "SKILL.md", "OUTSIDE");
  const link = path.join(f.agent, "skills/linked"); await fs.mkdir(path.dirname(link), { recursive: true }); await fs.symlink(external, link, process.platform === "win32" ? "junction" : "dir");
  resource(f, "settings.json", "settings");
  const accesses = guard(t, [path.join(f.agent, "extensions"), bad, link, external, unrelated]);
  const current = await f.collect(); valid(current);
  assert.deepEqual(current.entries.filter(e => e.source).map(e => path.basename(e.source)), ["settings.json"]);
  assert.equal(current.entries.find(e => e.relativePath === "settings.json").sha256, hash('{"machineId":"RAW","sessionDir":"outside","setting":1}'));
  await verifyRestoreState(current);
  assert.ok(!accesses.some(([method, file]) => method === "readdir" && [f.agent, path.join(f.agent, "skills")].includes(file)));
});

test("different-identity merge collision only lstats the named boundary and prepareSnapshot renames incoming", async t => {
  const f = await fixture(t), tool = path.join(f.agent, "skills/shared");
  await put(tool, "SKILL.md", "LOCAL"); await catalog(f, [{ id: other, rootKind: "agent", path: tool, kind: "skills" }]);
  const incoming = resource(f, "skills/shared");
  const accesses = guard(t, [path.join(tool, "SKILL.md"), path.join(tool, "node_modules")], ["readFile", "readdir", "open", "stat", "realpath", "lstat"]);
  const current = await f.collect(); valid(current);
  assert.equal(current.manifest.resources.find(r => r.relativePath === "skills/shared").stableId, other);
  assert.ok(!current.entries.some(e => e.source?.startsWith(tool + path.sep)));
  const staged = path.join(f.base, "stage"); await fs.mkdir(staged); await fs.writeFile(path.join(staged, "0"), "INCOMING");
  f.manifest.entries.push({ path: "agent/skills/shared/SKILL.md", rootId: "agent", resourceId: incoming.id, relativePath: "skills/shared/SKILL.md", kind: "skills", size: 8, sha256: hash("INCOMING") });
  const prepared = await prepareSnapshot(f.options, f.manifest, staged, current, f.options.roots);
  assert.match(prepared.manifest.resources[0].relativePath, /^skills\/shared-backup-/);
  assert.ok(!accesses.some(([method, file]) => method === "readdir" && file === tool));
});

test("a UUID without a recorded directory identity cannot authorize merge traversal", async t => {
  const f = await fixture(t), tool = path.join(f.agent, "skills/shared");
  await put(tool, "SKILL.md", "LOCAL"); await put(tool, "node_modules/runtime/index.js", "UNRELATED");
  await put(f.agent, IDENTITY_FILE, JSON.stringify({version: 1, items: [{id: uuid, rootKind: "agent", path: tool, kind: "skills"}]}));
  resource(f, "skills/shared");
  guard(t, [path.join(tool, "SKILL.md"), path.join(tool, "node_modules")]);
  const current = await f.collect(); valid(current);
  assert.notEqual(current.manifest.resources.find(r => r.relativePath === "skills/shared").stableId, uuid);
  assert.ok(!current.entries.some(e => e.source?.startsWith(tool + path.sep)));
});

test("same UUID merge captures complete explicit replacement boundary including old extras", async t => {
  const f = await fixture(t), tool = path.join(f.agent, "skills/shared");
  await put(tool, "SKILL.md", "LOCAL"); await put(tool, "old.txt", "DELETE");
  await put(tool, "node_modules/unused/index.js", "OLD-RUNTIME");
  await catalog(f, [{ id: uuid, rootKind: "agent", path: tool, kind: "skills" }]);
  resource(f, "skills/shared");
  const current = await f.collect(); valid(current);
  assert.deepEqual(current.entries.filter(e => e.source?.startsWith(tool + path.sep)).map(e => e.relativePath).sort(), ["skills/shared/SKILL.md", "skills/shared/node_modules/unused/index.js", "skills/shared/old.txt"]);
  await verifyRestoreState(current);
});

test("catalog same UUID rename is read only at its mapped root path, unrelated name remains descriptor only", async t => {
  const f = await fixture(t), renamed = path.join(f.agent, "skills/renamed"), original = path.join(f.agent, "skills/original");
  await put(renamed, "SKILL.md", "RENAMED"); await put(original, "SKILL.md", "UNRELATED");
  await catalog(f, [{ id: uuid, rootKind: "agent", path: renamed, kind: "skills" }]);
  resource(f, "skills/original");
  guard(t, [path.join(original, "SKILL.md")]);
  const current = await f.collect(); valid(current);
  assert.ok(current.entries.some(e => e.source === path.join(renamed, "SKILL.md")));
  assert.equal(current.manifest.resources.find(r => r.relativePath === "skills/renamed").stableId, uuid);
  assert.ok(decoded(current).items.some(i => i.id === uuid && i.path === renamed));
});

test("full only walks fixed managed boundaries, does not follow declarations, snapshots or links", async t => {
  const f = await fixture(t), outside = path.join(f.base, "outside");
  await put(outside, "SKILL.md", "EXTERNAL");
  await put(f.agent, "settings.json", JSON.stringify({ machineId: "keep-raw", sessionDir: outside, skills: [outside], packages: [outside], extensions: [outside] }));
  await put(f.agent, "skills/local/SKILL.md", "LOCAL");
  await put(f.agent, "skills/local/node_modules/huge/index.js", "RUNTIME");
  await put(f.agent, "skills/local/cache/generated", "IGNORED");
  await put(f.agent, "sessions/history.jsonl", "HISTORY");
  await put(f.agent, "backup-managed/external/import/tool/index.js", "MANAGED");
  await put(f.agent, ".backup-unavailable/retained/raw.bin", "ISOLATED");
  await put(f.home, "AGENTS.md", "HOME"); await put(f.home, ".agents/.skill-lock.json", "{}");
  await put(f.home, ".agents/skills/shared/SKILL.md", "SHARED");
  const linked = path.join(f.agent, "skills/link"); await fs.symlink(outside, linked, process.platform === "win32" ? "junction" : "dir");
  guard(t, [outside, path.join(linked, "SKILL.md"), path.join(f.agent, "skills/local/cache"), path.join(f.agent, "sessions")]);
  const options = { ...f.options, mode: "full" };
  Object.defineProperty(options, "resourceSnapshot", { get() { throw new Error("resourceSnapshot must not be inspected"); } });
  const current = await collectRestoreState(options); valid(current);
  const relative = current.entries.map(e => e.relativePath);
  for (const expected of ["skills/local/SKILL.md", "skills/local/node_modules/huge/index.js", "backup-managed/external/import/tool/index.js", ".backup-unavailable/retained/raw.bin", ".agents/.skill-lock.json", ".agents/skills/shared/SKILL.md", "AGENTS.md"])  assert.ok(relative.includes(expected), expected);
  assert.equal(current.entries.find(e => e.relativePath === "settings.json").sha256, hash(await fs.readFile(path.join(f.agent, "settings.json"))));
  await verifyRestoreState(current);
});

test("identity data retains whole local catalog and indexes only relevant configuration entities", async t => {
  const f = await fixture(t), unrelated = path.join(f.base, "external-catalog-item");
  const entity = { id: other, type: "mcp", scope: "other-scope", key: "retained" };
  await catalog(f, [{ id: uuid, rootKind: "external", path: unrelated, kind: "skills" }], [entity]);
  await put(f.agent, "models.json", JSON.stringify({ providers: { local: { baseUrl: "http://localhost", models: [{ id: "one" }] } } }));
  await put(f.agent, "mcp.json", '{"mcpServers":{"local":{"command":"never-run"}}}');
  await put(f.agent, "auth.json", "{unrelated-bad");
  resource(f, "models.json", "models"); resource(f, "mcp.json", "settings", other);
  guard(t, [unrelated, path.join(f.agent, "auth.json")]);
  const current = await f.collect(); valid(current);
  const value = decoded(current);
  assert.ok(value.items.some(i => i.id === uuid && i.path === unrelated));
  assert.ok(value.entities.some(e => e.id === other && e.scope === "other-scope"));
  assert.ok(value.entities.some(e => e.type === "provider" && e.key === "local" && e.scope === "agent"));
  const provider = value.entities.find(e => e.type === "provider" && e.key === "local");
  assert.ok(value.entities.some(e => e.type === "model" && e.key === "one" && e.parentId === provider.id));
  assert.ok(value.entities.some(e => e.type === "mcp" && e.key === "local"));
});

test("malformed identity catalog raw bytes are preserveOnly, synthetic identity remains usable and exportable", async t => {
  const f = await fixture(t), raw = Buffer.from('{broken catalog\n\x00raw');
  await put(f.agent, IDENTITY_FILE, raw); resource(f, "settings.json", "settings");
  const current = await f.collect(); valid(current);
  const retained = current.entries.find(e => e.preserveOnly);
  assert.ok(retained); assert.match(retained.relativePath, /^\.backup-unavailable\//); assert.equal(retained.source, path.join(f.agent, IDENTITY_FILE)); assert.equal(retained.sha256, hash(raw));
  assert.equal(decoded(current).version, 1); assert.ok(decoded(current).items.some(i => i.unavailable?.originalRelativePath === IDENTITY_FILE));
  await verifyRestoreState(current);
  const output = path.join(f.base, "checkpoint.pibak"); await writeArchive({ outputPath: output, password: "secret", collection: current });
  const loaded = await readArchive({ archivePath: output, password: "secret" }); loaded.key.fill(0);
  assert.ok(loaded.manifest.entries.some(e => e.sha256 === hash(raw)));
});

for (const mode of ["full", "merge"]) test(`${mode} preserves selected tool runtime tree once without resolving package declarations`, async t => {
  const f = await fixture(t), tool = path.join(f.agent, "extensions/local");
  await put(tool, "package.json", '{"dependencies":{"runtime":"1"}}'); await put(tool, "main.js", "MAIN");
  const exact = await put(tool, "node_modules/runtime/index.js", "OLD-RUNTIME");
  const extra = await put(tool, "node_modules/unlisted/asset.bin", "OLD-ASSET");
  await put(tool, "node_modules/runtime/node_modules/cache/index.js", "NESTED");
  await put(tool, "node_modules/.bin/runtime.cmd", "SHIM");
  await put(tool, "node_modules/.git/config", "GIT");
  const unrelated = path.join(f.agent, "extensions/unrelated");
  if (mode === "merge") await put(unrelated, "node_modules/huge", "NEVER");
  await catalog(f, [{ id: uuid, rootKind: "agent", path: tool, kind: "extensions" }]);
  const incoming = resource(f, "extensions/local", "extensions");
  f.manifest.entries.push({ path: "agent/extensions/local/node_modules/runtime/index.js", rootId: "agent", resourceId: incoming.id, relativePath: "extensions/local/node_modules/runtime/index.js", kind: "extensions", size: 3, sha256: hash("NEW") });
  const accessed = guard(t, [path.join(tool, "node_modules/.git"), unrelated]);
  const progress = [];
  const current = await f.collect({ mode, operationId: "restore-plan", progress: p => progress.push(p) }); valid(current);
  assert.equal(current.entries.find(e => e.source === exact)?.sha256, hash("OLD-RUNTIME"));
  assert.equal(current.entries.find(e => e.source === extra)?.sha256, hash("OLD-ASSET"));
  assert.ok(current.entries.some(e => e.relativePath.endsWith("node_modules/cache/index.js")));
  assert.ok(current.entries.some(e => e.relativePath.endsWith("node_modules/.bin/runtime.cmd")));
  const opened = accessed.filter(([method]) => method === "open").map(([, file]) => file);
  assert.ok(opened.indexOf(path.join(tool, "main.js")) < opened.indexOf(exact));
  const visitedModules = accessed.filter(([method, file]) => method === "readdir" && file.includes("node_modules")).map(([, file]) => file);
  assert.equal(new Set(visitedModules).size, visitedModules.length);
  assert.ok(progress.length > 0); assert.ok(progress.every(p => p.phase === "plan" && p.operationId === "restore-plan"));
  await verifyRestoreState(current);
});

for (const mode of ["full", "merge"]) test(`${mode} cache-only tool never accesses node_modules and still records body empty directories`, async t => {
  const f = await fixture(t), tool = path.join(f.agent, "skills/cache-only");
  await put(tool, "node_modules/huge/index.js", "CACHE");
  await fs.mkdir(path.join(tool, "empty"));
  await catalog(f, [{ id: uuid, rootKind: "agent", path: tool, kind: "skills" }]);
  resource(f, "skills/cache-only");
  guard(t, [path.join(tool, "node_modules")]);
  const current = await f.collect({ mode }); valid(current);
  assert.ok(!current.entries.some(e => e.source?.startsWith(tool + path.sep)));
  const names = restoreStateDirectories(current).map(d => d.path);
  assert.ok(names.includes(tool)); assert.ok(names.includes(path.join(tool, "empty")));
  assert.ok(!names.some(p => p.includes("node_modules")));
  await verifyRestoreState(current);
});

for (const mode of ["full", "merge"]) test(`${mode} directory snapshots include visited body/runtime empties, exclude generated paths and links`, async t => {
  const f = await fixture(t), tool = path.join(f.agent, "extensions/local"), outside = path.join(f.base, "outside");
  await put(tool, "package.json", "{not parsed as dependency declarations");
  await put(tool, "src/main.js", "MAIN"); await fs.mkdir(path.join(tool, "src/empty"));
  await put(tool, "cache/generated", "SKIP"); await put(tool, "node_modules/cache/index.js", "RUNTIME");
  await fs.mkdir(path.join(tool, "node_modules/cache/empty")); await put(tool, "node_modules/cache/.git/config", "SKIP");
  await put(outside, "index.js", "OUTSIDE");
  await fs.symlink(outside, path.join(tool, "node_modules/linked"), process.platform === "win32" ? "junction" : "dir");
  await catalog(f, [{ id: uuid, rootKind: "agent", path: tool, kind: "extensions" }]); resource(f, "extensions/local", "extensions");
  guard(t, [outside, path.join(tool, "cache"), path.join(tool, "node_modules/cache/.git"), path.join(f.agent, "node_modules")]);
  const current = await f.collect({ mode }); valid(current);
  const directories = restoreStateDirectories(current), names = directories.map(d => d.path);
  for (const relative of ["", "src", "src/empty", "node_modules", "node_modules/cache", "node_modules/cache/empty"]) {
    const file = path.join(tool, relative), state = await fs.lstat(file), stored = directories.find(d => d.path === file);
    assert.ok(stored, relative); assert.deepEqual(stored.identity, { dev: state.dev, ino: state.ino });
  }
  assert.ok(!names.includes(path.join(tool, "node_modules/linked")));
  assert.ok(!names.includes(path.join(tool, "cache")));
  assert.ok(current.entries.some(e => e.relativePath.endsWith("node_modules/cache/index.js")));
  const first = directories[0].path; directories[0].path = "changed"; directories[0].identity.ino = -1;
  assert.equal(restoreStateDirectories(current)[0].path, first); assert.notEqual(restoreStateDirectories(current)[0].identity.ino, -1);
  await verifyRestoreState(current);
  await fs.rename(path.join(tool, "src/empty"), path.join(tool, "src/old-empty")); await fs.mkdir(path.join(tool, "src/empty"));
  await assert.rejects(verifyRestoreState(current), /directory changed/);
});

test("full unindexed managed sibling tools keep independent body gates while catalog entries are registered", async t => {
  const f = await fixture(t), imported = path.join(f.agent, "backup-managed/external/import");
  const real = path.join(imported, "real"), cacheOnly = path.join(imported, "cache-only");
  await put(real, "index.js", "BODY"); await put(real, "node_modules/runtime/index.js", "RUNTIME");
  await put(cacheOnly, "node_modules/huge/index.js", "CACHE");
  guard(t, [path.join(cacheOnly, "node_modules")]);
  const current = await f.collect({ mode: "full" }); valid(current);
  assert.ok(current.entries.some(e => e.source === path.join(real, "node_modules/runtime/index.js")));
  assert.ok(!current.entries.some(e => e.source?.startsWith(cacheOnly + path.sep)));
  for (const tool of [real, cacheOnly]) assert.ok(decoded(current).items.some(item => item.path === tool));
  assert.ok(!restoreStateDirectories(current).some(item => item.path.startsWith(path.join(cacheOnly, "node_modules"))));
  await verifyRestoreState(current);
});

test("merge does not treat newly registered process-local UUID proposals as on-disk catalog identity", async t => {
  const f = await fixture(t), tool = path.join(f.agent, "skills/shared");
  await put(tool, "SKILL.md", "BODY"); await put(tool, "node_modules/runtime/index.js", "RUNTIME");
  const full = await f.collect({ mode: "full" }), proposal = full.manifest.resources.find(r => r.relativePath === "skills/shared").stableId;
  resource(f, "skills/shared", "skills", proposal);
  guard(t, [path.join(tool, "SKILL.md"), path.join(tool, "node_modules")]);
  const current = await f.collect(); valid(current);
  assert.notEqual(current.manifest.resources.find(r => r.relativePath === "skills/shared").stableId, proposal);
  assert.ok(!current.entries.some(e => e.source?.startsWith(tool + path.sep)));
});

test("verification hashes sources and checks missing/empty targets without rediscovery", async t => {
  const f = await fixture(t), file = await put(f.agent, "settings.json", "{}"); resource(f, "settings.json", "settings");
  const current = await f.collect();
  await put(f.agent, "extensions/unrelated/node_modules/huge", "ADDED-LATER");
  guard(t, [path.join(f.agent, "extensions")]);
  await verifyRestoreState(current);
  await fs.writeFile(file, '{"changed":1}');
  await assert.rejects(verifyRestoreState(current), /changed/);
});

test("verification rejects a formerly absent merge path and changed empty tool", async t => {
  const f = await fixture(t); resource(f, "skills/new");
  const absent = await f.collect(); await put(f.agent, "skills/new/SKILL.md", "LATER");
  await assert.rejects(verifyRestoreState(absent), /changed/);
  const empty = path.join(f.agent, "skills/empty"); await fs.mkdir(empty);
  await catalog(f, [{ id: uuid, rootKind: "agent", path: empty, kind: "skills" }]);
  f.manifest.resources.length = 0; resource(f, "skills/empty");
  const before = await f.collect(); await put(empty, "new.md", "LATER");
  await assert.rejects(verifyRestoreState(before), /changed/);
});

test("linked merge collisions are descriptors only, linked same-identity target is refused", async t => {
  const f = await fixture(t), outside = path.join(f.base, "outside"); await put(outside, "SKILL.md", "EXTERNAL");
  const linked = path.join(f.agent, "skills/linked"); await fs.mkdir(path.dirname(linked), { recursive: true }); await fs.symlink(outside, linked, process.platform === "win32" ? "junction" : "dir");
  resource(f, "skills/linked"); guard(t, [outside, path.join(linked, "SKILL.md")]);
  const collision = await f.collect(); valid(collision); assert.ok(!collision.entries.some(e => e.source?.startsWith(linked)));
  await catalog(f, [{ id: uuid, rootKind: "agent", path: linked, kind: "skills" }]);
  await assert.rejects(f.collect(), /Linked same-identity/);
});

test("unsafe incoming/catalog targets cannot authorize external reads and cancellation propagates", async t => {
  const f = await fixture(t), outside = path.join(f.base, "outside"); await put(outside, "SKILL.md", "EXTERNAL");
  await catalog(f, [{ id: uuid, rootKind: "external", path: outside, kind: "skills" }]);
  resource(f, "skills/local"); guard(t, [outside]);
  const current = await f.collect(); valid(current); assert.ok(!current.entries.some(e => e.source?.startsWith(outside)));
  f.options.roots.agent = outside;
  await assert.rejects(f.collect(), /outside managed/);
  const controller = new AbortController(); controller.abort();
  await assert.rejects(f.collect({ signal: controller.signal }), { name: "AbortError" });
});

for (const mode of ["full", "merge"]) test(`${mode} keeps managed external UUIDs and project entity scopes`, async t => {
  const f = await fixture(t), external = path.join(f.agent, "backup-managed/external/ext"), project = path.join(f.agent, "backup-managed/project/prj");
  const externalPath = path.join(external, "tool"), projectFile = path.join(project, ".pi/models.json");
  await put(externalPath, "index.js", "TOOL"); await put(externalPath, "node_modules/runtime/index.js", "RUNTIME");
  await put(project, ".pi/models.json", '{"providers":{"project-provider":{"baseUrl":"http://localhost","models":[{"id":"project-model"}]}}}');
  await catalog(f, [
    { id: uuid, rootKind: "external", path: externalPath, rootPath: external, rootId: "ext", relativePath: "tool", kind: "extensions" },
    { id: other, rootKind: "project", path: projectFile, rootPath: project, rootId: "prj", relativePath: ".pi/models.json", kind: "models" },
  ]);
  f.manifest.roots.push({ id: "ext", kind: "external", label: "External", originalPath: external }, { id: "prj", kind: "project", label: "Project", originalPath: project });
  f.options.roots.ext = external; f.options.roots.prj = project;
  const incoming = resource(f, "tool", "extensions", uuid, "ext"); resource(f, ".pi/models.json", "models", other, "prj");
  f.manifest.entries.push({ path: "ext/tool/node_modules/runtime/index.js", rootId: "ext", resourceId: incoming.id, relativePath: "tool/node_modules/runtime/index.js", kind: "extensions", size: 3, sha256: hash("NEW") });
  const current = await f.collect({ mode }); valid(current);
  assert.ok(current.entries.some(e => e.source === path.join(externalPath, "index.js")));
  assert.ok(current.entries.some(e => e.source === path.join(externalPath, "node_modules/runtime/index.js") && e.rootId === "ext" && e.relativePath === "tool/node_modules/runtime/index.js"));
  assert.equal(current.manifest.resources.find(r => r.rootId === "ext").stableId, uuid);
  assert.ok(decoded(current).entities.some(e => e.type === "provider" && e.scope === "prj" && e.key === "project-provider"));
  await verifyRestoreState(current);
});

test("configuration singletons cannot be turned into directory scans", async t => {
  const f = await fixture(t); await fs.mkdir(path.join(f.agent, "settings.json"));
  resource(f, "settings.json", "settings");
  guard(t, [path.join(f.agent, "settings.json")], ["readdir", "open", "readFile"]);
  await assert.rejects(f.collect(), /singleton/);
});

test("source entries expose stable filesystem fingerprints and reject identity replacement", async t => {
  const f = await fixture(t), file = await put(f.agent, "settings.json", "{}"); resource(f, "settings.json", "settings");
  const current = await f.collect(), entry = current.entries.find(e => e.source === file);
  for (const key of ["size", "dev", "ino", "mtimeMs", "ctimeMs"]) assert.equal(typeof entry[key], "number");
  assert.equal(entry.sha256, hash("{}"));
  await fs.rename(file, file + ".old"); await fs.writeFile(file, "{}");
  await assert.rejects(verifyRestoreState(current), /changed/);
});

test("full runtime checkpoint follows actual incoming target rather than same UUID renamed catalog path", async t => {
  const f = await fixture(t), original = path.join(f.agent, "extensions/original"), renamed = path.join(f.agent, "extensions/renamed");
  await put(original, "package.json", "{}"); await put(renamed, "package.json", "{}");
  const target = await put(original, "node_modules/runtime/index.js", "TARGET");
  await put(renamed, "node_modules/runtime/index.js", "RENAMED");
  await catalog(f, [{ id: uuid, rootKind: "agent", path: renamed, kind: "extensions" }]);
  const incoming = resource(f, "extensions/original", "extensions");
  f.manifest.entries.push({ path: "agent/extensions/original/node_modules/runtime/index.js", rootId: "agent", resourceId: incoming.id, relativePath: "extensions/original/node_modules/runtime/index.js", kind: "extensions", size: 3, sha256: hash("NEW") });
  const current = await f.collect({ mode: "full" }); valid(current);
  assert.equal(current.entries.find(e => e.source === target)?.sha256, hash("TARGET"));
  assert.equal(current.entries.find(e => e.source === path.join(renamed, "node_modules/runtime/index.js"))?.sha256, hash("RENAMED"));
});

test("incoming external model configuration is collected and indexed in its external scope", async t => {
  const f = await fixture(t), external = path.join(f.agent, "backup-managed/external/models");
  await put(external, "models.json", '{"providers":{"external-provider":{"baseUrl":"http://localhost","models":[{"id":"external-model"}]}}}');
  f.manifest.roots.push({ id: "external-models", kind: "external", label: "Models", originalPath: external });
  f.options.roots["external-models"] = external;
  resource(f, "models.json", "models", uuid, "external-models");
  const current = await f.collect(); valid(current);
  assert.ok(current.entries.some(e => e.rootId === "external-models" && e.relativePath === "models.json"));
  assert.ok(decoded(current).entities.some(e => e.type === "provider" && e.scope === "external-models" && e.key === "external-provider"));
});

test("source mutation during collection is rejected before a Collection is returned", async t => {
  const f = await fixture(t), file = await put(f.agent, "settings.json", "{}"); resource(f, "settings.json", "settings");
  const open = fs.open;
  fs.open = async function(name, ...args) {
    const handle = await open.call(this, name, ...args);
    if (name === file) {
      const stat = handle.stat.bind(handle); let calls = 0;
      handle.stat = async (...options) => {
        if (++calls === 2) await fs.writeFile(file, '{"changed":true}');
        return stat(...options);
      };
    }
    return handle;
  };
  t.after(() => { fs.open = open; });
  await assert.rejects(f.collect(), /changed during read/);
});

for (const mode of ["full", "merge"]) test(`${mode} aliases conflicting local root metadata without changing physical paths or UUIDs`, async t => {
  const f = await fixture(t), parent = path.join(f.agent, "backup-managed/external"), incomingRoot = path.join(parent, "ext");
  const legacy = await put(parent, "legacy/index.js", "LEGACY"), selected = await put(incomingRoot, "tool/index.js", "SELECTED");
  await catalog(f, [
    { id: uuid, rootKind: "external", rootId: "ext", rootPath: parent, relativePath: "legacy", path: path.dirname(legacy), kind: "extensions" },
    { id: other, rootKind: "external", rootId: "ext", rootPath: parent, relativePath: "ext/tool", path: path.dirname(selected), kind: "extensions" },
  ], [{ id: uuid, type: "mcp", scope: "ext", key: "legacy-server" }]);
  const raw = await fs.readFile(path.join(f.agent, IDENTITY_FILE));
  f.manifest.roots.push({ id: "ext", kind: "external", label: "External", originalPath: "foreign" });
  f.options.roots.ext = incomingRoot;
  resource(f, "tool", "extensions", other, "ext");
  const current = await f.collect({ mode }); valid(current);
  const next = decoded(current), retained = next.items.find(i => i.id === uuid), tool = next.items.find(i => i.id === other);
  assert.match(retained.rootId, /^restore-local-/);
  assert.equal(tool.rootId, retained.rootId);
  assert.equal(retained.path, path.dirname(legacy)); assert.equal(retained.rootPath, parent);
  assert.equal(tool.path, path.dirname(selected)); assert.equal(tool.rootPath, parent);
  assert.equal(next.entities.find(e => e.key === "legacy-server").scope, retained.rootId);
  assert.ok(current.entries.some(e => e.source === selected));
  assert.equal(current.entries.filter(e => e.source === selected).length, 1);
  if (mode === "merge") assert.ok(!current.entries.some(e => e.source === legacy));
  for (const entry of current.entries.filter(e => e.source && e.resourceId !== "identity-catalog")) {
    const root = current.manifest.roots.find(root => root.id === entry.rootId);
    assert.equal(path.resolve(root.originalPath, entry.relativePath), entry.source);
  }
  assert.deepEqual(await fs.readFile(path.join(f.agent, IDENTITY_FILE)), raw);
  await verifyRestoreState(current);
});

for (const conflict of ["path", "kind", "case"]) test(`catalog-internal ${conflict} root conflicts remain refused`, async t => {
  const f = await fixture(t), parent = path.join(f.agent, "backup-managed/external");
  await catalog(f, [
    { id: uuid, rootKind: "external", rootId: "ext", rootPath: parent, path: path.join(parent, "one") },
    { id: other, rootKind: conflict === "kind" ? "project" : "external", rootId: conflict === "case" ? "EXT" : "ext", rootPath: conflict === "path" ? path.join(parent, "other") : parent, path: path.join(parent, "two") },
  ]);
  await assert.rejects(f.collect({ mode: "full" }), /Conflicting managed restore state root/);
});

for (const id of ["EXT", "x".repeat(128), "restore-agent", "ui-preferences"]) test(`local root alias avoids reserved or incoming ID ${id.slice(0, 20)}`, async t => {
  const f = await fixture(t), parent = path.join(f.agent, "backup-managed/external");
  const tool = path.dirname(await put(parent, "legacy/index.js", "LEGACY"));
  await catalog(f, [{ id: uuid, rootKind: "external", rootId: id, rootPath: parent, relativePath: "legacy", path: tool, kind: "extensions" }]);
  const incomingId = id === "EXT" ? "ext" : id;
  if (!["restore-agent", "ui-preferences"].includes(id)) {
    f.manifest.roots.push({ id: incomingId, kind: "external", label: "External", originalPath: "foreign" });
    f.options.roots[incomingId] = path.join(parent, incomingId);
  }
  const first = await f.collect({ mode: "full" }); valid(first);
  const second = await f.collect({ mode: "full" }); valid(second);
  const alias = decoded(first).items.find(i => i.id === uuid).rootId;
  assert.match(alias, /^restore-local-/); assert.ok(alias.length <= 128);
  assert.equal(decoded(second).items.find(i => i.id === uuid).rootId, alias);
  assert.equal(new Set(first.manifest.roots.map(r => r.id.toLowerCase())).size, first.manifest.roots.length);
});

test("local root alias cannot collide with an existing catalog ID", async t => {
  const f = await fixture(t), parent = path.join(f.agent, "backup-managed/external");
  const tool = path.dirname(await put(parent, "legacy/index.js", "LEGACY"));
  const occupied = "restore-local-" + hash(JSON.stringify(["ext", "external", parent])).slice(0, 24);
  const otherRoot = path.join(parent, "other");
  await put(otherRoot, "tool/index.js", "OTHER");
  await catalog(f, [
    { id: uuid, rootKind: "external", rootId: "ext", rootPath: parent, relativePath: "legacy", path: tool, kind: "extensions" },
    { id: other, rootKind: "external", rootId: occupied, rootPath: otherRoot, relativePath: "tool", path: path.join(otherRoot, "tool"), kind: "extensions" },
  ]);
  f.manifest.roots.push({ id: "ext", kind: "external", label: "External", originalPath: "foreign" });
  f.options.roots.ext = path.join(parent, "ext");
  const current = await f.collect({ mode: "full" }); valid(current);
  assert.equal(decoded(current).items.find(i => i.id === uuid).rootId, occupied + "-1");
  assert.equal(decoded(current).items.find(i => i.id === other).rootId, occupied);
});

for (const type of ["provider", "mcp"]) test(`merge preserves distinct ${type} accounts when conflicting roots point at the same configuration file`, async t => {
  const f = await fixture(t), parent = path.join(f.agent, "backup-managed/external"), mapped = path.join(parent, "ext");
  const filename = type === "provider" ? "models.json" : "mcp.json", field = type === "provider" ? "providers" : "mcpServers";
  const account = label => type === "provider" ? { baseUrl: `https://${label}.invalid`, models: [{ id: "model", name: label }] } : { url: `https://${label}.invalid` };
  const file = await put(mapped, filename, JSON.stringify({ [field]: { account: account("local") } }));
  const unrelatedId = "33333333-3333-4333-8333-333333333333";
  await catalog(f, [{ id: uuid, rootKind: "external", rootId: "ext", rootPath: parent, relativePath: `ext/${filename}`, path: file, kind: type === "provider" ? "models" : "settings" }], [
    { id: other, type, scope: "ext", key: "account" },
    { id: unrelatedId, type, scope: "ext", key: "unrelated" },
  ]);
  f.manifest.roots.push({ id: "ext", kind: "external", label: "External", originalPath: "foreign" });
  f.options.roots.ext = mapped;
  const incoming = resource(f, filename, type === "provider" ? "models" : "settings", uuid, "ext");
  const body = Buffer.from(JSON.stringify({ [field]: { account: account("incoming") } }));
  f.manifest.entries.push({ path: `ext/${filename}`, rootId: "ext", resourceId: incoming.id, relativePath: filename, kind: incoming.kind, size: body.length, sha256: hash(body) });
  const current = await f.collect(); valid(current);
  const stage = path.join(f.base, "stage"); await fs.mkdir(stage); await fs.writeFile(path.join(stage, "0"), body);
  const prepared = await prepareSnapshot(f.options, f.manifest, stage, current, f.options.roots);
  validateManifest(prepared.manifest);
  const restored = JSON.parse(await fs.readFile(path.join(stage, "0"), "utf8"))[field];
  assert.deepEqual(restored.account, account("local"));
  const alias = Object.keys(restored).find(name => name.startsWith("account-backup-"));
  assert.ok(alias); assert.deepEqual(restored[alias], account("incoming"));
  assert.equal(prepared.nextCatalog.entities.find(e => e.id === other).scope, "ext");
  assert.match(prepared.nextCatalog.entities.find(e => e.id === unrelatedId).scope, /^restore-local-/);
  assert.equal(prepared.nextCatalog.entities.filter(e => e.scope === "ext" && e.type === type).length, 2);
  await verifyRestoreState(current);
});

for (const mode of ["full", "merge"]) test(`${mode} indexOnly indexes opaque bodies and old runtime extras without opening them`, async t => {
  const f = await fixture(t), tool = path.join(f.agent, "extensions/local");
  const body = await put(tool, "main.js", "MAIN");
  const packageFile = await put(tool, "package.json", '{"dependencies":{"unused":"1"}}');
  const extra = await put(tool, "old.txt", "DELETE");
  const runtime = await put(tool, "node_modules/runtime/index.js", "OLD-RUNTIME");
  const runtimeExtra = await put(tool, "node_modules/unused/cache/asset.bin", "OLD-ASSET");
  await put(tool, "cache/ignored.bin", "CACHE"); await put(tool, ".git/config", "GIT");
  const configData = Buffer.from('{"machineId":"RAW","setting":1}');
  const settings = await put(f.agent, "settings.json", configData);
  const models = await put(f.agent, "models.json", '{"providers":{"local":{"models":[{"id":"one"}]}}}');
  const auth = await put(f.agent, "auth.json", '{"local":{"token":"test"}}');
  await catalog(f, [{ id: uuid, rootKind: "agent", path: tool, kind: "extensions" }]);
  const incoming = resource(f, "extensions/local", "extensions");
  resource(f, "settings.json", "settings"); resource(f, "models.json", "models"); resource(f, "auth.json", "auth");
  f.manifest.entries.push({ path: "agent/extensions/local/node_modules/runtime/index.js", rootId: "agent", resourceId: incoming.id,
    relativePath: "extensions/local/node_modules/runtime/index.js", kind: "extensions", size: 3, sha256: hash("NEW") });
  const accesses = guard(t, [body, packageFile, extra, path.join(tool, "node_modules")], ["open", "readFile"]);
  guard(t, [path.join(tool, "cache"), path.join(tool, ".git")]);
  const progress = [];
  const current = await f.collect({ mode, indexOnly: true, operationId: "index-plan", progress: p => progress.push(p) });
  assert.equal(current.manifest.snapshot, undefined); assert.equal(current.manifest.formatVersion, 2);
  assert.equal(current.entries.length, current.manifest.entries.length);
  const indexed = restoreStateFiles(current);
  for (const source of [body, packageFile, extra, runtime, runtimeExtra, settings, models, auth, path.join(f.agent, IDENTITY_FILE)]) {
    const item = indexed.find(item => item.source === source), stat = await fs.lstat(source);
    assert.ok(item, source);
    for (const key of ["size", "dev", "ino", "mtimeMs", "ctimeMs"]) assert.equal(item[key], stat[key], key);
    assert.ok(!("sha256" in item)); assert.ok(!("data" in item));
    const root = current.manifest.roots.find(root => root.id === item.rootId);
    assert.equal(path.resolve(root.originalPath, item.relativePath), source);
    assert.ok(current.manifest.resources.some(resource => resource.id === item.resourceId));
  }
  assert.equal(indexed.filter(item => item.source === runtime).length, 1);
  for (const source of [body, packageFile, extra, runtime, runtimeExtra]) assert.ok(!current.entries.some(entry => entry.source === source));
  const captured = current.entries.find(entry => entry.source === settings);
  assert.equal(captured.sha256, hash(configData)); assert.deepEqual(captured.data, configData);
  for (const source of [settings, models, auth, path.join(f.agent, IDENTITY_FILE)]) assert.ok(accesses.some(([method, file]) => method === "open" && file === source));
  assert.ok(decoded(current).entities.some(entity => entity.type === "provider" && entity.key === "local"));
  assert.equal(current.preview.entries, current.entries.length);
  assert.equal(current.preview.bytes, current.entries.reduce((sum, entry) => sum + entry.size, 0));
  assert.ok(progress.length > 0);
  assert.ok(progress.every((p, i) => p.phase === "plan" && p.resource && p.operationId === "index-plan" && p.total === 0 && p.checked === p.completed && (i === 0 || p.checked >= progress[i - 1].checked)));
  assert.equal(progress.at(-1).checked, indexed.length);
  indexed[0].source = "changed"; indexed[0].size = -1; indexed.pop();
  assert.notEqual(restoreStateFiles(current)[0].source, "changed"); assert.notEqual(restoreStateFiles(current)[0].size, -1);
  const readsBeforeVerify = accesses.filter(([method]) => method === "open").length;
  await verifyRestoreState(current);
  assert.ok(accesses.filter(([method]) => method === "open").length > readsBeforeVerify);
});

for (const mode of ["full", "merge"]) test(`${mode} indexOnly keeps cache-only runtime gate without opening dependencies`, async t => {
  const f = await fixture(t), tool = path.join(f.agent, "skills/cache-only");
  await put(tool, "node_modules/runtime/index.js", "EXACT");
  await put(tool, "node_modules/unrelated/index.js", "NEVER");
  await fs.mkdir(path.join(tool, "src/empty"), { recursive: true });
  await put(tool, "cache/ignored", "CACHE");
  await catalog(f, [{ id: uuid, rootKind: "agent", path: tool, kind: "skills" }]);
  resource(f, "skills/cache-only");
  guard(t, [path.join(tool, "node_modules"), path.join(tool, "cache")]);
  const gated = await f.collect({ mode, indexOnly: true });
  assert.ok(!restoreStateFiles(gated).some(item => item.source.startsWith(tool + path.sep)));
  await verifyRestoreState(gated);
});

for (const mode of ["full", "merge"]) test(`${mode} indexOnly explicitly named cache-only runtime file is indexed once without walking siblings`, async t => {
  const f = await fixture(t), tool = path.join(f.agent, "skills/cache-only");
  const exact = await put(tool, "node_modules/runtime/index.js", "EXACT");
  const sibling = await put(tool, "node_modules/unrelated/index.js", "NEVER");
  await catalog(f, [{ id: uuid, rootKind: "agent", path: tool, kind: "skills" }]);
  const incoming = resource(f, "skills/cache-only");
  f.manifest.entries.push({ path: "agent/skills/cache-only/node_modules/runtime/index.js", rootId: "agent", resourceId: incoming.id,
    relativePath: "skills/cache-only/node_modules/runtime/index.js", kind: "skills", size: 3, sha256: hash("NEW") });
  guard(t, [exact], ["open", "readFile"]);
  guard(t, [sibling, path.dirname(sibling)]);
  guard(t, [path.join(tool, "node_modules")], ["readdir"]);
  const current = await f.collect({ mode, indexOnly: true });
  assert.equal(restoreStateFiles(current).filter(item => item.source === exact).length, 1);
  assert.ok(!current.entries.some(entry => entry.source === exact));
  await verifyRestoreState(current);
});

for (const field of ["size", "mtimeMs", "ctimeMs", "dev", "ino"]) test(`indexOnly verification checks opaque ${field} without hashing`, async t => {
  const f = await fixture(t), tool = path.join(f.agent, "skills/local");
  const file = await put(tool, "SKILL.md", "BODY");
  const current = await f.collect({ mode: "full", indexOnly: true });
  guard(t, [file], ["open", "readFile"]);
  const lstat = fs.lstat;
  fs.lstat = async function(name, ...args) {
    const state = await lstat.call(this, name, ...args);
    if (name === file) state[field] = state[field] === 0 ? 1 : 0;
    return state;
  };
  t.after(() => { fs.lstat = lstat; });
  await assert.rejects(verifyRestoreState(current), /source changed/);
});

test("indexOnly rejects opaque file changes and replaced parents without opening bodies", async t => {
  const f = await fixture(t), tool = path.join(f.agent, "skills/local");
  const file = await put(tool, "src/body.js", "BODY");
  const before = await f.collect({ mode: "full", indexOnly: true });
  guard(t, [file], ["open", "readFile"]);
  await fs.writeFile(file, "CHANGED-LENGTH");
  await assert.rejects(verifyRestoreState(before), /source changed/);
  const next = await f.collect({ mode: "full", indexOnly: true });
  await fs.rename(path.dirname(file), path.join(tool, "old-src"));
  await fs.mkdir(path.dirname(file));
  await fs.rename(path.join(tool, "old-src/body.js"), file);
  await assert.rejects(verifyRestoreState(next), /parent changed/);
});

for (const mode of ["full", "merge"]) for (const relative of ["new.js", "src/new.js", "node_modules/runtime/new.js"]) test(`${mode} indexOnly rejects added visited members at ${relative}`, async t => {
  const f = await fixture(t), tool = path.join(f.agent, "extensions/local");
  await put(tool, "main.js", "BODY"); await put(tool, "src/body.js", "SOURCE"); await put(tool, "node_modules/runtime/index.js", "RUNTIME");
  await catalog(f, [{ id: uuid, rootKind: "agent", path: tool, kind: "extensions" }]); resource(f, "extensions/local", "extensions");
  const current = await f.collect({ mode, indexOnly: true });
  guard(t, [tool], ["open", "readFile"]);
  const directory = path.dirname(path.join(tool, relative)), state = await fs.stat(directory);
  await put(tool, relative, "LATER"); await fs.utimes(directory, state.atime, state.mtime);
  await assert.rejects(verifyRestoreState(current), /directory members changed/);
});

test("indexOnly membership verification ignores excluded trees and links without crossing them", async t => {
  const f = await fixture(t), tool = path.join(f.agent, "skills/local"), outside = path.join(f.base, "outside");
  await put(tool, "SKILL.md", "BODY"); await put(outside, "SKILL.md", "OUTSIDE");
  const current = await f.collect({ mode: "full", indexOnly: true });
  await put(tool, "cache/new.js", "CACHE"); await put(tool, ".git/config", "GIT");
  const linked = path.join(tool, "linked"); await fs.symlink(outside, linked, process.platform === "win32" ? "junction" : "dir");
  guard(t, [outside, linked, path.join(tool, "cache"), path.join(tool, ".git")]);
  guard(t, [path.join(tool, "SKILL.md")], ["open", "readFile"]);
  await verifyRestoreState(current);
});

test("indexOnly keeps config and identity hash verification and preserveOnly raw content", async t => {
  const f = await fixture(t), file = await put(f.agent, "settings.json", "{}");
  resource(f, "settings.json", "settings");
  await catalog(f);
  const current = await f.collect({ indexOnly: true });
  const opened = guard(t, [], ["open"]);
  await verifyRestoreState(current);
  for (const source of [file, path.join(f.agent, IDENTITY_FILE)]) assert.ok(opened.some(([method, name]) => method === "open" && name === source));
  await fs.writeFile(file, '{"changed":true}');
  await assert.rejects(verifyRestoreState(current), /changed/);
  const raw = Buffer.from("{broken identity");
  await put(f.agent, IDENTITY_FILE, raw);
  const malformed = await f.collect({ indexOnly: true });
  const retained = malformed.entries.find(entry => entry.preserveOnly);
  assert.ok(retained); assert.equal(retained.sha256, hash(raw));
  assert.ok(restoreStateFiles(malformed).some(item => item.preserveOnly && item.source === path.join(f.agent, IDENTITY_FILE)));
  await verifyRestoreState(malformed);
});

for (const indexOnly of [false, true]) test(`collection mode indexOnly=${indexOnly} keeps default body capture and physical file API compatible`, async t => {
  const f = await fixture(t), file = await put(f.agent, "skills/local/SKILL.md", "BODY");
  const current = await f.collect({ mode: "full", indexOnly });
  const indexed = restoreStateFiles(current).find(item => item.source === file);
  assert.ok(indexed); assert.equal(indexed.size, 4);
  if (!indexOnly) {
    valid(current);
    assert.equal(current.entries.find(entry => entry.source === file).sha256, hash("BODY"));
    assert.equal(current.manifest.snapshot.complete, true); assert.ok(current.manifest.snapshot.categories.length);
  } else assert.ok(!current.entries.some(entry => entry.source === file));
});

test("indexOnly same-name different-identity collision does not enumerate original tool", async t => {
  const f = await fixture(t), tool = path.join(f.agent, "skills/shared");
  await put(tool, "SKILL.md", "LOCAL"); await put(tool, "node_modules/runtime/index.js", "NEVER");
  await catalog(f, [{ id: other, rootKind: "agent", path: tool, kind: "skills" }]); resource(f, "skills/shared");
  guard(t, [path.join(tool, "SKILL.md"), path.join(tool, "node_modules")]);
  guard(t, [tool], ["open", "readFile", "readdir"]);
  const current = await f.collect({ indexOnly: true });
  assert.equal(current.manifest.resources.find(item => item.relativePath === "skills/shared").stableId, other);
  assert.ok(!restoreStateFiles(current).some(item => item.source.startsWith(tool + path.sep)));
  await verifyRestoreState(current);
});

test("indexOnly cancellation propagates before work, after indexed progress and during verification", async t => {
  const f = await fixture(t), file = await put(f.agent, "skills/local/SKILL.md", "BODY");
  guard(t, [file], ["open", "readFile"]);
  const aborted = new AbortController(); aborted.abort();
  await assert.rejects(f.collect({ mode: "full", indexOnly: true, signal: aborted.signal }), { name: "AbortError" });
  const controller = new AbortController(), progress = [];
  await assert.rejects(f.collect({ mode: "full", indexOnly: true, signal: controller.signal, progress: p => { progress.push(p); controller.abort(); } }), { name: "AbortError" });
  assert.equal(progress.length, 1); assert.equal(progress[0].checked, 1);
  const current = await f.collect({ mode: "full", indexOnly: true });
  await assert.rejects(verifyRestoreState(current, aborted.signal), { name: "AbortError" });
});

for (const excessive of ["file", "total"]) test(`indexOnly applies ${excessive} byte limits to metadata without opening files`, async t => {
  const f = await fixture(t), tool = path.join(f.agent, "skills/local");
  const bodies = await Promise.all(["one.bin", "two.bin", "three.bin"].map(name => put(tool, name, "BODY")));
  guard(t, bodies, ["open", "readFile"]);
  const lstat = fs.lstat;
  fs.lstat = async function(name, ...args) {
    const state = await lstat.call(this, name, ...args);
    if (bodies.includes(name)) state.size = (excessive === "file" ? 9 : 6) * 1024 ** 3;
    return state;
  };
  t.after(() => { fs.lstat = lstat; });
  await assert.rejects(f.collect({ mode: "full", indexOnly: true }), excessive === "file" ? /Unsafe restore state source/ : /byte limit exceeded/);
});

for (const target of ["settings.json", IDENTITY_FILE]) test(`indexOnly still hashes captured ${target} even with matching metadata`, async t => {
  const f = await fixture(t);
  await put(f.agent, "settings.json", "{}"); await catalog(f);
  resource(f, "settings.json", "settings");
  const current = await f.collect({ indexOnly: true });
  const source = path.join(f.agent, target), open = fs.open;
  fs.open = async function(name, ...args) {
    const handle = await open.call(this, name, ...args);
    if (name === source) handle.createReadStream = () => (async function* () { yield Buffer.alloc((await handle.stat()).size, 120); })();
    return handle;
  };
  t.after(() => { fs.open = open; });
  await assert.rejects(verifyRestoreState(current), /source changed/);
});

const whereDiagnostic = Buffer.from("d0c5cfa23a20d3c3cce1b9a9b5c4c4a3cabdcedeb7a8d5d2b5bdcec4bcfea1a30d0a", "hex");
for (const mode of ["full", "merge"]) for (const indexOnly of [false, true]) test(`${mode} indexOnly=${indexOnly} observes generated NUL without selecting its bytes`, async t => {
  const f = await fixture(t), tool = path.join(f.agent, "extensions/subagent.disabled");
  const nul = await put(tool, "retired/nested/NUL", whereDiagnostic);
  await put(tool, "index.ts", "BODY");
  await catalog(f, [{id: uuid, rootKind: "agent", path: tool, kind: "extensions"}]);
  resource(f, "extensions/subagent.disabled", "extensions");
  const current = await f.collect({mode, indexOnly}); valid(current);
  assert.ok(!current.entries.some(entry => entry.source === nul));
  assert.ok(!restoreStateFiles(current).some(entry => entry.source === nul));
  assert.ok(current.preview.warnings.some(warning => warning.includes("extensions/subagent.disabled/retired/nested/NUL") && warning.includes("WHERE")));
  const preserved = restoreStatePreservedPaths(current);
  for (let directory = path.dirname(nul); directory !== f.agent; directory = path.dirname(directory)) assert.ok(preserved.includes(directory), directory);
  preserved.length = 0; assert.ok(restoreStatePreservedPaths(current).length > 0);
  await verifyRestoreState(current); assert.deepEqual(await fs.readFile(nul), whereDiagnostic);
});
for (const relative of ["extensions/tool/NUL", "extensions/tool/assets/NUL", "extensions/tool/references/NUL", "extensions/tool/fixtures/NUL", "extensions/tool/examples/NUL", "extensions/tool/CON/NUL"])
  test(`restore state does not relax reserved paths at ${relative}`, async t => {
    const f = await fixture(t);
    await put(f.agent, relative, relative === "extensions/tool/NUL" ? "meaningful data" : whereDiagnostic);
    await assert.rejects(f.collect({mode: "full", indexOnly: true}), /Windows reserved device name/);
  });
for (const name of ["NUL", "CON"]) test(`restore state refuses even empty reserved directory ${name}`, async t => {
  const f = await fixture(t); await fs.mkdir(path.join(f.agent, "extensions/tool", name), {recursive: true});
  await assert.rejects(f.collect({mode: "full", indexOnly: true}), /Windows reserved device name/);
});
for (const mutation of ["content", "link", "parent", "removed"]) test(`skipped diagnostic ${mutation} replacement is detected`, async t => {
  const f = await fixture(t), nul = await put(f.agent, "extensions/tool/NUL", whereDiagnostic);
  const current = await f.collect({mode: "full", indexOnly: true});
  if (mutation === "content") await fs.writeFile(nul, "meaningful data");
  else if (mutation === "removed") await fs.rm(nul);
  else {
    const lstat = fs.lstat;
    fs.lstat = async (file, ...args) => {
      const state = await lstat(file, ...args);
      if (mutation === "link" && file === nul) return Object.assign(Object.create(state), {isSymbolicLink: () => true});
      if (mutation === "parent" && file === path.dirname(nul)) return Object.assign(Object.create(state), {ino: 0});
      return state;
    };
    t.after(() => { fs.lstat = lstat; });
  }
  await assert.rejects(verifyRestoreState(current), /Preserved command output changed|Restore state parent changed/);
});
test("skipped diagnostic content is reclassified even if metadata appears unchanged", async t => {
  const f = await fixture(t), nul = await put(f.agent, "extensions/tool/NUL", whereDiagnostic);
  const current = await f.collect({mode: "full", indexOnly: true}), state = await fs.lstat(nul);
  await fs.writeFile(nul, Buffer.alloc(state.size, 120));
  const lstat = fs.lstat, open = fs.open;
  fs.lstat = async (file, ...args) => file === nul ? state : lstat(file, ...args);
  fs.open = async (file, ...args) => { const handle = await open(file, ...args); if (file === nul) handle.stat = async () => state; return handle; };
  t.after(() => { fs.lstat = lstat; fs.open = open; });
  await assert.rejects(verifyRestoreState(current), /Preserved command output changed/);
});
for (const mode of ["full", "merge"]) test(`${mode} directory membership still detects a newly added NUL`, async t => {
  const f = await fixture(t), tool = path.join(f.agent, "extensions/tool");
  await put(tool, "index.ts", "BODY"); await catalog(f, [{id: uuid, rootKind: "agent", path: tool, kind: "extensions"}]);
  resource(f, "extensions/tool", "extensions");
  const current = await f.collect({mode, indexOnly: true});
  await put(tool, "NUL", whereDiagnostic);
  await assert.rejects(verifyRestoreState(current), /Restore state directory members changed/);
});
test("restore state retains its existing no-follow policy for a NUL link", async t => {
  const f = await fixture(t), nul = await put(f.agent, "extensions/tool/NUL", whereDiagnostic), lstat = fs.lstat;
  fs.lstat = async (file, ...args) => { const state = await lstat(file, ...args); return file === nul ? Object.assign(Object.create(state), {isSymbolicLink: () => true}) : state; };
  t.after(() => { fs.lstat = lstat; });
  const open = fs.open; fs.open = async (file, ...args) => { assert.notEqual(file, nul); return open(file, ...args); };
  t.after(() => { fs.open = open; });
  const current = await f.collect({mode: "full", indexOnly: true});
  assert.ok(!current.entries.some(entry => entry.source === nul));
  assert.ok(!current.preview.warnings.some(warning => warning.includes("Preserved generated command output")));
  assert.ok(!restoreStatePreservedPaths(current).includes(path.dirname(nul)));
});
