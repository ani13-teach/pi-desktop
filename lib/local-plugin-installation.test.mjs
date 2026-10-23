import assert from "node:assert/strict";
import fs from "node:fs";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { syncBuiltinESMExports } from "node:module";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { createJiti } from "jiti";
import { DefaultPackageManager, SettingsManager } from "@earendil-works/pi-coding-agent";

const jiti = createJiti(import.meta.url);
const { ensureLocalPluginInstallation: ensure, updateInstalledLocalPlugin: update, removeInstalledLocalPlugin: remove } = await jiti.import("./local-plugin-installation.ts");
const stateName = ".local-plugin-installation.json";
const readJSON = async path => JSON.parse(await readFile(path, "utf8"));
async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), "pi-local-install-"));
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  const agentDir = join(root, "agent"), programRoot = join(root, "program");
  await mkdir(agentDir); await mkdir(programRoot);
  const options = { agentDir, programRoot };
  const settings = () => readJSON(join(agentDir, "settings.json"));
  const state = () => readJSON(join(agentDir, stateName));
  return { root, agentDir, programRoot, options, settings, state };
}
async function gift(s, name = "shared", ids = ["responses-instructions", "codemode", "tool-search"]) {
  const path = join(s.programRoot, "local-plugins", name);
  await mkdir(join(path, "dist", "entries"), { recursive: true });
  const entries = ids.map(id => ({ id, path: `./dist/entries/${id}.js` }));
  await writeFile(join(path, "package.json"), JSON.stringify({ name, type: "module", pi: { extensions: entries.map(e => e.path), desktop: { entries } } }));
  await writeFile(join(path, ".pi-local-plugin-build.json"), JSON.stringify({ builder: "pi-local-plugins-v1", complete: true }));
  for (const entry of entries) await writeFile(resolve(path, entry.path), "export default () => 'first';\n");
  return path;
}
const installed = (s, name = "shared") => join(s.agentDir, "local-plugins", name);
async function resolved(s) {
  const manager = SettingsManager.create(s.agentDir, s.agentDir, { projectTrusted: false });
  return new DefaultPackageManager({ cwd: s.agentDir, agentDir: s.agentDir, settingsManager: manager }).resolve(async () => "skip");
}

test("first launch copies real standalone gifts, defaults on, preserves unrelated configuration and is concurrent/idempotent", async t => {
  const s = await fixture(t), source = await gift(s);
  await writeFile(join(s.agentDir, "settings.json"), JSON.stringify({ defaultModel: "keep", custom: { untouched: true }, packages: ["npm:preserve"], extensions: ["-builtin:safety-automode"] }));
  await Promise.all(Array.from({ length: 6 }, () => ensure(s.options)));
  const state = await s.state(), settings = await s.settings();
  assert.equal(state.initialized, true);
  assert.deepEqual(settings.custom, { untouched: true });
  assert.equal(settings.defaultModel, "keep");
  assert.deepEqual(settings.packages, ["npm:preserve", installed(s)]);
  assert.deepEqual(settings.extensions, ["-builtin:safety-automode"]);
  assert.ok((await resolved(s)).extensions.every(e => e.enabled));
  const file = join(installed(s), "dist", "entries", "codemode.js");
  await writeFile(file, "user-edited");
  await writeFile(join(source, "dist", "entries", "codemode.js"), "upgraded-source");
  await ensure(s.options);
  assert.equal(await readFile(file, "utf8"), "user-edited");
  await rm(join(s.programRoot, "local-plugins"), { recursive: true });
  await ensure(s.options); // Subsequent launch doesn't even need the shipped source.
  assert.deepEqual(await s.state(), state);
});

test("previously suppressed session copies migrate to normal editable path filters once", async t => {
  const s = await fixture(t); await gift(s);
  const legacyDir = join(s.agentDir, "extensions", "responses-instructions");
  await mkdir(legacyDir, { recursive: true });
  const file = join(legacyDir, "index.ts");
  await writeFile(file, 'throw new Error("LEGACY_MUST_NOT_EXECUTE");');
  await ensure(s.options);
  assert.ok((await s.settings()).extensions.includes(`-${file}`));
  assert.equal((await resolved(s)).extensions.find(e => e.path === file).enabled, false);
  const manager = SettingsManager.create(s.agentDir, s.agentDir, { projectTrusted: false });
  manager.setExtensionPaths([`+${file}`]); await manager.flush();
  await ensure(s.options);
  assert.equal((await resolved(s)).extensions.find(e => e.path === file).enabled, true);
});

