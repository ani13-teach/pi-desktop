import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import test from "node:test";
import { createJiti } from "jiti";
import { createEventBus, DefaultResourceLoader, SettingsManager, ProjectTrustStore } from "@earendil-works/pi-coding-agent";

const jiti = createJiti(import.meta.url);
const { readLocalPluginCatalog: scan, setLocalPluginEnabled: toggle } = await jiti.import("./local-plugin-catalog.ts");
const { filteredSubagentLoaderOptions: filter } = await jiti.import("./extension-loader-options.ts");
const { FilteredResourceLoader } = await jiti.import("./filtered-resource-loader.ts");
const { createDesktopSessionExtensions } = await jiti.import("./desktop-session-extensions.ts");
const { ensureLocalPluginInstallation, removeInstalledLocalPlugin } = await jiti.import("./local-plugin-installation.ts");

async function fixture(t, keepShipped = false) {
  const root = await mkdtemp(join(tmpdir(), "pi-local-catalog-"));
  const cwd = join(root, "project"), agentDir = join(root, "agent"), programRoot = join(root, "program");
  for (const path of [cwd, agentDir, programRoot]) await mkdir(path);
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  const installation = { agentDir, programRoot: resolve("dist/main") };
  await ensureLocalPluginInstallation(installation);
  if (!keepShipped) for (const name of ["pi-shared-extensions", "pi-subagents"]) await removeInstalledLocalPlugin(installation, join(agentDir, "local-plugins", name));
  if (!keepShipped) {
    await rm(join(agentDir, "settings.json"), { force: true });
    await rm(join(agentDir, "local-plugins"), { recursive: true });
  }
  const options = { cwd, agentDir, programRoot };
  const manager = () => SettingsManager.create(cwd, agentDir, { projectTrusted: new ProjectTrustStore(agentDir).get(cwd) === true });
  return { root, cwd, agentDir, programRoot, options, manager };
}
async function pkg(root, name, pi = { extensions: ["./extension.ts"] }, source = 'export default function () { throw new Error("MUST_NOT_EXECUTE_WHILE_SCANNING"); }') {
  const dir = join(root, "local-plugins", name);
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, "package.json"), JSON.stringify({ name, version: "1.0.0", pi }));
  for (const entry of pi.extensions ?? []) {
    if (/^[!+-]/.test(entry) || entry.includes("*")) continue;
    const path = join(dir, entry); await mkdir(join(path, ".."), { recursive: true }); await writeFile(path, source);
  }
  return dir;
}
const extension = dir => join(dir, "extension.ts");
const resourceManifest = { extensions: [], skills: ["./skills/hello/SKILL.md"], prompts: ["./hello.md"], themes: ["./hello.json"] };
async function resourcePackage(root, name) {
  const dir = await pkg(root, name, resourceManifest);
  await mkdir(join(dir, "skills", "hello"), { recursive: true });
  await writeFile(join(dir, "skills", "hello", "SKILL.md"), "---\nname: hello\ndescription: Say hello\n---\nSay hello");
  await writeFile(join(dir, "hello.md"), "Say hello");
  const theme = JSON.parse(await readFile(new URL("./modes/interactive/theme/dark.json", import.meta.resolve("@earendil-works/pi-coding-agent")), "utf8"));
  await writeFile(join(dir, "hello.json"), JSON.stringify({ ...theme, name: "hello" }));
  return dir;
}
function assertHelloResources(loader, dir, enabled) {
  assert.equal(loader.getPrompts().prompts.some(p => p.filePath === join(dir, "hello.md")), enabled);
  assert.equal(loader.getSkills().skills.some(s => s.filePath === join(dir, "skills", "hello", "SKILL.md")), enabled);
  assert.equal(loader.getThemes().themes.some(t => t.sourcePath === join(dir, "hello.json")), enabled);
}

test("program sources are not catalog entries; ordinary user copies need SDK package enablement", async t => {
  const s = await fixture(t);
  const bundled = await pkg(s.programRoot, "never-execute-source");
  const user = await pkg(s.agentDir, "user-random-name");
  let result = await scan(s.options, s.manager());
  assert.equal(result.plugins.some(p => p.path === bundled), false);
  assert.equal(result.isSafePath(extension(bundled)), false);
  assert.equal(result.plugins.find(p => p.path === user).enabled, false);
  result = await toggle(s.options, s.manager(), user, true);
  assert.equal(result.plugins.find(p => p.path === user).enabled, true);
  let saved = JSON.parse(await readFile(join(s.agentDir, "settings.json"), "utf8"));
  assert.deepEqual(saved.packages, [user]); assert.equal(saved.extensions, undefined);
  result = await toggle(s.options, s.manager(), user, false);
  assert.equal(result.plugins.find(p => p.path === user).enabled, false);
  saved = JSON.parse(await readFile(join(s.agentDir, "settings.json"), "utf8"));
  assert.deepEqual(saved.packages[0].extensions, []);
  await assert.rejects(toggle(s.options, s.manager(), s.root, true), /not a valid discovered/);
});

