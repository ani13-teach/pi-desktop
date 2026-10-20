import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { collectBackup } from "./discovery.ts";
import { validateManifest, writeArchive, readArchive } from "./archive.ts";
import { protect } from "./platform.ts";
import { runtimeDependencies } from "./runtime-dependencies.ts";
import { restoreBackup } from "./index.ts";
import { automaticRoot } from "./snapshot-rules.ts";

async function fixture(t, kind = "skills") {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), "pi-runtime-backup-"));
  t.after(() => fs.rm(base, {recursive: true, force: true}));
  const agentDir = path.join(base, "agent"), homeDir = path.join(base, "home"), tool = path.join(agentDir, kind, "tool");
  await fs.mkdir(homeDir); await fs.mkdir(tool, {recursive: true});
  if (kind === "skills") await put(tool, "SKILL.md", "# Runtime test skill");
  return {base, agentDir, homeDir, tool};
}
async function put(base, relative, content) {
  const file = path.join(base, relative); await fs.mkdir(path.dirname(file), {recursive: true});
  await fs.writeFile(file, content); return file;
}
async function pkg(base, relative, manifest = {}) {
  await put(base, relative + "/package.json", JSON.stringify(manifest));
  await put(base, relative + "/index.js", 'throw new Error("Package code must never run");');
}
async function windowsShims(base, command, packagePath, target = "bin/cli.js") {
  const contents = new Map([
    [command, `#!/bin/sh\nexec node "$basedir/../${packagePath}/${target}" "$@"\n`],
    [command + ".cmd", `@ECHO off\r\nnode "%~dp0\\..\\${packagePath.replaceAll("/", "\\")}\\${target.replaceAll("/", "\\")}" %*\r\n`],
    [command + ".ps1", `& node "$PSScriptRoot/../${packagePath}/${target}" $args\r\n`],
  ]);
  for (const [name, content] of contents) await put(base, "node_modules/.bin/" + name, content);
  return contents;
}
async function archivedPackages(f, c) {
  const outputPath = path.join(f.base, "regression.pibak"), stageDir = path.join(f.base, "stage");
  await fs.mkdir(stageDir, {mode: 0o700}); await protect(stageDir, true);
  await writeArchive({outputPath, password: "regression-password", collection: c});
  const inspected = await readArchive({archivePath: outputPath, password: "regression-password", stageDir});
  try {
    const packages = new Map();
    for (const [index, entry] of inspected.manifest.entries.entries()) if (entry.relativePath.endsWith("/package.json"))
      packages.set(path.posix.dirname(entry.relativePath), JSON.parse(await fs.readFile(path.join(stageDir, String(index)), "utf8")));
    return packages;
  } finally { inspected.key.fill(0); }
}
function entries(c) { return c.entries.map(entry => entry.relativePath); }
function resource(c, relative = "skills/tool") { return c.manifest.resources.find(resource => resource.relativePath === relative); }
async function sourceState(base) {
  const result = [];
  async function visit(directory, relative = "") {
    for (const name of (await fs.readdir(directory)).sort()) {
      const p = path.join(directory, name), rel = relative ? relative + "/" + name : name, st = await fs.lstat(p);
      if (st.isSymbolicLink()) result.push([rel, "link", await fs.readlink(p), st.mtimeMs]);
      else if (st.isDirectory()) { result.push([rel, "dir", st.mtimeMs]); await visit(p, rel); }
      else result.push([rel, st.size, st.mtimeMs, createHash("sha256").update(await fs.readFile(p)).digest("hex")]);
    }
  }
  await visit(base); return result;
}

