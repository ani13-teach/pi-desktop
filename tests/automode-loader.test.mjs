import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { promisify } from "node:util";
import test from "node:test";
import { build } from "esbuild";
import { ProjectTrustStore, SettingsManager } from "@earendil-works/pi-coding-agent";

// Relocate only the host loader; no plugin or application build is performed.
const harness = await mkdtemp(new URL("../.tmp-automode-loader-", import.meta.url));
const backend = join(harness, "backend.mjs");
await build({ stdin: { contents: 'export { FilteredResourceLoader } from "./filtered-resource-loader.ts"; export { filteredSubagentLoaderOptions } from "./extension-loader-options.ts"; export { matchesOfficialPlugin, readOfficialPlugins } from "./official-plugins.ts";', resolveDir: fileURLToPath(new URL("../lib/", import.meta.url)) },
  outfile: backend, bundle: true, platform: "node", format: "esm", packages: "external", define: { "import.meta.url": JSON.stringify(pathToFileURL(backend).href) } });
const { FilteredResourceLoader, filteredSubagentLoaderOptions, matchesOfficialPlugin, readOfficialPlugins } = await import(pathToFileURL(backend).href);
const run = promisify(execFile);
test.after(() => rm(harness, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), "pi-automode-loader-"));
  const cwd = join(root, "project"), agentDir = join(root, "agent");
  await mkdir(cwd); await mkdir(agentDir);
  const oldHome = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };
  process.env.HOME = root; process.env.USERPROFILE = root;
  const marker = `legacy-automode:${root}`;
  const poison = `globalThis[${JSON.stringify(marker)}] = true; throw new Error("SHADOW_AUTOMODE_IMPORTED"); export default function() {}`;
  const file = async (path, text = poison) => { await mkdir(dirname(path), { recursive: true }); await writeFile(path, text); return path; };
  const entry = await file(join(harness, "builtin/automode/extension.ts"), `export default function(pi) {
    pi.on("tool_call", () => undefined);
    pi.registerCommand("automode", { handler: async () => {} });
    pi.registerTool({ name: "automode_inspect", label: "Auto Mode", description: "Inspect", parameters: { type: "object", properties: {} }, execute: async () => ({ content: [] }) });
  }`);
  await file(join(harness, "builtin/automode/package.json"), JSON.stringify({ name: "@official/automode", pi: { extensions: ["./extension.ts"] } }));
  const manifestPath = join(harness, "builtin/builtin-plugins.json");
  const manifest = { schema: 1, plugins: [{ id: "automode", name: "Auto Mode", packageName: "@official/automode", aliases: ["pi-automode"], version: "1.0.0",
    entry: "builtin/automode/extension.ts", defaultEnabled: true, resources: { extensions: 1, skills: 0, prompts: 0, themes: 0 } }] };
  await file(manifestPath, JSON.stringify(manifest));
  const options = { cwd, agentDir, settingsManager: SettingsManager.create(cwd, agentDir),
    noSkills: true, noPromptTemplates: true, noThemes: true, noContextFiles: true };
  t.after(async () => {
    delete globalThis[marker];
    for (const [key, value] of Object.entries(oldHome)) { if (value === undefined) delete process.env[key]; else process.env[key] = value; }
    await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });
  return { root, cwd, agentDir, marker, options, file, entry, manifestPath, manifest };
}

function assertSingleGuard(loader, entry) {
  const loaded = loader.getExtensions();
  assert.deepEqual(loaded.errors, []);
  const guards = loaded.extensions.filter(e => e.path === entry);
  assert.equal(guards.length, 1);
  assert.equal(loaded.extensions.filter(e => e.tools.has("automode_inspect")).length, 1);
  assert.equal(loaded.extensions.filter(e => e.commands.has("automode")).length, 1);
  assert.equal(guards[0].handlers.get("tool_call").length, 1);
}