test("project discovery requires explicit project trust and remains opt-in after trust", async t => {
  const s = await fixture(t);
  const project = await pkg(join(s.cwd, ".pi"), "project-only");
  assert.equal((await scan(s.options, s.manager())).plugins.length, 0);
  await assert.rejects(toggle(s.options, s.manager(), project, true), /not a valid discovered/);
  new ProjectTrustStore(s.agentDir).set(s.cwd, true);
  let result = await scan(s.options, s.manager());
  assert.equal(result.plugins[0].enabled, false);
  result = await toggle(s.options, s.manager(), project, true);
  assert.equal(result.plugins[0].enabled, true);
  assert.equal(JSON.parse(await readFile(join(s.cwd, ".pi", "settings.json"), "utf8")).packages[0], project);
});

test("SDK relative bases, resource filters, project autoload:false deltas and explicit negatives are preserved", async t => {
  const s = await fixture(t);
  const bundled = await pkg(s.agentDir, "sdk-filtered", { extensions: ["./extension.ts", "./other.ts"] });
  await mkdir(join(s.cwd, ".pi"));
  await writeFile(join(s.agentDir, "settings.json"), JSON.stringify({ packages: [{ source: relative(s.agentDir, bundled), extensions: ["extension.ts"] }] }));
  await writeFile(join(s.cwd, ".pi", "settings.json"), JSON.stringify({ packages: [{ source: relative(join(s.cwd, ".pi"), bundled), autoload: false, extensions: ["-extension.ts", "+other.ts"] }] }));
  new ProjectTrustStore(s.agentDir).set(s.cwd, true);
  let result = await scan(s.options, s.manager());
  assert.equal(result.plugins[0].extensions.find(e => e.path === extension(bundled)).enabled, false);
  assert.equal(result.plugins[0].extensions.find(e => e.path === join(bundled, "other.ts")).enabled, true);
  await writeFile(join(s.agentDir, "settings.json"), JSON.stringify({ extensions: ["-" + join(bundled, "other.ts")] }));
  result = await scan(s.options, s.manager());
  assert.equal(result.plugins[0].enabled, false);
});

test("malformed manifests, duplicate IDs, escaping declarations and link cycles are diagnosed without import", async t => {
  const s = await fixture(t);
  const bad = await pkg(s.agentDir, "bad");
  await writeFile(join(bad, "package.json"), "{");
  const a = await pkg(s.agentDir, "a", { extensions: ["./extension.ts"], desktop: { entries: [{ path: "./extension.ts", id: "collision" }] } });
  await pkg(s.agentDir, "b", { extensions: ["./extension.ts"], desktop: { entries: [{ path: "./extension.ts", id: "collision" }] } });
  const escaped = await pkg(s.agentDir, "escaped", { extensions: [] });
  await writeFile(join(escaped, "package.json"), JSON.stringify({ name: "escaped", pi: { extensions: ["../escape.ts"] } }));
  const cyclic = await pkg(s.agentDir, "cyclic");
  await symlink(cyclic, join(cyclic, "loop"), process.platform === "win32" ? "junction" : "dir");
  const outside = join(s.root, "outside"); await mkdir(outside);
  await symlink(outside, join(s.agentDir, "local-plugins", "escape-link"), process.platform === "win32" ? "junction" : "dir");
  const result = await scan(s.options, s.manager());
  assert.ok(result.plugins.find(p => p.path === a).errors.some(e => /Duplicate/.test(e)));
  assert.ok(result.diagnostics.some(e => /Recursive/.test(e.message)));
  assert.ok(result.diagnostics.filter(e => /escapes/.test(e.message)).length >= 2);
  assert.ok(result.plugins.every(p => !p.enabled));
  assert.deepEqual(result.resolved.extensions.filter(e => e.enabled && !e.path.startsWith("builtin:")), []);
});