for (const name of ["pi-deep-research", "@juicesharp/rpiv-todo"]) {
  for (const captureUnavailable of [false, true]) test(`a shared module tree containing its own tool remains finite and restorable: ${name}, raw=${captureUnavailable}`, async t => {
    const f = await fixture(t), shared = path.join(f.base, "shared"), plugin = path.join(shared, "node_modules", name);
    const relative = path.basename(plugin), alias = relative + "/node_modules/" + name;
    await pkg(plugin, ".", {name, version: "1.2.3", dependencies: {runtime: "1"}});
    await put(plugin, "SKILL.md", "# Runtime test skill");
    await put(plugin, "assets/cache/data.log", "TOOL ASSET");
    await pkg(shared, "node_modules/runtime", {name: "runtime", version: "1.0.0", dependencies: {[name]: "1"}});
    await put(shared, "node_modules/runtime/assets/cache/data.log", "RUNTIME ASSET");
    for (const marker of [".cache/metadata", ".pnpm/store/asset", ".bin/runtime.cmd"])
      await put(shared, "node_modules/" + marker, "ORIGINAL " + marker);
    const before = await sourceState(shared);
    const c = await collectBackup({...f, captureUnavailable, resourceSnapshot: [{kind: "skills", path: plugin}]});
    assert.deepEqual(c.preview.blockers, []); validateManifest(c.manifest);
    const tool = resource(c, relative);
    assert.equal(tool.availability, "offlineReady");
    assert.ok(c.entries.length < 50);
    assert.ok(Math.max(...entries(c).map(rel => rel.split("/").length)) < 16);
    for (const rel of [relative + "/assets/cache/data.log", alias + "/assets/cache/data.log", relative + "/node_modules/runtime/assets/cache/data.log"])
      assert.ok(entries(c).includes(rel), rel);
    for (const marker of captureUnavailable ? [] : [".cache/metadata", ".pnpm/store/asset", ".bin/runtime.cmd"])
      assert.ok(entries(c).includes(relative + "/node_modules/" + marker), marker);
    assert.deepEqual(await sourceState(shared), before);
    const archived = await archivedPackages(f, c);
    assert.equal(archived.get(alias)?.version, "1.2.3");
    assert.equal(archived.get(relative + "/node_modules/runtime")?.version, "1.0.0");
    // Restore beyond the source module tree so it cannot supply missing dependencies.
    for (const mode of ["full", "merge"]) {
      const target = path.join(f.base, "restored-" + mode), agentDir = path.join(target, "agent"), homeDir = path.join(target, "home");
      for (const dir of [agentDir, homeDir]) await fs.mkdir(dir, {recursive: true});
      const result = await restoreBackup({
        agentDir, homeDir, mode, archivePath: path.join(f.base, "regression.pibak"), password: "regression-password", checkpointPassword: "checkpoint-password",
        configurationConsent: true,
        decisions: c.manifest.resources.map(r => ({resourceId: r.id, conflict: "replace", activation: "enable"})),
      });
      assert.ok(result.restored > 0);
      const restored = path.join(automaticRoot(c.manifest.roots.find(r => r.id === tool.rootId), agentDir, homeDir), relative), runtime = path.join(restored, "node_modules/runtime"), self = path.join(restored, "node_modules", name);
      for (const [from, dependency, expected, version] of [[restored, "runtime", runtime, "1.0.0"], [runtime, name, self, "1.2.3"], [self, "runtime", runtime, "1.0.0"]]) {
        const resolved = createRequire(path.join(from, "index.js")).resolve(dependency + "/package.json");
        assert.equal(resolved, path.join(expected, "package.json"));
        assert.equal(JSON.parse(await fs.readFile(resolved, "utf8")).version, version);
      }
      assert.equal(await fs.readFile(path.join(self, "assets/cache/data.log"), "utf8"), "TOOL ASSET");
      assert.equal(await fs.readFile(path.join(runtime, "assets/cache/data.log"), "utf8"), "RUNTIME ASSET");
      for (const marker of captureUnavailable ? [] : [".cache/metadata", ".pnpm/store/asset", ".bin/runtime.cmd"])
        assert.equal(await fs.readFile(path.join(restored, "node_modules", marker), "utf8"), "ORIGINAL " + marker);
    }
    assert.deepEqual(await sourceState(shared), before);
  });
}

for (const name of ["pi-deep-research", "@juicesharp/rpiv-todo"]) test(`extension sources inside their own shared module tree omit all dependency bodies: ${name}`, async t => {
  const f = await fixture(t, "extensions"), shared = path.join(f.base, "shared"), plugin = path.join(shared, "node_modules", name);
  const relative = path.basename(plugin);
  await pkg(plugin, ".", {name, version: "1.2.3", dependencies: {runtime: "1"}});
  const assets = new Map([
    ["assets/cache/data.log", "TOOL ASSET"],
    ["package-lock.json", '{"lockfileVersion":3}'],
    ["pnpm-lock.yaml", "lockfileVersion: 9"],
    ["yarn.lock", "# LOCK"],
  ]);
  for (const [rel, data] of assets) await put(plugin, rel, data);
  await pkg(shared, "node_modules/runtime", {name: "runtime", dependencies: {[name]: "1"}});
  await put(plugin, "node_modules/private/index.js", "DEPENDENCY");
  await put(plugin, "assets/deep/node_modules/hidden/index.js", "NESTED DEPENDENCY");
  for (const marker of [".cache/metadata", ".pnpm/store/asset", ".bin/runtime.cmd"])
    await put(shared, "node_modules/" + marker, "ORIGINAL " + marker);
  const before = await sourceState(shared), originalOpen = fs.open, originalReadFile = fs.readFile, originalReaddir = fs.readdir;
  const dependencyAccesses = [];
  const forbidden = file => {
    const absolute = path.resolve(String(file)), local = path.relative(plugin, absolute);
    return /(?:^|[\\/])node_modules(?:[\\/]|$)/i.test(local) ||
      (absolute.startsWith(path.join(shared, "node_modules") + path.sep) && local.startsWith(".."));
  };
  fs.open = async (file, ...args) => { if (forbidden(file)) dependencyAccesses.push(["open", String(file)]); return originalOpen(file, ...args); };
  fs.readFile = async (file, ...args) => { if (forbidden(file)) dependencyAccesses.push(["read", String(file)]); return originalReadFile(file, ...args); };
  fs.readdir = async (file, ...args) => { if (forbidden(file)) dependencyAccesses.push(["readdir", String(file)]); return originalReaddir(file, ...args); };
  let c;
  try { c = await collectBackup({...f, resourceSnapshot: [{kind: "extensions", path: plugin}]}); }
  finally { fs.open = originalOpen; fs.readFile = originalReadFile; fs.readdir = originalReaddir; }
  assert.deepEqual(c.preview.blockers, []); validateManifest(c.manifest);
  assert.equal(resource(c, relative).kind, "extensions");
  for (const rel of ["index.js", "package.json", ...assets.keys()])
    assert.ok(entries(c).includes(relative + "/" + rel), rel);
  assert.ok(!entries(c).some(rel => /(?:^|\/)node_modules(?:\/|$)/i.test(rel)));
  assert.deepEqual(dependencyAccesses, []);
  const archived = await archivedPackages(f, c);
  assert.deepEqual([...archived.keys()], [relative]);
  assert.deepEqual(archived.get(relative).dependencies, {runtime: "1"});
  assert.deepEqual(await sourceState(shared), before);
});