test("independent processes serialize initialization and publish one durable installation", async t => {
  const s = await fixture(t); await gift(s);
  const run = promisify(execFile);
  const code = `import {createJiti} from 'jiti'; const m = await createJiti(import.meta.url).import(${JSON.stringify(fileURLToPath(new URL("./local-plugin-installation.ts", import.meta.url)))}); await m.ensureLocalPluginInstallation(JSON.parse(process.argv[1]));`;
  await Promise.all(Array.from({ length: 3 }, () => run(process.execPath, ["--input-type=module", "--eval", code, JSON.stringify(s.options)], { cwd: fileURLToPath(new URL("../", import.meta.url)), timeout: 30000 })));
  assert.equal((await s.state()).initialized, true);
  assert.deepEqual((await s.settings()).packages, [installed(s)]);
});

test("legacy aliases, package filters and host switches migrate once without changing original config files", async t => {
  const s = await fixture(t), source = await gift(s);
  await gift(s, "pi-subagents", ["pi-subagents"]);
  await mkdir(join(s.agentDir, "agents"));
  await writeFile(join(s.agentDir, "agents", "settings.json"), '{"builtInEnabled":false,"maxConcurrent":7,"custom":"keep"}');
  const configPath = join(s.agentDir, "extensions", "responses-instructions", "config.json");
  await mkdir(join(configPath, ".."), { recursive: true });
  const config = '{"enabled":false,"excludedProviders":["custom-provider"],"unknown":42}';
  await writeFile(configPath, config);
  await writeFile(join(s.agentDir, "settings.json"), JSON.stringify({
    packages: [{ source, extensions: ["**/*", "-entries/codemode.ts", "!builtin:tool-search"], themes: [], custom: "preserve" }, "git:keep"],
    extensions: ["!builtin:responses-instructions", "+builtin:codemode", "-builtin:tool-search", "-builtin:safety-automode"],
  }));
  await ensure(s.options);
  const saved = await s.settings();
  assert.equal(await readFile(configPath, "utf8"), config);
  assert.equal((await readJSON(join(s.agentDir, "agents", "settings.json"))).maxConcurrent, 7);
  assert.equal(saved.packages[0].source, installed(s));
  assert.deepEqual(saved.packages[0].themes, []);
  assert.equal(saved.packages[0].custom, "preserve");
  assert.ok(saved.packages[0].extensions.includes("-./dist/entries/codemode.js"));
  assert.ok(saved.packages[0].extensions.includes("!./dist/entries/tool-search.js"));
  assert.equal(saved.packages[0].extensions.some(filter => filter.includes("builtin:")), false);
  assert.ok(saved.extensions.includes("-builtin:safety-automode"));
  assert.equal(saved.extensions.some(value => /builtin:(?:codemode|responses-instructions|tool-search)/.test(value)), false);
  const result = await resolved(s);
  for (const entry of result.extensions) assert.equal(entry.enabled, false, entry.path);
  const before = await s.settings();
  await writeFile(join(s.agentDir, "agents", "settings.json"), '{"builtInEnabled":true}');
  await ensure(s.options);
  assert.deepEqual(await s.settings(), before);
});

test("explicit updates preserve settings, never run scripts, and stop on modified, added or missing files", async t => {
  const s = await fixture(t), source = await gift(s);
  await ensure(s.options);
  const settings = await s.settings(), target = installed(s), file = join(target, "dist", "entries", "codemode.js");
  await writeFile(join(source, "dist", "entries", "codemode.js"), "export default () => 'new';\n");
  await ensure(s.options);
  assert.match(await readFile(file, "utf8"), /first/);
  await update(s.options, target);
  assert.match(await readFile(file, "utf8"), /new/);
  assert.deepEqual(await s.settings(), settings);
  await writeFile(file, "my-local-changes");
  await assert.rejects(update(s.options, target), /conflict.*local modifications/);
  assert.equal(await readFile(file, "utf8"), "my-local-changes");
  await writeFile(file, "export default () => 'new';\n");
  await writeFile(join(target, "added.txt"), "mine");
  await assert.rejects(update(s.options, target), /conflict/);
  await rm(join(target, "added.txt")); await rm(file);
  await assert.rejects(update(s.options, target), /conflict/);
});