test("escaped configured symlink cannot re-enter through an SDK package declaration", async t => {
  const s = await fixture(t);
  const outside = await pkg(s.root, "outside-package");
  await mkdir(join(s.agentDir, "local-plugins"));
  const link = join(s.agentDir, "local-plugins", "linked");
  await symlink(outside, link, process.platform === "win32" ? "junction" : "dir");
  await writeFile(join(s.agentDir, "settings.json"), JSON.stringify({ packages: [link] }));
  const options = await filter({ cwd: s.cwd, agentDir: s.agentDir, settingsManager: s.manager() }, s.manager(), { programRoot: s.programRoot });
  assert.deepEqual(options.additionalExtensionPaths, []);
});

test("obsolete host metadata does not grant ownership or a separate enable channel", async t => {
  const s = await fixture(t);
  const dir = await pkg(s.agentDir, "ordinary", { extensions: ["./extension.ts"], desktop: {
    entries: [{ path: "./extension.ts", id: "ordinary", hostOwner: "old-owner", legacyBuiltin: "responses-instructions", defaultEnabled: true }]
  } });
  let result = await scan(s.options, s.manager());
  assert.equal(result.plugins[0].enabled, false);
  assert.equal(result.plugins[0].extensions[0].hostManaged, undefined);
  result = await toggle(s.options, s.manager(), dir, true);
  assert.equal(result.plugins[0].enabled, true);
  assert.deepEqual(JSON.parse(await readFile(join(s.agentDir, "settings.json"), "utf8")), { packages: [dir] });
});

test("multiple enabled catalog executors fail before import and disabled provider stays disabled", async t => {
  const s = await fixture(t);
  const manifest = { extensions: ["./extension.ts"], desktop: { subagents: { protocolVersion: 1, role: "executor" } } };
  const a = await pkg(s.agentDir, "executor-a", manifest), b = await pkg(s.agentDir, "executor-b", manifest);
  const manager = s.manager();
  const options = { cwd: s.cwd, agentDir: s.agentDir, settingsManager: manager, eventBus: createEventBus() };
  assert.deepEqual((await filter(options, manager, { programRoot: s.programRoot })).additionalExtensionPaths, []);
  await toggle(s.options, manager, a, true); await toggle(s.options, manager, b, true);
  await assert.rejects(filter(options, manager, { programRoot: s.programRoot }), /Only one subagent/);
  await toggle(s.options, manager, b, false);
  assert.deepEqual((await filter(options, manager, { programRoot: s.programRoot })).additionalExtensionPaths, [extension(a)]);
});

test("bounded roots reject root junction escape and package count overflow", async t => {
  const s = await fixture(t);
  const outside = join(s.root, "outside"); await mkdir(outside);
  await symlink(outside, join(s.agentDir, "local-plugins"), process.platform === "win32" ? "junction" : "dir");
  let result = await scan(s.options, s.manager());
  assert.ok(result.diagnostics.some(d => /root escapes/.test(d.message)));
  await rm(join(s.agentDir, "local-plugins"));
  await mkdir(join(s.agentDir, "local-plugins"));
  await Promise.all(Array.from({ length: 129 }, (_, i) => mkdir(join(s.agentDir, "local-plugins", String(i)))));
  result = await scan(s.options, s.manager());
  assert.ok(result.diagnostics.some(d => /package limit/.test(d.message)));
});

test("actual host list contains security only; ordinary session helpers execute from the user copy", async t => {
  const s = await fixture(t, true), manager = s.manager();
  const host = createDesktopSessionExtensions(s.cwd, manager);
  assert.deepEqual(host.map(e => e.name), ["pi-desktop-automode"]);
  const result = await filter({ cwd: s.cwd, agentDir: s.agentDir, settingsManager: manager, extensionFactories: host }, manager, { programRoot: resolve("dist/main") });
  const paths = result.additionalExtensionPaths.filter(path => path.includes("pi-shared-extensions"));
  assert.equal(paths.length, 8);
  assert.ok(paths.every(path => path.startsWith(s.agentDir)));
  const loader = new DefaultResourceLoader(result); await loader.reload();
  assert.deepEqual(loader.getExtensions().errors, []);
  const saved = JSON.parse(await readFile(join(s.agentDir, "settings.json"), "utf8"));
  await writeFile(join(s.agentDir, "settings.json"), JSON.stringify({ ...saved, extensions: paths.map(path => "-" + path) }));
  const disabled = await filter({ cwd: s.cwd, agentDir: s.agentDir, settingsManager: manager, extensionFactories: host }, manager, { programRoot: resolve("dist/main") });
  assert.equal(disabled.additionalExtensionPaths.filter(path => path.includes("pi-shared-extensions")).length, 0);
});