test("only the documented host peers are omitted, including exact-name and dependency overrides", () => {
  const all = runtimeDependencies({
    peerDependencies: {"@earendil-works/pi-ai": "*", "@earendil-works/pi-agent-core": "*", "@earendil-works/pi-coding-agent": "*", "@earendil-works/pi-tui": "*", typebox: "*", "@earendil-works/pi-custom": "*", "@sinclair/typebox": "*", "typebox-extra": "*", optionalPeer: "*"},
    dependencies: {typebox: "1", "@earendil-works/pi-ai": "1"},
    peerDependenciesMeta: {optionalPeer: {optional: true}}, optionalDependencies: {optional: "1"},
  });
  assert.deepEqual(all, [
    {name: "typebox", optional: false}, {name: "@earendil-works/pi-ai", optional: false},
    {name: "optional", optional: true}, {name: "@earendil-works/pi-custom", optional: false},
    {name: "@sinclair/typebox", optional: false}, {name: "typebox-extra", optional: false}, {name: "optionalPeer", optional: true},
  ]);
});

test("ordinary exports omit dev-only trees without opening their files and leave sources unchanged", async t => {
  const f = await fixture(t);
  await pkg(f.tool, ".", {dependencies: {runtime: "1"}, devDependencies: {development: "1"}, scripts: {postinstall: "DO-NOT-RUN"}});
  await pkg(f.tool, "node_modules/runtime", {name: "runtime", dependencies: {child: "1"}, devDependencies: {nestedDev: "1"}});
  await pkg(f.tool, "node_modules/child", {name: "child"});
  await pkg(f.tool, "node_modules/development", {name: "development"});
  await pkg(f.tool, "node_modules/runtime/node_modules/nestedDev", {name: "nestedDev"});
  await put(f.tool, "node_modules/runtime/assets/cache/data.log", "NECESSARY ASSET");
  const before = await sourceState(f.base), originalOpen = fs.open, originalReaddir = fs.readdir;
  let devReads = 0, devTraversals = 0;
  const devPath = p => /[\\/]node_modules[\\/](?:development|nestedDev)(?:[\\/]|$)/.test(String(p));
  fs.open = async (p, ...args) => { if (devPath(p)) devReads++; return originalOpen(p, ...args); };
  fs.readdir = async (p, ...args) => { if (devPath(p)) devTraversals++; return originalReaddir(p, ...args); };
  let c;
  try { c = await collectBackup(f); } finally { fs.open = originalOpen; fs.readdir = originalReaddir; }
  assert.deepEqual(c.preview.blockers, []); validateManifest(c.manifest);
  assert.equal(resource(c).availability, "offlineReady");
  assert.ok(entries(c).includes("skills/tool/node_modules/child/index.js"));
  assert.ok(entries(c).includes("skills/tool/node_modules/runtime/assets/cache/data.log"));
  assert.ok(!entries(c).some(rel => /development|nestedDev/.test(rel)));
  assert.equal(devReads, 0); assert.equal(devTraversals, 0);
  assert.deepEqual(await sourceState(f.base), before);
});