test("official automode shadows global/project/explicit/package copies on startup and reload", async t => {
  const f = await fixture(t);
  const globalCopy = await f.file(join(f.agentDir, "extensions/pi-automode/index.js"));
  await f.file(join(f.agentDir, "extensions/pi-automode/package.json"), JSON.stringify({ name: "pi-automode", pi: { extensions: ["./index.js"] } }));
  await f.file(join(f.cwd, ".pi/extensions/pi-automode/index.js"));
  const explicit = await f.file(join(f.root, "explicit/pi-automode/auto-mode.js"));
  const renamed = join(f.root, "renamed-install");
  const packageCopy = await f.file(join(renamed, "src/entry.js"));
  await f.file(join(renamed, "package.json"), JSON.stringify({ name: "@fixture/pi-automode", pi: { extensions: ["./src/entry.js"] } }));
  const ordinary = await f.file(join(f.agentDir, "extensions/ordinary.js"), 'export default function(pi) { pi.registerCommand("ordinary", { handler: async () => {} }); }');
  await writeFile(join(f.agentDir, "settings.json"), JSON.stringify({ packages: [renamed], extensions: [explicit, globalCopy] }));
  new ProjectTrustStore(f.agentDir).set(f.cwd, true);
  f.options.additionalExtensionPaths = [explicit, packageCopy, f.entry, f.entry];
  const original = [...f.options.additionalExtensionPaths];
  assert.deepEqual((await filteredSubagentLoaderOptions(f.options, f.options.settingsManager)).additionalExtensionPaths, [f.entry, ordinary]);
  const loader = new FilteredResourceLoader(f.options);
  for (let i = 0; i < 2; i++) {
    await loader.reload();
    assertSingleGuard(loader, f.entry);
    assert.ok(loader.getExtensions().extensions.some(e => e.commands.has("ordinary")));
    assert.equal(globalThis[f.marker], undefined);
  }
  assert.deepEqual(f.options.additionalExtensionPaths, original);
});

test("noExtensions admits only explicitly selected official entries and never shadow copies", async t => {
  const f = await fixture(t);
  const old = await f.file(join(f.root, "pi-automode/index.js"));
  f.options.noExtensions = true;
  f.options.additionalExtensionPaths = [old];
  const loader = new FilteredResourceLoader(f.options);
  await loader.reload();
  assert.deepEqual(loader.getExtensions().errors, []);
  assert.deepEqual(loader.getExtensions().extensions, []);
  const selected = new FilteredResourceLoader({ ...f.options, additionalExtensionPaths: [old, f.entry, f.entry] });
  await selected.reload();
  assertSingleGuard(selected, f.entry);
  assert.equal(globalThis[f.marker], undefined);
});

test("renamed symlinks match the official alias before importing", async t => {
  const f = await fixture(t);
  const oldDir = join(f.root, "pi-automode");
  await f.file(join(oldDir, "index.js"));
  const alias = join(f.root, "alias");
  await symlink(oldDir, alias, process.platform === "win32" ? "junction" : "dir");
  f.options.additionalExtensionPaths = [join(alias, "index.js")];
  const loader = new FilteredResourceLoader(f.options);
  await loader.reload();
  assertSingleGuard(loader, f.entry);
  assert.equal(globalThis[f.marker], undefined);
});

test("official identities are exact package names and aliases, not generic auto-mode filenames", async t => {
  const f = await fixture(t);
  const official = readOfficialPlugins({ manifestPath: f.manifestPath });
  for (const path of [join(f.root, "pi-automode/index.ts"), join(f.root, "pi-automode.ts"), f.entry]) assert.equal(matchesOfficialPlugin(official, path), true, path);
  for (const name of ["pi-automode-extra", "auto-mode", "my-pi-automode"]) assert.equal(matchesOfficialPlugin(official, join(f.root, name, "index.ts")), false, name);
  const unrelated = await f.file(join(f.root, "renamed/auto-mode.js"), "export default function() {}");
  await f.file(join(f.root, "renamed/package.json"), JSON.stringify({ name: "@user/pi-automode" }));
  assert.equal(matchesOfficialPlugin(official, unrelated), true, "a renamed package still reserves its declared identity");
});

