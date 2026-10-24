import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test, { after } from "node:test";
import { createJiti } from "jiti";
const base = process.platform === "win32" ? join(process.env.PUBLIC ?? join(dirname(homedir()), "Public"), "Documents") : tmpdir();
const root = mkdtempSync(join(base, "pi-plugin-ecosystem-"));
const agentDir = join(root, "agent"), cwd = join(root, "project"), main = join(root, "dist/main");
const previous = process.env.PI_CODING_AGENT_DIR;
process.env.PI_CODING_AGENT_DIR = agentDir;
const file = (path, content) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, content); return path; };
mkdirSync(agentDir); mkdirSync(cwd);
const manifestPath = file(join(main, "builtin/builtin-plugins.json"), JSON.stringify({ schema: 1, plugins: [{
  id: "future-plugin", name: "Future", packageName: "@fixture/future-plugin", version: "2.0.0", defaultEnabled: true,
  entry: "builtin/future-plugin/dist/extension.js", resources: { extensions: 1, skills: 0, prompts: 0, themes: 0 },
}] }));
file(join(main, "builtin/future-plugin/dist/extension.js"), "export default function() {}");
const options = { manifestPath };
const jiti = createJiti(import.meta.url, { alias: { "@": process.cwd(), "next/server": join(process.cwd(), "desktop/shims/next-server.ts") } });
const { allowFileRoot } = await jiti.import("../../../lib/file-access.ts");
const { trustProject } = await jiti.import("../../../lib/project-trust.ts");
const { readPlugins, mutatePlugins } = await jiti.import("./route.ts");
const { POST: check } = await jiti.import("./check/route.ts");
const { SettingsManager, DefaultPackageManager } = await jiti.import("@earendil-works/pi-coding-agent");
const { filteredSubagentLoaderOptions } = await jiti.import("../../../lib/extension-loader-options.ts");
const { resolvePackageManagerCommand } = await jiti.import("../../../lib/npx.ts");
allowFileRoot(cwd); trustProject(cwd, agentDir);
const settingsPath = scope => scope === "project" ? join(cwd, ".pi/settings.json") : join(agentDir, "settings.json");
const settings = (scope = "global") => JSON.parse(readFileSync(settingsPath(scope), "utf8"));
function seed(global = {}, project = {}) { file(settingsPath("global"), JSON.stringify({ packages: [], ...global })); file(settingsPath("project"), JSON.stringify({ packages: [], ...project })); trustProject(cwd, agentDir); }
function request(action, source, scope = "global") { return new Request("http://localhost/api/plugins", { method: "POST", headers: { host: "localhost", "content-type": "application/json" }, body: JSON.stringify({ cwd, action, source, scope }) }); }
const mutate = (action, source, scope) => mutatePlugins(request(action, source, scope), options);
after(() => { if (previous === undefined) delete process.env.PI_CODING_AGENT_DIR; else process.env.PI_CODING_AGENT_DIR = previous; rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); });