test("hoisted, nested versions, scoped packages and cycles keep reachable bounded layouts", async t => {
  const f = await fixture(t), packages = path.join(f.base, "packages"), plugin = path.join(packages, "plugin");
  await pkg(plugin, ".", {dependencies: {a: "1", "@scope/shared": "2"}});
  await put(plugin, "SKILL.md", "# Runtime test skill");
  await pkg(plugin, "node_modules/@scope/shared", {name: "@scope/shared", version: "2"});
  await pkg(packages, "node_modules/a", {name: "a", dependencies: {b: "1", "@scope/shared": "1"}});
  await pkg(packages, "node_modules/a/node_modules/@scope/shared", {name: "@scope/shared", version: "1", dependencies: {a: "1"}});
  await pkg(packages, "node_modules/b", {name: "b", dependencies: {a: "1"}});
  await pkg(packages, "node_modules/development", {name: "development"});
  const before = await sourceState(f.base), c = await collectBackup({...f, resourceSnapshot: [{kind: "skills", path: plugin}]});
  assert.deepEqual(c.preview.blockers, []); validateManifest(c.manifest);
  assert.equal(resource(c, "plugin").availability, "offlineReady");
  for (const rel of ["plugin/node_modules/a/index.js", "plugin/node_modules/b/index.js", "plugin/node_modules/@scope/shared/package.json", "plugin/node_modules/a/node_modules/@scope/shared/package.json"])
    assert.ok(entries(c).includes(rel), rel);
  assert.ok(!entries(c).some(rel => rel.includes("development")));
  assert.equal(entries(c).filter(rel => rel.startsWith("plugin/") && rel.endsWith("package.json")).length, 5);
  assert.ok(Math.max(...entries(c).map(rel => rel.split("/").length)) < 12);
  assert.deepEqual(await sourceState(f.base), before);
});

test("hoisted dependency conflicts get a local version while cycles reuse reachable ancestors", async t => {
  const f = await fixture(t), shared = path.join(f.base, "packages"), plugin = path.join(shared, "plugin");
  await pkg(plugin, ".", {dependencies: {a: "1", x: "2"}});
  await put(plugin, "SKILL.md", "# Runtime test skill");
  await pkg(plugin, "node_modules/x", {name: "x", version: "2"});
  await pkg(shared, "node_modules/a", {name: "a", dependencies: {x: "1"}});
  await pkg(shared, "node_modules/x", {name: "x", version: "1", dependencies: {a: "1"}});
  const c = await collectBackup({...f, resourceSnapshot: [{kind: "skills", path: plugin}]});
  assert.deepEqual(c.preview.blockers, []);
  assert.equal(resource(c, "plugin").availability, "offlineReady");
  const versions = new Map(await Promise.all(c.entries.filter(e => e.relativePath.endsWith("/x/package.json")).map(async e => [e.relativePath, JSON.parse(await fs.readFile(e.source, "utf8")).version])));
  assert.deepEqual([...versions].sort(), [["plugin/node_modules/a/node_modules/x/package.json", "1"], ["plugin/node_modules/x/package.json", "2"]]);
  assert.equal(c.entries.filter(e => e.relativePath.startsWith("plugin/") && e.relativePath.endsWith("package.json")).length, 4);
});

test("required peers and installed optionals are collected; absent optional packages and optional peers stay ready", async t => {
  const f = await fixture(t);
  await pkg(f.tool, ".", {
    dependencies: {"@earendil-works/pi-ai": "1"},
    peerDependencies: {"@earendil-works/pi-tui": "*", typebox: "*", "@earendil-works/pi-custom": "1", "@sinclair/typebox": "1", external: "1", optionalPeer: "1"},
    peerDependenciesMeta: {optionalPeer: {optional: true}},
    optionalDependencies: {present: "1", absent: "1"},
  });
  for (const name of ["@earendil-works/pi-ai", "@earendil-works/pi-custom", "@sinclair/typebox", "external", "present", "@earendil-works/pi-tui", "typebox"])
    await pkg(f.tool, "node_modules/" + name, {name});
  const c = await collectBackup(f);
  assert.deepEqual(c.preview.blockers, []); assert.equal(resource(c).availability, "offlineReady");
  for (const name of ["@earendil-works/pi-ai", "@earendil-works/pi-custom", "@sinclair/typebox", "external", "present"])
    assert.ok(entries(c).includes("skills/tool/node_modules/" + name + "/index.js"), name);
  for (const name of ["@earendil-works/pi-tui", "typebox"])
    assert.ok(!entries(c).some(rel => rel.startsWith("skills/tool/node_modules/" + name + "/")), name);
  assert.ok(!c.preview.warnings.some(w => /unavailable/.test(w)));
});

for (const declaration of ["dependencies", "peerDependencies"]) test(`missing necessary ${declaration} stays requiresReinstall`, async t => {
  const f = await fixture(t); await pkg(f.tool, ".", {[declaration]: {missing: "1"}});
  const c = await collectBackup(f);
  assert.equal(resource(c).availability, "requiresReinstall");
  assert.ok(c.preview.warnings.some(w => /Required runtime dependency/.test(w)));
});

test("rollback capture keeps dev-only contents and nested unknown trees", async t => {
  const f = await fixture(t, "extensions");
  await pkg(f.tool, ".", {dependencies: {runtime: "1"}, devDependencies: {development: "1"}});
  await pkg(f.tool, "node_modules/runtime", {name: "runtime"});
  await pkg(f.tool, "node_modules/development", {name: "development"});
  await put(f.tool, "node_modules/development/node_modules/unknown/cache/data.log", "KEEP ALL BYTES");
  const before = await sourceState(f.base), c = await collectBackup({...f, captureUnavailable: true});
  assert.deepEqual(c.preview.blockers, []); validateManifest(c.manifest);
  assert.ok(entries(c).includes("extensions/tool/node_modules/development/node_modules/unknown/cache/data.log"));
  assert.deepEqual(await sourceState(f.base), before);
});