test("reload re-reads official switches and manifests without restoring shadowed copies", async t => {
  const f = await fixture(t);
  const old = await f.file(join(f.agentDir, "extensions/pi-automode/index.js"), 'export default function(pi) { pi.registerCommand("standalone", { handler: async () => {} }); }');
  const loader = new FilteredResourceLoader(f.options);
  await loader.reload(); assertSingleGuard(loader, f.entry);
  await writeFile(join(f.agentDir, "settings.json"), JSON.stringify({ officialPlugins: { automode: false } }));
  await loader.reload();
  assert.deepEqual(loader.getExtensions().errors, []);
  assert.deepEqual(loader.getExtensions().extensions, []);
  await writeFile(f.manifestPath, JSON.stringify({ schema: 1, plugins: [] }));
  await loader.reload();
  assert.deepEqual(loader.getExtensions().errors, []);
  assert.deepEqual(loader.getExtensions().extensions.map(e => e.path), [old]);
  assert.equal(loader.getExtensions().extensions[0].commands.has("standalone"), true);
  await writeFile(f.manifestPath, JSON.stringify(f.manifest));
  await writeFile(join(f.agentDir, "settings.json"), "{}");
  await loader.reload(); assertSingleGuard(loader, f.entry);
});

test("production official automode preserves configuration and one guard under explicit child selection", { timeout: 30000 }, async t => {
  const f = await fixture(t);
  const home = join(f.root, "home");
  const configPath = join(home, ".pi/agent/extensions/pi-automode/config.json");
  const config = JSON.stringify({ autoMode: { enabled: true, classifierModel: "fixture/mock", classifierReasoningLevel: "low", log: { enabled: false } }, permissions: { deny: ["Bash(never-run-fixture-command)"] } }, null, 2);
  await f.file(configPath, config);
  await f.file(f.entry, `export { default } from ${JSON.stringify(fileURLToPath(new URL("../builtin/automode/extension.ts", import.meta.url)))};`);
  const script = `
    import assert from "node:assert/strict";
    import os from "node:os";
    import { readFile } from "node:fs/promises";
    import { createJiti } from "jiti";
    import { DefaultResourceLoader, SettingsManager } from "@earendil-works/pi-coding-agent";
    const jiti = createJiti(${JSON.stringify(import.meta.url)});
    const { filteredSubagentLoaderOptions } = await jiti.import("../lib/extension-loader-options.ts");
    const { createAgentExtensionPolicy } = await jiti.import("../lib/desktop-session-extensions.ts");
    assert.equal(os.homedir(), process.env.USERPROFILE);
    const cwd = ${JSON.stringify(f.cwd)}, agentDir = ${JSON.stringify(f.agentDir)}, entry = ${JSON.stringify(f.entry)};
    for (const restricted of [false, true]) {
      const settingsManager = SettingsManager.create(cwd, agentDir);
      const options = { cwd, agentDir, settingsManager, noExtensions: restricted, noSkills: true, noPromptTemplates: true, noThemes: true, noContextFiles: true,
        additionalExtensionPaths: restricted ? [entry] : [],
        extensionsOverride: createAgentExtensionPolicy(restricted ? [entry] : true, undefined, cwd) };
      for (let i = 0; i < 2; i++) {
        const loader = new DefaultResourceLoader(await filteredSubagentLoaderOptions(options, settingsManager, { manifestPath: ${JSON.stringify(f.manifestPath)} }));
        await loader.reload();
        const loaded = loader.getExtensions();
        assert.deepEqual(loaded.errors, []);
        assert.deepEqual(loaded.extensions.map(e => e.path), [entry]);
        const guard = loaded.extensions[0];
        assert.equal(guard.handlers.get("tool_call").length, 1);
        assert.equal(guard.commands.has("automode"), true);
        const inspect = guard.tools.get("automode_inspect").definition;
        const result = await inspect.execute("fixture", { action: "config" }, undefined, undefined, { cwd, sessionManager: {} });
        assert.equal(result.details.config.enabled, true);
        assert.equal(result.details.config.classifierModel, "fixture/mock");
        assert.equal(result.details.config.classifierReasoningLevel, "low");
        assert.equal(result.details.config.permissionDeny[0].raw, "Bash(never-run-fixture-command)");
        assert.deepEqual(result.details.diagnostics, []);
      }
    }
    assert.equal(await readFile(${JSON.stringify(configPath)}, "utf8"), ${JSON.stringify(config)});
  `;
  const env = { ...process.env, HOME: home, USERPROFILE: home, PI_CODING_AGENT_DIR: f.agentDir };
  delete env.PI_AUTOMODE_SETTINGS_JSON;
  const { stderr } = await run(process.execPath, ["--input-type=module", "-e", script], { cwd: process.cwd(), env, timeout: 25000, maxBuffer: 1024 * 1024 });
  assert.equal(stderr, "");
  assert.equal(await readFile(configPath, "utf8"), config);
});