test("explicit remove permits local edits, removes only managed configuration, and never causes reinstall", async t => {
  const s = await fixture(t); await gift(s); await gift(s, "other", ["mcp"]);
  await ensure(s.options);
  await writeFile(join(installed(s), "mine"), "remove explicitly");
  await remove(s.options, installed(s));
  assert.equal(fs.existsSync(installed(s)), false);
  assert.equal((await s.state()).initialized, true);
  assert.equal(Object.hasOwn((await s.state()).installed, "shared"), false);
  assert.deepEqual((await s.settings()).packages, [installed(s, "other")]);
  await Promise.all([ensure(s.options), ensure(s.options)]);
  assert.equal(fs.existsSync(installed(s)), false);
  await assert.rejects(update(s.options, installed(s)), /No managed/);
});

test("missing/unbuilt sources, invalid legacy config and existing user copies fail before completion", async t => {
  const s = await fixture(t);
  await assert.rejects(ensure(s.options), /missing or not independently built/);
  assert.equal(fs.existsSync(join(s.agentDir, stateName)), false);
  const source = await gift(s);
  await writeFile(join(source, ".pi-local-plugin-build.json"), '{"builder":"pi-local-plugins-v1","complete":false}');
  await assert.rejects(ensure(s.options), /Incomplete/);
  await writeFile(join(source, ".pi-local-plugin-build.json"), '{"builder":"pi-local-plugins-v1","complete":true}');
  await writeFile(join(s.agentDir, "settings.json"), '{"extensions":false}');
  await assert.rejects(ensure(s.options), /Invalid extensions/);
  await writeFile(join(s.agentDir, "settings.json"), "{bad");
  await assert.rejects(ensure(s.options), /JSON|Cannot read/);
  await rm(join(s.agentDir, "settings.json"));
  await mkdir(join(s.agentDir, "agents"));
  await writeFile(join(s.agentDir, "agents", "settings.json"), '{"builtInEnabled":"false"}');
  await assert.rejects(ensure(s.options), /Invalid legacy/);
  await rm(join(s.agentDir, "agents", "settings.json"));
  await mkdir(installed(s), { recursive: true });
  await writeFile(join(installed(s), "keep"), "existing-user-copy");
  await assert.rejects(ensure(s.options), /directory conflict/);
  assert.equal(await readFile(join(installed(s), "keep"), "utf8"), "existing-user-copy");
  assert.equal(fs.existsSync(join(s.agentDir, stateName)), false);
});

test("partial copying and settings failures remain retryable without marking installation complete", async t => {
  const s = await fixture(t); await gift(s, "a"); await gift(s, "z");
  const original = fs.cpSync;
  fs.cpSync = (source, ...rest) => { if (String(source).endsWith(`${process.platform === "win32" ? "\\" : "/"}z`)) throw new Error("injected copy failure"); return original(source, ...rest); };
  syncBuiltinESMExports();
  try {
    const injected = await createJiti(import.meta.url, { moduleCache: false, fsCache: false }).import("./local-plugin-installation.ts");
    await assert.rejects(injected.ensureLocalPluginInstallation(s.options), /injected copy failure/);
  }
  finally { fs.cpSync = original; syncBuiltinESMExports(); }
  assert.equal((await s.state()).initialized, false);
  assert.equal(fs.existsSync(installed(s, "a")), true);
  assert.equal(fs.existsSync(installed(s, "z")), false);
  const flush = SettingsManager.prototype.flush;
  SettingsManager.prototype.flush = async function () { await flush.call(this); throw new Error("injected flush failure"); };
  try { await assert.rejects(ensure(s.options), /injected flush failure/); }
  finally { SettingsManager.prototype.flush = flush; }
  assert.equal((await s.state()).initialized, false);
  await ensure(s.options);
  assert.equal((await s.state()).initialized, true);
  assert.deepEqual((await s.settings()).packages, [installed(s, "a"), installed(s, "z")]);
});