for (const marker of [".pnpm/store/asset", ".bin/runtime.cmd", "unknown-layout.dat"]) test(`unknown or binary-shim layout retains the full original dependency tree: ${marker}`, async t => {
  const f = await fixture(t);
  await pkg(f.tool, ".", {dependencies: {a: "1"}, devDependencies: {development: "1"}});
  await pkg(f.tool, "node_modules/a", {name: "a", dependencies: {b: "1"}});
  await pkg(f.tool, "node_modules/b", {name: "b", dependencies: {a: "1"}});
  await pkg(f.tool, "node_modules/development", {name: "development"});
  await put(f.tool, "node_modules/" + marker, "ORIGINAL BYTES");
  const before = await sourceState(f.base), c = await collectBackup(f);
  assert.deepEqual(c.preview.blockers, []); validateManifest(c.manifest);
  assert.ok(entries(c).includes("skills/tool/node_modules/development/index.js"));
  assert.ok(entries(c).includes("skills/tool/node_modules/" + marker));
  assert.ok(c.preview.warnings.some(w => /layout retained in full/.test(w)));
  assert.equal(resource(c).availability, "offlineReady");
  assert.deepEqual(await sourceState(f.base), before);
});

test("linked pnpm packages retain store assets and bound symlink cycles", async t => {
  const f = await fixture(t), store = path.join(f.tool, "node_modules/.pnpm"), a = path.join(store, "a@1/node_modules/a"), b = path.join(store, "b@1/node_modules/b");
  await pkg(f.tool, ".", {dependencies: {a: "1"}});
  await pkg(a, ".", {name: "a", dependencies: {b: "1"}});
  await pkg(b, ".", {name: "b", dependencies: {a: "1"}});
  await fs.mkdir(path.join(a, "node_modules")); await fs.mkdir(path.join(b, "node_modules"));
  try {
    for (const [target, link] of [[a, path.join(f.tool, "node_modules/a")], [b, path.join(a, "node_modules/b")], [a, path.join(b, "node_modules/a")]])
      await fs.symlink(target, link, process.platform === "win32" ? "junction" : "dir");
  } catch (error) { if (error.code === "EPERM") { t.skip("Host does not allow links"); return; } throw error; }
  const before = await sourceState(f.base), c = await collectBackup(f);
  assert.deepEqual(c.preview.blockers, []); validateManifest(c.manifest);
  assert.ok(entries(c).some(rel => rel.includes("node_modules/.pnpm/a@1/node_modules/a/index.js")));
  assert.ok(entries(c).includes("skills/tool/node_modules/a/index.js"));
  assert.ok(entries(c).length < 100);
  assert.deepEqual(await sourceState(f.base), before);
});

test("dependency paths into history keep the existing safety boundary", async t => {
  const f = await fixture(t), history = path.join(f.base, "sessions");
  await pkg(f.tool, ".", {dependencies: {unsafe: "1"}});
  await fs.mkdir(path.join(f.tool, "node_modules")); await put(history, "private.jsonl", "PRIVATE HISTORY");
  try { await fs.symlink(history, path.join(f.tool, "node_modules/unsafe"), process.platform === "win32" ? "junction" : "dir"); }
  catch (error) { if (error.code === "EPERM") { t.skip("Host does not allow links"); return; } throw error; }
  const c = await collectBackup(f);
  assert.ok(c.preview.blockers.some(w => /Unsafe runtime dependency boundary/.test(w)));
  assert.ok(!entries(c).some(rel => rel.includes("private.jsonl")));
});

for (const marker of [".bin/a.cmd", ".pnpm/runtime-store/asset"]) test(`hoisted fallback retains sibling module assets: ${marker}`, async t => {
  const f = await fixture(t), shared = path.join(f.base, "packages"), plugin = path.join(shared, "plugin");
  await pkg(plugin, ".", {dependencies: {a: "1"}});
  await put(plugin, "SKILL.md", "# Runtime test skill");
  await pkg(shared, "node_modules/a", {name: "a", dependencies: {b: "1"}});
  await pkg(shared, "node_modules/b", {name: "b", dependencies: {a: "1"}});
  await pkg(shared, "node_modules/development", {name: "development"});
  await put(shared, "node_modules/" + marker, "SIBLING ASSET");
  const before = await sourceState(f.base), c = await collectBackup({...f, resourceSnapshot: [{kind: "skills", path: plugin}]});
  assert.deepEqual(c.preview.blockers, []); validateManifest(c.manifest);
  assert.equal(resource(c, "plugin").availability, "offlineReady");
  assert.ok(entries(c).includes("plugin/node_modules/" + marker));
  assert.ok(entries(c).includes("plugin/node_modules/development/index.js"));
  assert.deepEqual(await sourceState(f.base), before);
});

