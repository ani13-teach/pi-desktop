import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { homedir, tmpdir } from "node:os";
import test from "node:test";
import { createJiti } from "jiti";
import { SettingsManager, DefaultResourceLoader, DefaultPackageManager, ProjectTrustStore } from "@earendil-works/pi-coding-agent";

const jiti = createJiti(import.meta.url);
const api = await jiti.import("./official-plugins.ts");
const { classifyPlugin, managedNpmSource } = await jiti.import("./plugin-classification.ts");
const { filteredSubagentLoaderOptions } = await jiti.import("./extension-loader-options.ts");
const { readAutomodePlugin } = await jiti.import("../app/api/automode/plugin.ts");
function fixture(t) {
  const base = process.platform === "win32" ? join(process.env.PUBLIC ?? join(dirname(homedir()), "Public"), "Documents") : tmpdir();
  const root = mkdtempSync(join(base, "pi-official-"));
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  const oldHome = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };
  process.env.HOME = root; process.env.USERPROFILE = root;
  t.after(() => { for (const [key, value] of Object.entries(oldHome)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; } });
  const cwd = join(root, "project"), agentDir = join(root, "agent"), main = join(root, "dist/main");
  mkdirSync(cwd, { recursive: true }); mkdirSync(agentDir, { recursive: true }); mkdirSync(join(main, "builtin"), { recursive: true });
  const manifestPath = join(main, "builtin/builtin-plugins.json");
  const items = [];
  const file = (path, content) => { mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, content); return path; };
  const plugin = (id, extra = {}) => {
    const entry = "builtin/" + id + "/dist/extension.js";
    file(join(main, entry), 'export default function(pi) { pi.registerCommand("' + id + '", { handler: async () => {} }); }');
    file(join(main, "builtin", id, "package.json"), JSON.stringify({ name: "@official/" + id, pi: { extensions: ["./dist/extension.js"], ...(extra.subagent ? { desktop: { subagents: { protocolVersion: extra.protocolVersion ?? 1, role: "executor" } } } : {}) } }));
    const item = { id, name: id, packageName: "@official/" + id, version: "1.0.0", entry, resources: { extensions: 1, skills: 0, prompts: 0, themes: 0 }, defaultEnabled: true, ...extra };
    items.push(item); save(); return join(main, entry);
  };
  const save = () => file(manifestPath, JSON.stringify({ schema: 1, plugins: items }));
  save();
  return { root, cwd, agentDir, main, manifestPath, file, plugin, items, save,
    options: { manifestPath } };
}
test("manifest path is backend-relative, injectable, and ASAR-unpacked", async t => {
  const f = fixture(t);
  const { pathToFileURL } = await import("node:url");
  assert.equal(api.officialManifestPath({ moduleUrl: pathToFileURL(join(f.main, "backend.mjs")) }), f.manifestPath);
  assert.equal(api.officialManifestPath({ manifestPath: f.manifestPath }), f.manifestPath);
  assert.match(api.officialManifestPath({ moduleUrl: pathToFileURL(join(f.root, "app.asar", "dist/main/backend.mjs")) }), /app\.asar\.unpacked/);
});
test("manifest accepts a future plugin and rejects unsafe IDs, paths, duplicates and symlink escapes", t => {
  const f = fixture(t); f.plugin("future");
  assert.equal(api.readOfficialPlugins(f.options)[0].id, "future");
  const good = structuredClone(f.items[0]);
  for (const patch of [{ id: "../escape" }, { id: "constructor" }, { entry: "builtin/future/../../outside.js" }, { entry: "/outside.js" }]) {
    f.items[0] = { ...good, ...patch }; f.save();
    assert.throws(() => api.readOfficialPlugins(f.options));
  }
  f.items[0] = good; f.items.push(good); f.save();
  assert.throws(() => api.readOfficialPlugins(f.options), /duplicate/i);
  f.items.pop(); f.save();
  const target = join(f.root, "outside");
  f.file(join(target, "escape.js"), "");
  symlinkSync(target, join(f.main, "builtin/future/link"), process.platform === "win32" ? "junction" : "dir");
  f.items[0].entry = "builtin/future/link/escape.js"; f.save();
  assert.throws(() => api.readOfficialPlugins(f.options), /escapes/);
});
test("npm classification needs an existing real directory and exact containment", t => {
  const f = fixture(t); const root = join(f.agentDir, "npm");
  const pkg = join(root, "node_modules/pkg");
  mkdirSync(pkg, { recursive: true });
  const lookalike = join(f.agentDir, "npm-other/pkg"); mkdirSync(lookalike, { recursive: true });
  assert.equal(classifyPlugin(pkg, [root]), "npm");
  assert.equal(classifyPlugin(lookalike, [root]), "local");
  assert.equal(classifyPlugin(undefined, [root]), "local");
  assert.equal(classifyPlugin(join(root, "missing"), [root]), "local");
  const outside = join(f.root, "outside"); mkdirSync(outside);
  const alias = join(root, "node_modules/alias"); symlinkSync(outside, alias, process.platform === "win32" ? "junction" : "dir");
  assert.equal(classifyPlugin(alias, [root]), "local");
});
test("managed npm source rejects redirected, nested and mismatched package identities", t => {
  const f = fixture(t); const root = join(f.agentDir, "npm");
  const target = join(root, "node_modules/retained");
  f.file(join(target, "package.json"), JSON.stringify({ name: "retained" }));
  assert.equal(managedNpmSource(target, root, target), "npm:retained");
  assert.equal(managedNpmSource(target, root, "npm:retained@1.0.0"), "npm:retained@1.0.0");
  const alias = join(root, "node_modules/alias");
  symlinkSync(target, alias, process.platform === "win32" ? "junction" : "dir");
  assert.equal(managedNpmSource(alias, root, alias), undefined);
  const nested = join(target, "node_modules/child");
  f.file(join(nested, "package.json"), JSON.stringify({ name: "child" }));
  assert.equal(managedNpmSource(nested, root, nested), undefined);
  f.file(join(target, "package.json"), JSON.stringify({ name: "other" }));
  assert.equal(managedNpmSource(target, root, target), undefined);
});
test("official switch preserves unknown settings and automode follows the same runtime path", async t => {
  const f = fixture(t); const entry = f.plugin("automode", { aliases: ["pi-automode"] });
  const path = join(f.agentDir, "settings.json");
  f.file(path, JSON.stringify({ mystery: { keep: true }, packages: ["unrelated"], officialPlugins: { future: false } }));
  api.setOfficialPluginEnabled(f.agentDir, "automode", false, f.options);
  const settings = JSON.parse(readFileSync(path));
  assert.deepEqual(settings.mystery, { keep: true }); assert.deepEqual(settings.packages, ["unrelated"]);
  assert.equal(settings.officialPlugins.future, false);
  let status = await readAutomodePlugin(f.cwd, f.agentDir, false, f.options);
  assert.equal(status.enabled, false); assert.deepEqual(status.paths, [entry]);
  api.setOfficialPluginEnabled(f.agentDir, "automode", true, f.options);
  status = await readAutomodePlugin(f.cwd, f.agentDir, false, f.options);
  assert.equal(status.enabled, true);
});
test("official takes precedence before import, stays reserved when disabled, and noExtensions does not widen", async t => {
  const f = fixture(t); const entry = f.plugin("future", { aliases: ["old-future"] });
  const marker = "__official_fixture_" + Date.now();
  const copy = f.file(join(f.agentDir, "extensions/old-future/index.js"), 'globalThis[' + JSON.stringify(marker) + '] = true; throw new Error("SHADOW_IMPORTED");');
  f.file(join(f.agentDir, "extensions/old-future/package.json"), JSON.stringify({ name: "@user/future", pi: { extensions: ["./index.js"] } }));
  const ordinary = f.file(join(f.agentDir, "extensions/ordinary.js"), "export default function() {}");
  const settings = SettingsManager.create(f.cwd, f.agentDir, { projectTrusted: false });
  const options = { cwd: f.cwd, agentDir: f.agentDir, settingsManager: settings, noSkills: true, noPromptTemplates: true, noThemes: true, noContextFiles: true };
  let filtered = await filteredSubagentLoaderOptions(options, settings, f.options);
  assert.deepEqual(filtered.additionalExtensionPaths, [entry, ordinary]);
  const loader = new DefaultResourceLoader(filtered);
  await loader.reload();
  assert.deepEqual(loader.getExtensions().errors, []);
  assert.equal(globalThis[marker], undefined); assert.equal(existsSync(copy), true);
  api.setOfficialPluginEnabled(f.agentDir, "future", false, f.options);
  filtered = await filteredSubagentLoaderOptions(options, settings, f.options);
  assert.deepEqual(filtered.additionalExtensionPaths, [ordinary]);
  api.setOfficialPluginEnabled(f.agentDir, "future", true, f.options);
  filtered = await filteredSubagentLoaderOptions({ ...options, noExtensions: true, additionalExtensionPaths: [ordinary, copy] }, settings, f.options);
  assert.deepEqual(filtered.additionalExtensionPaths, [ordinary]);
  filtered = await filteredSubagentLoaderOptions({ ...options, noExtensions: true, additionalExtensionPaths: [entry] }, settings, f.options);
  assert.deepEqual(filtered.additionalExtensionPaths, [entry]);
});
test("legacy codemode-preference files are reserved before import, including explicit paths and official-off state", async t => {
  const f = fixture(t);
  const pkg = JSON.parse(readFileSync(new URL("../builtin/codemode/package.json", import.meta.url), "utf8"));
  const entry = f.plugin("codemode", { aliases: pkg.pi.desktop.aliases });
  const legacy = ["codemode-preference.ts", "codemode-preference.js"].map(name => f.file(join(f.agentDir, "extensions", name), 'throw new Error("LEGACY_CODEMODE_FACTORY_IMPORTED")'));
  const ordinary = f.file(join(f.agentDir, "extensions/unrelated-preference.ts"), "export default function() {}");
  const settingsManager = SettingsManager.create(f.cwd, f.agentDir, { projectTrusted: false });
  const options = { cwd: f.cwd, agentDir: f.agentDir, settingsManager, noSkills: true, noPromptTemplates: true, noThemes: true, noContextFiles: true, additionalExtensionPaths: legacy };
  for (const enabled of [true, false]) {
    api.setOfficialPluginEnabled(f.agentDir, "codemode", enabled, f.options);
    const filtered = await filteredSubagentLoaderOptions(options, settingsManager, f.options);
    assert.deepEqual(filtered.additionalExtensionPaths, enabled ? [entry, ordinary] : [ordinary]);
    const loader = new DefaultResourceLoader(filtered); await loader.reload();
    assert.deepEqual(loader.getExtensions().errors, []);
    for (const path of legacy) assert.equal(readFileSync(path, "utf8"), 'throw new Error("LEGACY_CODEMODE_FACTORY_IMPORTED")');
  }
});
test("grill official identity shadows installed hashed entries and renamed legacy packages even when disabled", async t => {
  const f = fixture(t);
  const pkg = JSON.parse(readFileSync(new URL("../builtin/pi-grill-me/package.json", import.meta.url), "utf8"));
  const entry = f.plugin("pi-grill-me", { aliases: pkg.pi.desktop.aliases });
  const legacyPaths = [];
  for (const name of ["pi-grill-me", "renamed-grill-copy"]) {
    const dir = join(f.agentDir, "extensions", name);
    const legacy = f.file(join(dir, "dist/extension.24994580.js"), 'throw new Error("LEGACY_GRILL_IMPORTED")');
    f.file(join(dir, "package.json"), JSON.stringify({ name: "@local/pi-desktop-grill-me", type: "module", pi: { extensions: ["./dist/extension.24994580.js"] } }));
    legacyPaths.push(legacy);
  }
  const ordinary = f.file(join(f.agentDir, "extensions/unrelated.js"), "export default function() {}");
  const settingsManager = SettingsManager.create(f.cwd, f.agentDir, { projectTrusted: false });
  for (const enabled of [true, false]) {
    api.setOfficialPluginEnabled(f.agentDir, "pi-grill-me", enabled, f.options);
    for (const explicit of [false, true]) {
      const filtered = await filteredSubagentLoaderOptions({ cwd: f.cwd, agentDir: f.agentDir, settingsManager,
        noSkills: true, noPromptTemplates: true, noThemes: true, noContextFiles: true,
        ...(explicit ? { additionalExtensionPaths: legacyPaths } : {}),
      }, settingsManager, f.options);
      assert.deepEqual(filtered.additionalExtensionPaths, enabled ? [entry, ordinary] : [ordinary]);
      const loader = new DefaultResourceLoader(filtered); await loader.reload();
      assert.deepEqual(loader.getExtensions().errors, []);
      for (const path of legacyPaths) assert.equal(readFileSync(path, "utf8"), 'throw new Error("LEGACY_GRILL_IMPORTED")');
    }
  }
});
test("explicit child whitelist excludes official factories before import", async t => {
  const f = fixture(t); const one = f.plugin("selected"); const excluded = f.plugin("excluded");
  f.file(excluded, 'throw new Error("UNSELECTED_OFFICIAL_IMPORTED")');
  const { createAgentExtensionPolicy } = await jiti.import("./desktop-session-extensions.ts");
  const settingsManager = SettingsManager.create(f.cwd, f.agentDir, { projectTrusted: false });
  const filtered = await filteredSubagentLoaderOptions({ cwd: f.cwd, agentDir: f.agentDir, settingsManager,
    extensionsOverride: createAgentExtensionPolicy(["selected"], undefined, f.cwd), noSkills: true, noPromptTemplates: true, noThemes: true, noContextFiles: true,
  }, settingsManager, f.options);
  assert.deepEqual(filtered.additionalExtensionPaths, [one]);
  const loader = new DefaultResourceLoader(filtered); await loader.reload();
  assert.deepEqual(loader.getExtensions().errors, []); assert.deepEqual(loader.getExtensions().extensions.map(e => e.path), [one]);
});
test("one canonical official full path never admits the other eight same-filename entries or factories", async t => {
  const f = fixture(t);
  const ids = ["automode", "codemode", "pi-mcp", "pi-subagents", "model-thinking-memory", "pi-rpiv-todo", "project-command-bash", "responses-instructions", "pi-tool-search"];
  const marker = "__official_path_" + Date.now();
  t.after(() => { delete globalThis[marker]; });
  for (const id of ids) {
    f.plugin(id);
    const item = f.items.at(-1);
    item.entry = "builtin/" + id + "/extension.ts";
    f.file(join(f.main, item.entry), 'globalThis[' + JSON.stringify(marker) + '] ??= []; globalThis[' + JSON.stringify(marker) + '].push("import:' + id + '"); export default function() { globalThis[' + JSON.stringify(marker) + '].push("factory:' + id + '"); }');
    f.file(join(f.main, "builtin", id, "package.json"), JSON.stringify({ name: "@official/" + id, pi: { extensions: ["./extension.ts"] } }));
  }
  f.save();
  const selected = join(f.main, "builtin/pi-mcp/extension.ts");
  const alias = join(f.root, "mcp-alias");
  symlinkSync(dirname(selected), alias, process.platform === "win32" ? "junction" : "dir");
  const { createAgentExtensionPolicy } = await jiti.import("./desktop-session-extensions.ts");
  const { parseExtensionsSpec } = await jiti.import("./subagent-core/resource-policy.ts");
  assert.equal(parseExtensionsSpec([selected], f.cwd).names.size, 0);
  const settingsManager = SettingsManager.create(f.cwd, f.agentDir, { projectTrusted: false });
  const policy = createAgentExtensionPolicy([join(alias, "extension.ts")], undefined, f.cwd);
  const filtered = await filteredSubagentLoaderOptions({ cwd: f.cwd, agentDir: f.agentDir, settingsManager,
    extensionsOverride: policy, noSkills: true, noPromptTemplates: true, noThemes: true, noContextFiles: true,
  }, settingsManager, f.options);
  assert.deepEqual(filtered.additionalExtensionPaths, [selected]);
  const loader = new DefaultResourceLoader(filtered); await loader.reload();
  assert.deepEqual(loader.getExtensions().errors, []);
  assert.deepEqual(loader.getExtensions().extensions.map(e => e.path), [selected]);
  assert.deepEqual(globalThis[marker], ["import:pi-mcp", "factory:pi-mcp"]);
  const inert = { extensions: ids.map(id => ({ path: join(f.main, "builtin", id, "extension.ts") })), errors: [] };
  assert.deepEqual(createAgentExtensionPolicy(["PI-MCP"], undefined, f.cwd)(inert).extensions.map(e => e.path), [selected]);
  assert.equal(createAgentExtensionPolicy(["*"], [selected], f.cwd)(inert).extensions.length, 8);
});
test("same-name package skills prompts and themes stay shadowed including explicit resources when official is off", async t => {
  const f = fixture(t); f.plugin("reserved");
  const pkg = join(f.root, "renamed-copy");
  const skill = f.file(join(pkg, "skills/blocked/SKILL.md"), "---\nname: blocked\ndescription: blocked\n---\nBlocked");
  const prompt = f.file(join(pkg, "prompts/blocked.md"), "Blocked");
  const dark = JSON.parse(readFileSync(new URL("./modes/interactive/theme/dark.json", import.meta.resolve("@earendil-works/pi-coding-agent")), "utf8"));
  const theme = f.file(join(pkg, "themes/blocked.json"), JSON.stringify({ ...dark, name: "blocked" }));
  f.file(join(pkg, "skills/blocked/package.json"), JSON.stringify({ name: "nested-not-reserved" }));
  f.file(join(pkg, "package.json"), JSON.stringify({ name: "@user/reserved", pi: { skills: ["./skills"], prompts: ["./prompts"], themes: ["./themes"] } }));
  f.file(join(f.agentDir, "settings.json"), JSON.stringify({ packages: [pkg] }));
  const settingsManager = SettingsManager.create(f.cwd, f.agentDir, { projectTrusted: false });
  const unfiltered = await new DefaultPackageManager({ cwd: f.cwd, agentDir: f.agentDir, settingsManager }).resolve(async () => "skip");
  for (const [kind, path] of [["skills", skill], ["prompts", prompt], ["themes", theme]]) {
    assert.ok(unfiltered[kind].some(entry => entry.path === path && entry.enabled), kind + " fixture must be discovered before filtering");
  }
  const baseline = new DefaultResourceLoader({ cwd: f.cwd, agentDir: f.agentDir, settingsManager, noContextFiles: true,
    noExtensions: true, noSkills: true, noPromptTemplates: true, noThemes: true,
    additionalSkillPaths: [skill], additionalPromptTemplatePaths: [prompt], additionalThemePaths: [theme] });
  await baseline.reload();
  assert.equal(baseline.getSkills().skills[0]?.name, "blocked");
  assert.equal(baseline.getPrompts().prompts[0]?.name, "blocked");
  assert.equal(baseline.getThemes().themes[0]?.name, "blocked");
  for (const enabled of [true, false]) {
    api.setOfficialPluginEnabled(f.agentDir, "reserved", enabled, f.options);
    for (const explicit of [false, true]) {
      const filtered = await filteredSubagentLoaderOptions({ cwd: f.cwd, agentDir: f.agentDir, settingsManager, noContextFiles: true,
        ...(explicit ? { additionalSkillPaths: [skill], additionalPromptTemplatePaths: [prompt], additionalThemePaths: [theme] } : {}),
      }, settingsManager, f.options);
      const localSkills = filtered.additionalSkillPaths.filter(path => path.startsWith(f.root));
      assert.deepEqual(localSkills, []); assert.deepEqual(filtered.additionalPromptTemplatePaths, []); assert.deepEqual(filtered.additionalThemePaths, []);
      const loader = new DefaultResourceLoader({ ...filtered, additionalSkillPaths: localSkills }); await loader.reload();
      assert.deepEqual(loader.getSkills().skills, []); assert.deepEqual(loader.getPrompts().prompts, []); assert.deepEqual(loader.getThemes().themes, []);
    }
  }
});
test("subagent protocol v1 and single executor validation survive official injection", async t => {
  const f = fixture(t); f.plugin("executor", { subagent: true });
  const settings = SettingsManager.create(f.cwd, f.agentDir, { projectTrusted: false });
  const options = { cwd: f.cwd, agentDir: f.agentDir, settingsManager: settings };
  assert.equal((await filteredSubagentLoaderOptions(options, settings, f.options)).additionalExtensionPaths.length, 1);
  const dir = join(f.agentDir, "extensions/another");
  f.file(join(dir, "index.js"), "export default function() {}");
  f.file(join(dir, "package.json"), JSON.stringify({ name: "another", pi: { extensions: ["./index.js"], desktop: { subagents: { role: "executor", protocolVersion: 1 } } } }));
  await assert.rejects(filteredSubagentLoaderOptions(options, settings, f.options), /Only one/);
  rmSync(dir, { recursive: true });
  f.file(join(f.main, "builtin/executor/package.json"), JSON.stringify({ name: "@official/executor", pi: { extensions: ["./dist/extension.js"], desktop: { subagents: { role: "executor", protocolVersion: 2 } } } }));
  await assert.rejects(filteredSubagentLoaderOptions(options, settings, f.options), /protocol version/);
});
test("migration only retires program-owned declarations and keeps user names and files", t => {
  const f = fixture(t);
  const stale = join(f.agentDir, "local-plugins/pi-subagents"), user = join(f.root, "user/pi-subagents");
  f.file(join(stale, "package.json"), "{}"); f.file(join(user, "package.json"), '{"name":"pi-subagents"}');
  f.file(join(f.agentDir, ".local-plugin-installation.json"), JSON.stringify({ version: 1, installed: { "pi-subagents": { snapshot: {} } } }));
  const path = join(f.agentDir, "settings.json");
  f.file(path, JSON.stringify({ packages: [stale, user, "npm:pi-subagents"], unknown: 42 }));
  api.migrateLegacyPluginDeclarations(f.cwd, f.agentDir, false, f.options);
  let settings = JSON.parse(readFileSync(path));
  assert.deepEqual(settings.packages, [user, "npm:pi-subagents"]); assert.equal(settings.unknown, 42);
  assert.equal(settings.pluginMigrationNotice, true); assert.equal(existsSync(stale), true);
  api.mutatePluginSettings(path, s => { delete s.pluginMigrationNotice; });
  api.migrateLegacyPluginDeclarations(f.cwd, f.agentDir, false, f.options);
  settings = JSON.parse(readFileSync(path)); assert.equal(settings.pluginMigrationNotice, undefined);
});