test("entry and executor switches write ordinary filters without changing legacy files", async t => {
  const s = await fixture(t);
  const dir = await pkg(s.agentDir, "plain", { extensions: ["./extension.ts"], desktop: { entries: [{ path: "./extension.ts", id: "plain" }] } });
  await toggle(s.options, s.manager(), dir, true, extension(dir));
  let saved = JSON.parse(await readFile(join(s.agentDir, "settings.json"), "utf8"));
  assert.equal(saved.extensions, undefined);
  assert.deepEqual(saved.packages, [{ source: dir, extensions: ["+./extension.ts"] }]);
  const executor = await pkg(s.agentDir, "executor-toggle", { extensions: ["./extension.ts"], desktop: { subagents: { protocolVersion: 1, role: "executor" } } });
  await mkdir(join(s.agentDir, "agents")); const legacyPath = join(s.agentDir, "agents", "settings.json");
  await writeFile(legacyPath, '{"builtInEnabled":false,"maxConcurrent":4}');
  await toggle(s.options, s.manager(), executor, true);
  assert.equal(await readFile(legacyPath, "utf8"), '{"builtInEnabled":false,"maxConcurrent":4}');
  saved = JSON.parse(await readFile(join(s.agentDir, "settings.json"), "utf8"));
  assert.ok(saved.packages.includes(executor)); assert.equal(saved.extensions, undefined);
});

test("non-extension switches update prompts, skills and themes on one SDK loader", async t => {
  const s = await fixture(t);
  const dir = await resourcePackage(s.agentDir, "resource-only");
  const result = await scan(s.options, s.manager());
  assert.deepEqual(result.plugins[0].extensions, []);
  assert.deepEqual(result.plugins[0].resources.map(e => [e.kind, e.enabled]), [["skills", false], ["prompts", false], ["themes", false]]);
  const manager = s.manager();
  const loader = new FilteredResourceLoader({ cwd: s.cwd, agentDir: s.agentDir, settingsManager: manager, noExtensions: true, noContextFiles: true });
  await loader.reload();
  assertHelloResources(loader, dir, false);
  for (const enabled of [true, false, true]) {
    const catalog = await toggle(s.options, manager, dir, enabled);
    assert.ok(catalog.plugins.find(p => p.path === dir).resources.every(r => r.enabled === enabled));
    await loader.reload();
    assertHelloResources(loader, dir, enabled);
  }
});

test("configured package with a newly invalid manifest loses all resources on reload", async t => {
  const s = await fixture(t), dir = await resourcePackage(s.agentDir, "invalidated-resources");
  const manager = s.manager();
  await toggle(s.options, manager, dir, true);
  const options = { cwd: s.cwd, agentDir: s.agentDir, settingsManager: manager, noExtensions: true, noContextFiles: true };
  const loader = new FilteredResourceLoader(options);
  await loader.reload();
  assertHelloResources(loader, dir, true);
  // SDK resource declarations remain valid; catalog-only metadata invalidates the package.
  await writeFile(join(dir, "package.json"), JSON.stringify({ name: "invalidated-resources", pi: { ...resourceManifest, desktop: { entries: "invalid" } } }));
  await manager.reload();
  const catalog = await scan(s.options, manager);
  assert.ok(catalog.plugins.find(p => p.path === dir).errors.some(e => /Invalid pi.desktop.entries/.test(e)));
  for (const kind of ["skills", "prompts", "themes"]) assert.deepEqual(catalog.resolved[kind].filter(entry => entry.path.startsWith(dir)), [], kind);
  const filtered = await filter(options, manager, { programRoot: s.programRoot });
  assert.equal(filtered.noSkills, true);
  assert.equal(filtered.noPromptTemplates, true);
  assert.equal(filtered.noThemes, true);
  for (const key of ["additionalSkillPaths", "additionalPromptTemplatePaths", "additionalThemePaths"]) {
    assert.deepEqual(filtered[key].filter(path => path.startsWith(dir)), [], key);
  }
  await loader.reload();
  assertHelloResources(loader, dir, false);
  assert.deepEqual(loader.getPrompts().diagnostics, []);
  assert.deepEqual(loader.getSkills().diagnostics, []);
  assert.deepEqual(loader.getThemes().diagnostics, []);
  await writeFile(join(dir, "package.json"), JSON.stringify({ name: "invalidated-resources", pi: resourceManifest }));
  await loader.reload();
  assertHelloResources(loader, dir, true);
});