test("conflicting hoisted fallback trees block rather than overwrite another installed version", async t => {
  const f = await fixture(t), shared = path.join(f.base, "packages"), plugin = path.join(shared, "plugin");
  await pkg(plugin, ".", {dependencies: {a: "1", x: "2"}});
  await put(plugin, "SKILL.md", "# Runtime test skill");
  await pkg(plugin, "node_modules/x", {name: "x", version: "2"});
  await pkg(shared, "node_modules/a", {name: "a", dependencies: {x: "1"}});
  await pkg(shared, "node_modules/x", {name: "x", version: "1"});
  await put(shared, "node_modules/.bin/a.cmd", "SIBLING SHIM");
  const before = await sourceState(f.base), c = await collectBackup({...f, resourceSnapshot: [{kind: "skills", path: plugin}]});
  assert.ok(c.preview.blockers.some(message => /Conflicting runtime dependency/.test(message)));
  const raw = await collectBackup({...f, captureUnavailable: true, resourceSnapshot: [{kind: "skills", path: plugin}]});
  assert.deepEqual(raw.preview.blockers, []);
  assert.ok(entries(raw).includes("plugin/node_modules/x/index.js"));
  assert.ok(entries(raw).includes("plugin/node_modules/a/node_modules/x/index.js"));
  assert.deepEqual(await sourceState(f.base), before);
});

test("standard dev-only tsc/tsx Windows shims do not force full-tree exports; raw capture still keeps them", async t => {
  const f = await fixture(t);
  await pkg(f.tool, ".", {dependencies: {runtime: "1"}, devDependencies: {typescript: "1", "@tools/tsx": "1"}});
  await pkg(f.tool, "node_modules/runtime", {name: "runtime"});
  await pkg(f.tool, "node_modules/typescript", {name: "typescript", bin: {tsc: "./bin/tsc"}});
  await pkg(f.tool, "node_modules/@tools/tsx", {name: "@tools/tsx", bin: "./dist/cli.js"});
  await windowsShims(f.tool, "tsc", "typescript", "bin/tsc");
  await windowsShims(f.tool, "tsx", "@tools/tsx", "dist/cli.js");
  const before = await sourceState(f.base), c = await collectBackup(f);
  assert.deepEqual(c.preview.blockers, []); validateManifest(c.manifest);
  assert.equal(resource(c).availability, "offlineReady");
  assert.ok(!c.preview.warnings.some(message => /layout retained in full/.test(message)));
  assert.ok(!entries(c).some(rel => /(?:\.bin|typescript|@tools\/tsx)/.test(rel)));
  assert.ok(entries(c).includes("skills/tool/node_modules/runtime/index.js"));
  const raw = await collectBackup({...f, captureUnavailable: true});
  assert.deepEqual(raw.preview.blockers, []);
  for (const name of ["tsc", "tsc.cmd", "tsc.ps1", "tsx", "tsx.cmd", "tsx.ps1"])
    assert.ok(entries(raw).includes("skills/tool/node_modules/.bin/" + name), name);
  assert.ok(entries(raw).includes("skills/tool/node_modules/typescript/index.js"));
  assert.deepEqual(await sourceState(f.base), before);
});

test("runtime binary shims preserve all three original files and package assets after the complete closure", async t => {
  const f = await fixture(t), marker = path.join(f.base, "EXECUTED");
  await pkg(f.tool, ".", {dependencies: {runtime: "1"}, devDependencies: {development: "1"}});
  await pkg(f.tool, "node_modules/runtime", {name: "runtime", bin: {run: "./bin/cli.js"}, dependencies: {"@tools/child": "1"}});
  await put(f.tool, "node_modules/runtime/bin/cli.js", `require('node:fs').writeFileSync(${JSON.stringify(marker)}, 'executed')`);
  await put(f.tool, "node_modules/runtime/assets/cache/non-bin.log", "KEEP EVERY PACKAGE ASSET");
  await pkg(f.tool, "node_modules/@tools/child", {name: "@tools/child", bin: "bin/cli.js"});
  await pkg(f.tool, "node_modules/development", {name: "development", bin: {dev: "bin/dev.js"}});
  const expected = new Map([...await windowsShims(f.tool, "run", "runtime"), ...await windowsShims(f.tool, "child", "@tools/child")]);
  await windowsShims(f.tool, "dev", "development", "bin/dev.js");
  const before = await sourceState(f.base), c = await collectBackup(f);
  assert.deepEqual(c.preview.blockers, []); validateManifest(c.manifest);
  assert.equal(resource(c).availability, "offlineReady");
  assert.ok(!entries(c).some(rel => /development|\.bin\/dev/.test(rel)));
  for (const [name, content] of expected) {
    const entry = c.entries.find(entry => entry.relativePath === "skills/tool/node_modules/.bin/" + name);
    assert.ok(entry, name); assert.equal(await fs.readFile(entry.source, "utf8"), content);
    assert.equal(entry.sha256, createHash("sha256").update(content).digest("hex"));
  }
  assert.ok(entries(c).includes("skills/tool/node_modules/runtime/assets/cache/non-bin.log"));
  await assert.rejects(fs.stat(marker), {code: "ENOENT"});
  assert.deepEqual(await sourceState(f.base), before);
});