test("update/remove reject unregistered paths, directory traversal and tree/root links", async t => {
  const s = await fixture(t); await gift(s); await ensure(s.options);
  const outside = join(s.root, "outside"); await mkdir(outside); await writeFile(join(outside, "keep"), "safe");
  for (const path of [outside, s.agentDir, join(s.agentDir, "local-plugins"), join(installed(s), "dist"), "shared", join(s.agentDir, "local-plugins", "unknown")]) {
    await assert.rejects(update(s.options, path), /No managed/);
    await assert.rejects(remove(s.options, path), /No managed/);
  }
  const link = join(installed(s), "link");
  await symlink(outside, link, "junction");
  await assert.rejects(update(s.options, installed(s)), /symbolic link/);
  await assert.rejects(remove(s.options, installed(s)), /symbolic link/);
  await rm(link);
  await rm(installed(s), { recursive: true });
  await symlink(outside, installed(s), "junction");
  await assert.rejects(update(s.options, installed(s)), /symbolic link/);
  await assert.rejects(remove(s.options, installed(s)), /symbolic link/);
  assert.equal(await readFile(join(outside, "keep"), "utf8"), "safe");
});

test("development root selects built dist artifacts, never raw cross-package TS source", async t => {
  const s = await fixture(t), raw = await gift(s);
  await rm(join(raw, ".pi-local-plugin-build.json"));
  await assert.rejects(ensure(s.options), /not independently built/);
  const built = { ...s, programRoot: join(s.programRoot, "dist", "main") };
  await gift(built);
  await ensure(s.options);
  assert.equal((await s.state()).initialized, true);
});

test("a source-tree link is rejected and does not produce a completion record", async t => {
  const s = await fixture(t), source = await gift(s), outside = join(s.root, "outside");
  await mkdir(outside); await symlink(outside, join(source, "linked"), "junction");
  await assert.rejects(ensure(s.options), /symbolic link/);
  assert.equal(fs.existsSync(join(s.agentDir, stateName)), false);
});

test("durable update/removal journals recover after interrupted renames and settings writes", async t => {
  const s = await fixture(t); const source = await gift(s); await ensure(s.options);
  const originalSave = fs.renameSync;
  let injected = false;
  fs.renameSync = (from, to) => {
    if (!injected && String(from).includes(".local-plugin-stage-") && to === installed(s)) { injected = true; throw new Error("injected rename failure"); }
    return originalSave(from, to);
  };
  await writeFile(join(source, "dist", "entries", "codemode.js"), "new-version");
  syncBuiltinESMExports();
  try {
    const injected = await createJiti(import.meta.url, { moduleCache: false, fsCache: false }).import("./local-plugin-installation.ts");
    await assert.rejects(injected.updateInstalledLocalPlugin(s.options, installed(s)), /injected rename failure/);
  }
  finally { fs.renameSync = originalSave; syncBuiltinESMExports(); }
  assert.equal((await s.state()).transaction.kind, "update");
  assert.equal(fs.existsSync(installed(s)), false);
  await ensure(s.options);
  assert.equal((await s.state()).transaction, undefined);
  assert.equal(await readFile(join(installed(s), "dist", "entries", "codemode.js"), "utf8"), "new-version");
  const flush = SettingsManager.prototype.flush;
  SettingsManager.prototype.flush = async () => { throw new Error("injected removal flush failure"); };
  try { await assert.rejects(remove(s.options, installed(s)), /injected removal flush failure/); }
  finally { SettingsManager.prototype.flush = flush; }
  assert.equal((await s.state()).transaction.kind, "remove");
  await ensure(s.options);
  assert.equal((await s.state()).transaction, undefined);
  assert.equal((await s.state()).initialized, true);
  assert.equal(fs.existsSync(installed(s)), false);
  assert.deepEqual((await s.settings()).packages, []);
});