test("fictitious manifest appears, switches preserve settings, and official remove/update reject", async () => {
  seed({ unknown: { keep: 7 }, officialPlugins: { unrelated: false } });
  let listing = await readPlugins(cwd, options);
  assert.equal(listing.packages[0].kind, "official"); assert.equal(listing.packages[0].displayName, "Future");
  for (const action of ["remove", "update", "install"]) assert.equal((await mutate(action, "builtin:future-plugin")).status, 400);
  assert.equal((await mutate("disable", "builtin:future-plugin")).status, 200);
  listing = await readPlugins(cwd, options); assert.equal(listing.packages[0].disabled, true);
  assert.deepEqual(settings().unknown, { keep: 7 }); assert.equal(settings().officialPlugins.unrelated, false);
  assert.equal((await mutate("official-enable", "builtin:future-plugin")).status, 200);
  assert.equal((await mutate("enable", "builtin:future-plugin", "project")).status, 400);
});
test("official same-name user package and standalone copies are hidden and never deleted", async () => {
  const user = join(root, "user-copy");
  file(join(user, "package.json"), JSON.stringify({ name: "@user/future-plugin", pi: { extensions: ["./index.js"] } }));
  file(join(user, "index.js"), 'throw new Error("DO_NOT_IMPORT")');
  const stand = file(join(agentDir, "extensions/future-plugin.js"), 'throw new Error("DO_NOT_IMPORT")');
  seed({ packages: [user] });
  const listing = await readPlugins(cwd, options);
  assert.equal(listing.packages.length, 1); assert.equal(listing.standaloneExtensions.some(e => e.path === stand), false);
  assert.equal((await mutate("remove", user)).status, 400);
  assert.equal(existsSync(user), true); assert.equal(existsSync(stand), true);
});
test("legacy codemode preference is hidden without deletion even when official codemode is disabled", async () => {
  const before = readFileSync(manifestPath, "utf8");
  const pkg = JSON.parse(readFileSync(new URL("../../../builtin/codemode/package.json", import.meta.url), "utf8"));
  const manifest = JSON.parse(before);
  manifest.plugins.push({ id: "codemode", name: "Code Mode", packageName: pkg.name, version: pkg.version, defaultEnabled: true,
    entry: "builtin/codemode/dist/extension.js", aliases: pkg.pi.desktop.aliases, resources: { extensions: 1, skills: 0, prompts: 0, themes: 0 } });
  const legacy = file(join(agentDir, "extensions/codemode-preference.ts"), 'throw new Error("LEGACY_CODEMODE_IMPORTED")');
  file(join(main, "builtin/codemode/dist/extension.js"), "export default function() {}");
  file(manifestPath, JSON.stringify(manifest));
  try {
    for (const enabled of [true, false]) {
      seed({ officialPlugins: { codemode: enabled }, extensions: [legacy] });
      const listing = await readPlugins(cwd, options);
      assert.equal(listing.standaloneExtensions.some(e => e.path === legacy), false);
      assert.equal(listing.packages.some(p => p.source === legacy), false);
      assert.equal(listing.packages.find(p => p.officialId === "codemode").disabled, !enabled);
      assert.equal(readFileSync(legacy, "utf8"), 'throw new Error("LEGACY_CODEMODE_IMPORTED")');
    }
  } finally {
    file(manifestPath, before);
    rmSync(legacy);
    seed();
  }
});
test("git/local removals preserve files and another scope's declaration", async () => {
  const source = join(root, "local-copy"); file(join(source, "package.json"), '{"name":"local-copy"}');
  seed({ packages: [source] }, { packages: [source] });
  assert.equal((await mutate("remove", source)).status, 200);
  assert.equal(existsSync(source), true); assert.deepEqual(settings().packages, []); assert.deepEqual(settings("project").packages, [source]);
  const gitSource = "git:example.invalid/user/local";
  seed({ packages: [gitSource] });
  assert.equal((await mutate("remove", gitSource)).status, 200); assert.deepEqual(settings().packages, []);
});
for (const asDirectory of [false, true]) test("auto-discovered " + (asDirectory ? "directory" : "file") + " removal persists without deleting and prevents loading", async () => {
  const name = asDirectory ? "removed-directory" : "removed-file.js";
  const target = join(agentDir, "extensions", name);
  const path = asDirectory ? join(target, "index.js") : target;
  file(path, 'throw new Error("REMOVED_EXTENSION_IMPORTED")');
  if (asDirectory) file(join(target, "package.json"), JSON.stringify({ name, pi: { extensions: ["./index.js"] } }));
  seed();
  assert.equal((await mutate("remove-extension", target, "project")).status, 404);
  assert.equal((await mutate("remove-extension", agentDir)).status, 404);
  assert.equal((await mutate("remove-extension", target)).status, 200);
  assert.equal(existsSync(path), true);
  const listing = await readPlugins(cwd, options);
  assert.equal(listing.standaloneExtensions.some(e => e.path === path), false);
  const manager = SettingsManager.create(cwd, agentDir, { projectTrusted: true });
  const filtered = await filteredSubagentLoaderOptions({ cwd, agentDir }, manager, options);
  assert.equal(filtered.additionalExtensionPaths.includes(path), false);
  assert.ok(settings().removedLocalExtensions.includes(target));
  rmSync(target, { recursive: true, force: true });
});
test("declared local extension inside auto-discovery directory remains removed after declaration removal", async () => {
  const path = file(join(agentDir, "extensions/declared.js"), 'throw new Error("DECLARED_REMOVED_IMPORTED")');
  seed({ packages: [path] });
  assert.equal((await mutate("remove", path)).status, 200);
  assert.deepEqual(settings().packages, []); assert.equal(existsSync(path), true);
  assert.equal((await readPlugins(cwd, options)).standaloneExtensions.some(e => e.path === path), false);
  const manager = SettingsManager.create(cwd, agentDir, { projectTrusted: true });
  assert.equal((await filteredSubagentLoaderOptions({ cwd, agentDir }, manager, options)).additionalExtensionPaths.includes(path), false);
  rmSync(path);
});
test("missing npm cannot pretend to be npm, and explicit local update/check return 400", async () => {
  const local = join(root, "not-npm"); file(join(local, "package.json"), '{"name":"not-npm"}');
  seed({ packages: [local, "npm:never-installed-fixture"] });
  const listing = await readPlugins(cwd, options);
  assert.equal(listing.packages.find(p => p.source === local).kind, "local");
  assert.equal(listing.packages.find(p => p.source === "npm:never-installed-fixture").kind, "local");
  for (const source of [local, "npm:never-installed-fixture"]) {
    assert.equal((await mutate("update", source)).status, 400);
    assert.equal((await check(request("check", source))).status, 400);
  }
});
test("all-update filters local, git, missing and other scope; exact version stays pinned for checks", async t => {
  const source = "npm:managed-fixture@1.2.3";
  file(join(agentDir, "npm/node_modules/managed-fixture/package.json"), '{"name":"managed-fixture","version":"1.2.3"}');
  const local = join(root, "local-update"); file(join(local, "package.json"), '{"name":"local-update"}');
  seed({ packages: [source, local, "git:example.invalid/user/repo", "npm:missing"] }, { packages: [source] });
  const batches = [];
  t.mock.method(DefaultPackageManager.prototype, "updateConfiguredSources", async sources => batches.push(sources));
  assert.equal((await mutate("update")).status, 200);
  assert.deepEqual(batches.flat(), [{ source, scope: "user" }]);
  const listing = await readPlugins(cwd, options);
  assert.equal(listing.packages.find(p => p.source === source && p.scope === "global").canCheckForUpdates, false);
});
for (const scope of ["global", "project"]) test("path npm update normalizes only selected scope and check/update honor offline in " + scope, async t => {
  const roots = { global: join(agentDir, "npm"), project: join(cwd, ".pi/npm") };
  const sources = Object.fromEntries(Object.entries(roots).map(([key, dir]) => [key, join(dir, "node_modules/path-update")]));
  for (const dir of Object.values(roots)) file(join(dir, "node_modules/path-update/package.json"), JSON.stringify({ name: "path-update", version: "1.0.0" }));
  const unrelated = join(root, "local-not-updated"); file(join(unrelated, "package.json"), '{"name":"local-not-updated"}');
  seed({ packages: [sources.global, unrelated] }, { packages: [sources.project, unrelated] });
  const batches = [];
  t.mock.method(DefaultPackageManager.prototype, "updateConfiguredSources", async sources => batches.push(sources));
  for (const source of [sources[scope], undefined]) {
    assert.equal((await mutate("update", source, scope)).status, 200);
    assert.deepEqual(batches.at(-1), [{ source: "npm:path-update", scope: scope === "global" ? "user" : "project" }]);
  }
  t.mock.restoreAll();
  t.mock.method(DefaultPackageManager.prototype, "runNpmCommand", async () => { throw new Error("OFFLINE_COMMAND_EXECUTED"); });
  t.mock.method(DefaultPackageManager.prototype, "shouldUpdateNpmSource", async () => { throw new Error("OFFLINE_LOOKUP_EXECUTED"); });
  const previous = process.env.PI_OFFLINE;
  try {
    process.env.PI_OFFLINE = "1";
    const response = await check(request("check", sources[scope], scope));
    assert.equal(response.status, 200);
    const { updates } = await response.json();
    assert.equal(updates[0].state, "error"); assert.match(updates[0].message, /PI_OFFLINE/);
    assert.equal(updates[0].source, sources[scope]);
    assert.equal((await mutate("update", sources[scope], scope)).status, 200);
  } finally { if (previous === undefined) delete process.env.PI_OFFLINE; else process.env.PI_OFFLINE = previous; }
  assert.deepEqual(settings(scope).packages, [sources[scope], unrelated]);
  const other = scope === "global" ? "project" : "global";
  assert.deepEqual(settings(other).packages, [sources[other], unrelated]);
});
for (const scope of ["global", "project"]) for (const asPath of [false, true]) test("real SDK npm uninstall removes " + (asPath ? "path" : "npm") + " package + declaration only in " + scope + " scope, offline", async () => {
  const command = resolvePackageManagerCommand("npm", ["--offline", "--ignore-scripts", "--no-audit", "--no-fund"]);
  assert.equal(command.command, process.execPath, "test requires the shipped npm JS entry");
  const npmCommand = [command.command, ...command.args];
  const roots = { global: join(agentDir, "npm"), project: join(cwd, ".pi/npm") };
  const sources = Object.fromEntries(Object.entries(roots).map(([key, target]) => [key, asPath ? join(target, "node_modules/offline-sdk-fixture") : "npm:offline-sdk-fixture"]));
  const source = sources[scope];
  for (const target of Object.values(roots)) {
    file(join(target, "package.json"), JSON.stringify({ name: "offline-root", private: true, dependencies: { "offline-sdk-fixture": "1.0.0", "scope-retained": "1.0.0" } }));
    file(join(target, "node_modules/scope-retained/package.json"), JSON.stringify({ name: "scope-retained", version: "1.0.0", pi: { extensions: [] } }));
    file(join(target, "node_modules/offline-sdk-fixture/package.json"), JSON.stringify({ name: "offline-sdk-fixture", version: "1.0.0", pi: { extensions: [] } }));
    file(join(target, "package-lock.json"), JSON.stringify({ name: "offline-root", lockfileVersion: 3, requires: true, packages: {
      "": { name: "offline-root", dependencies: { "offline-sdk-fixture": "1.0.0", "scope-retained": "1.0.0" } }, "node_modules/offline-sdk-fixture": { version: "1.0.0" }, "node_modules/scope-retained": { version: "1.0.0" },
    } }));
  }
  seed({ packages: [sources.global, "npm:scope-retained"], npmCommand }, { packages: [sources.project, "npm:scope-retained"] });
  const listed = (await readPlugins(cwd, options)).packages.find(p => p.source === source && p.scope === scope);
  assert.equal(listed.kind, "npm"); assert.equal(listed.canCheckForUpdates, true);
  const response = await mutate("remove", source, scope);
  const body = await response.json();
  assert.equal(response.status, 200, JSON.stringify(body));
  const other = scope === "global" ? "project" : "global";
  assert.equal(existsSync(join(roots[scope], "node_modules/offline-sdk-fixture")), false);
  assert.equal(existsSync(join(roots[other], "node_modules/offline-sdk-fixture")), true);
  assert.equal(existsSync(join(roots[scope], "node_modules/scope-retained")), true);
  assert.deepEqual(settings(scope).packages, ["npm:scope-retained"]); assert.deepEqual(settings(other).packages, [sources[other], "npm:scope-retained"]);
  const dependencies = JSON.parse(readFileSync(join(roots[scope], "package.json"), "utf8")).dependencies;
  assert.equal(dependencies["offline-sdk-fixture"], undefined); assert.equal(dependencies["scope-retained"], "1.0.0");
  assert.equal(JSON.parse(readFileSync(join(roots[other], "package.json"), "utf8")).dependencies["offline-sdk-fixture"], "1.0.0");
});