test("hoisted standard Windows shims are mapped beside selected runtime packages without dev owners", async t => {
  const f = await fixture(t), shared = path.join(f.base, "packages"), plugin = path.join(shared, "plugin");
  await pkg(plugin, ".", {dependencies: {a: "1"}});
  await put(plugin, "SKILL.md", "# Runtime test skill");
  await pkg(shared, "node_modules/a", {name: "a", bin: {run: "bin/cli.js"}, dependencies: {b: "1"}});
  await pkg(shared, "node_modules/b", {name: "b", bin: "bin/cli.js"});
  await pkg(shared, "node_modules/development", {name: "development", bin: {dev: "bin/dev.js"}});
  await windowsShims(shared, "run", "a"); await windowsShims(shared, "b", "b"); await windowsShims(shared, "dev", "development");
  const before = await sourceState(f.base), c = await collectBackup({...f, resourceSnapshot: [{kind: "skills", path: plugin}]});
  assert.deepEqual(c.preview.blockers, []); validateManifest(c.manifest);
  assert.equal(resource(c, "plugin").availability, "offlineReady");
  for (const name of ["run", "run.cmd", "run.ps1", "b", "b.cmd", "b.ps1"])
    assert.ok(entries(c).includes("plugin/node_modules/.bin/" + name), name);
  assert.ok(!entries(c).some(rel => /development|\.bin\/dev/.test(rel)));
  assert.deepEqual(await sourceState(f.base), before);
});

test("duplicate binary ownership conservatively retains the entire tree", async t => {
  const f = await fixture(t);
  await pkg(f.tool, ".", {dependencies: {runtime: "1"}, devDependencies: {development: "1"}});
  for (const name of ["runtime", "development"]) await pkg(f.tool, "node_modules/" + name, {name, bin: {shared: "bin/cli.js"}});
  await windowsShims(f.tool, "shared", "runtime");
  const c = await collectBackup(f);
  assert.deepEqual(c.preview.blockers, []);
  assert.ok(c.preview.warnings.some(message => /layout retained in full/.test(message)));
  assert.ok(entries(c).includes("skills/tool/node_modules/development/index.js"));
  assert.ok(entries(c).includes("skills/tool/node_modules/.bin/shared.cmd"));
});

for (const bin of [{run: "../outside.js"}, {run: "/absolute.js"}, {run: "bin/../cli.js"}, {"bad/command": "bin/cli.js"}]) test(`unsafe bin declaration falls back to the original tree: ${JSON.stringify(bin)}`, async t => {
  const f = await fixture(t);
  await pkg(f.tool, ".", {dependencies: {runtime: "1"}});
  await pkg(f.tool, "node_modules/runtime", {name: "runtime", bin});
  await pkg(f.tool, "node_modules/development", {name: "development"});
  await put(f.tool, "node_modules/.bin/run.cmd", "DO NOT EXECUTE");
  const c = await collectBackup(f);
  assert.deepEqual(c.preview.blockers, []);
  assert.ok(c.preview.warnings.some(message => /layout retained in full/.test(message)));
  assert.ok(entries(c).includes("skills/tool/node_modules/development/index.js"));
});

test("linked binary shim metadata retains the original tree instead of using the regular-file fast path", async t => {
  const f = await fixture(t);
  await pkg(f.tool, ".", {dependencies: {runtime: "1"}});
  await pkg(f.tool, "node_modules/runtime", {name: "runtime", bin: {run: "bin/cli.js"}});
  const target = await put(f.tool, "node_modules/runtime/bin/cli.js", "// LINK TARGET");
  await pkg(f.tool, "node_modules/development", {name: "development"});
  const link = await put(f.tool, "node_modules/.bin/run", "placeholder"), before = await sourceState(f.base);
  // Simulate file-link metadata so this safety check also runs on Windows without symlink privileges.
  const originalLstat = fs.lstat, originalRealpath = fs.realpath, stat = await fs.lstat(link);
  fs.lstat = async (p, ...args) => path.resolve(String(p)) === link ? Object.assign(Object.create(stat), {isSymbolicLink: () => true}) : originalLstat(p, ...args);
  fs.realpath = async (p, ...args) => path.resolve(String(p)) === link ? target : originalRealpath(p, ...args);
  let c;
  try { c = await collectBackup(f); } finally { fs.lstat = originalLstat; fs.realpath = originalRealpath; }
  assert.deepEqual(c.preview.blockers, []);
  assert.ok(c.preview.warnings.some(message => /layout retained in full/.test(message)));
  assert.ok(entries(c).includes("skills/tool/node_modules/development/index.js"));
  assert.deepEqual(await sourceState(f.base), before);
});

for (const captureUnavailable of [false, true]) {
  test(`a tool without package.json retains its dependency tree (captureUnavailable=${captureUnavailable})`, async t => {
    const f = await fixture(t);
    await put(f.tool, "index.js", "throw new Error('Never execute source packages')");
    await pkg(f.tool, "node_modules/@tools/runtime", {name: "@tools/runtime", version: "2.0.0"});
    await put(f.tool, "node_modules/@tools/runtime/assets/cache/data.log", "REQUIRED ASSET");
    await put(f.tool, "node_modules/.bin/runtime.cmd", "DO NOT EXECUTE");
    const before = await sourceState(f.base), c = await collectBackup({...f, captureUnavailable});
    assert.deepEqual(c.preview.blockers, []); validateManifest(c.manifest);
    assert.equal(resource(c).availability, "offlineReady");
    for (const rel of ["node_modules/@tools/runtime/index.js", "node_modules/@tools/runtime/assets/cache/data.log", "node_modules/.bin/runtime.cmd"])
      assert.ok(entries(c).includes("skills/tool/" + rel), rel);
    assert.deepEqual(await sourceState(f.base), before);
    const archived = await archivedPackages(f, c);
    assert.equal(archived.get("skills/tool/node_modules/@tools/runtime")?.version, "2.0.0");
  });
  test(`a cyclic alias keeps its nearest dependency version despite an ancestor shadow (captureUnavailable=${captureUnavailable})`, async t => {
    const f = await fixture(t), shared = path.join(f.base, "shared"), plugin = path.join(shared, "plugin"), b = path.join(shared, "node_modules/B");
    await pkg(plugin, ".", {name: "A", version: "1.0.0", dependencies: {B: "1", x: "2"}});
    await put(plugin, "SKILL.md", "# Runtime test skill");
    await pkg(plugin, "node_modules/x", {name: "x", version: "2.0.0"});
    await pkg(b, ".", {name: "B", version: "1.0.0", dependencies: {A: "1", x: "1"}});
    await pkg(b, "node_modules/x", {name: "x", version: "1.0.0"});
    try { await fs.symlink(plugin, path.join(b, "node_modules/A"), process.platform === "win32" ? "junction" : "dir"); }
    catch (error) { if (error.code === "EPERM") { t.skip("Host does not allow directory links"); return; } throw error; }
    const before = await sourceState(f.base), c = await collectBackup({...f, captureUnavailable, resourceSnapshot: [{kind: "skills", path: plugin}]});
    assert.deepEqual(c.preview.blockers, []); validateManifest(c.manifest);
    assert.equal(resource(c, "plugin").availability, "offlineReady");
    assert.ok(entries(c).includes("plugin/node_modules/B/node_modules/A/node_modules/x/package.json"));
    assert.ok(c.entries.length < 60);
    assert.deepEqual(await sourceState(f.base), before);
    const archived = await archivedPackages(f, c);
    assert.equal(archived.get("plugin/node_modules/x")?.version, "2.0.0");
    assert.equal(archived.get("plugin/node_modules/B/node_modules/x")?.version, "1.0.0");
    assert.equal(archived.get("plugin/node_modules/B/node_modules/A/node_modules/x")?.version, "2.0.0");
    function reachableVersion(from, name) {
      for (let base = from; base === "plugin" || base.startsWith("plugin/"); base = path.posix.dirname(base)) {
        if (path.posix.basename(base) !== "node_modules") {
          const found = archived.get(base + "/node_modules/" + name);
          if (found) return found.version;
        }
        if (base === "plugin") break;
      }
    }
    assert.equal(reachableVersion("plugin", "x"), "2.0.0");
    assert.equal(reachableVersion("plugin/node_modules/B", "x"), "1.0.0");
    assert.equal(reachableVersion("plugin/node_modules/B/node_modules/A", "x"), "2.0.0");
  });
  test(`a cyclic dependency tree without a manifest explicitly blocks (captureUnavailable=${captureUnavailable})`, async t => {
    const f = await fixture(t);
    await put(f.tool, "index.js", "// PRESERVE");
    await fs.mkdir(path.join(f.tool, "node_modules"));
    try { await fs.symlink(f.tool, path.join(f.tool, "node_modules/self"), process.platform === "win32" ? "junction" : "dir"); }
    catch (error) { if (error.code === "EPERM") { t.skip("Host does not allow directory links"); return; } throw error; }
    const before = await sourceState(f.base), c = await collectBackup({...f, captureUnavailable});
    assert.ok(c.preview.blockers.some(message => /Cannot preserve cyclic dependency tree without package configuration/.test(message)));
    assert.ok(c.entries.length < 20);
    assert.deepEqual(await sourceState(f.base), before);
  });
}
