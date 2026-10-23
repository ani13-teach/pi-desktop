import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import test from "node:test";
import { createJiti } from "jiti";
import { ProjectTrustStore, SettingsManager } from "@earendil-works/pi-coding-agent";

const jiti = createJiti(import.meta.url);
const { BUILTIN_AUTOMODE_NAME, BUILTIN_AUTOMODE_PATH, isLegacyAutomodeExtension } = await jiti.import("../lib/automode-builtin.ts");
const { filteredSubagentLoaderOptions } = await jiti.import("../lib/extension-loader-options.ts");
const { FilteredResourceLoader } = await jiti.import("../lib/filtered-resource-loader.ts");
const { ensureLocalPluginInstallation, removeInstalledLocalPlugin } = await jiti.import("../lib/local-plugin-installation.ts");
const run = promisify(execFile);

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), "pi-automode-loader-"));
  const cwd = join(root, "project"), agentDir = join(root, "agent");
  await mkdir(cwd); await mkdir(agentDir);
  const installation = { agentDir, programRoot: resolve("dist/main") };
  await ensureLocalPluginInstallation(installation);
  for (const name of ["pi-shared-extensions", "pi-subagents"]) await removeInstalledLocalPlugin(installation, join(agentDir, "local-plugins", name));
  await rm(join(agentDir, "settings.json"), { force: true });
  const marker = `legacy-automode:${root}`;
  const poison = `globalThis[${JSON.stringify(marker)}] = true; throw new Error("LEGACY_AUTOMODE_IMPORTED"); export default function() {}`;
  const calls = [];
  const options = { cwd, agentDir, settingsManager: SettingsManager.create(cwd, agentDir),
    disabledBuiltinExtensions: ["responses-instructions", "codemode-preference", "model-thinking-memory"],
    noSkills: true, noPromptTemplates: true, noThemes: true, noContextFiles: true,
    extensionFactories: [{ name: BUILTIN_AUTOMODE_NAME, factory(pi) {
      calls.push("builtin");
      pi.on("tool_call", () => undefined);
      pi.registerCommand("automode", { handler: async () => {} });
      pi.registerTool({ name: "automode_inspect", label: "Auto Mode", description: "Inspect", parameters: { type: "object", properties: {} }, execute: async () => ({ content: [] }) });
    } }] };
  t.after(async () => {
    delete globalThis[marker];
    await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });
  const file = async (path, text = poison) => { await mkdir(resolve(path, ".."), { recursive: true }); await writeFile(path, text); return path; };
  return { root, cwd, agentDir, marker, calls, options, file };
}

function assertSingleGuard(loader) {
  const loaded = loader.getExtensions();
  assert.deepEqual(loaded.errors, []);
  const guards = loaded.extensions.filter(entry => entry.path === BUILTIN_AUTOMODE_PATH);
  assert.equal(guards.length, 1);
  assert.equal(loaded.extensions.filter(entry => entry.tools.has("automode_inspect")).length, 1);
  assert.equal(loaded.extensions.filter(entry => entry.commands.has("automode")).length, 1);
  assert.equal(guards[0].handlers.get("tool_call").length, 1);
}

test("old global/project/explicit/package entries never execute on startup or reload", async t => {
  const f = await fixture(t);
  const globalCopy = await f.file(join(f.agentDir, "extensions", "pi-automode", "extensions", "auto-mode.js"));
  await f.file(join(f.agentDir, "extensions", "pi-automode", "package.json"), JSON.stringify({ name: "pi-automode", pi: { extensions: ["./extensions/auto-mode.js"] } }));
  await f.file(join(f.cwd, ".pi", "extensions", "pi-automode", "index.js"));
  const explicit = await f.file(join(f.root, "explicit", "pi-automode", "extensions", "auto-mode.js"));
  const renamed = join(f.root, "renamed-install");
  const packageCopy = await f.file(join(renamed, "src", "entry.js"));
  await f.file(join(renamed, "package.json"), JSON.stringify({ name: "@fixture/pi-automode", pi: { extensions: ["./src/entry.js"] } }));
  const ordinary = await f.file(join(f.agentDir, "extensions", "ordinary.js"), 'export default function(pi) { pi.registerCommand("ordinary", { handler: async () => {} }); }');
  await writeFile(join(f.agentDir, "settings.json"), JSON.stringify({ packages: [renamed], extensions: [explicit, globalCopy] }));
  new ProjectTrustStore(f.agentDir).set(f.cwd, true);
  f.options.additionalExtensionPaths = [explicit, packageCopy];
  const original = [...f.options.additionalExtensionPaths];
  const filtered = await filteredSubagentLoaderOptions(f.options, f.options.settingsManager);
  assert.deepEqual(filtered.additionalExtensionPaths, [ordinary]);
  assert.deepEqual(f.calls, []);
  assert.equal(globalThis[f.marker], undefined);
  const loader = new FilteredResourceLoader(f.options);
  for (let i = 0; i < 2; i++) {
    await loader.reload();
    assertSingleGuard(loader);
    assert.ok(loader.getExtensions().extensions.some(entry => entry.commands.has("ordinary")));
    assert.equal(globalThis[f.marker], undefined);
  }
  assert.equal(f.calls.length, 2);
  assert.deepEqual(f.options.additionalExtensionPaths, original);
});

test("explicit legacy entries are excluded even for noExtensions child policies", async t => {
  const f = await fixture(t);
  const old = await f.file(join(f.root, "pi-automode", "extensions", "auto-mode.js"));
  f.options.noExtensions = true;
  f.options.additionalExtensionPaths = [old];
  const filtered = await filteredSubagentLoaderOptions(f.options, f.options.settingsManager);
  assert.deepEqual(filtered.additionalExtensionPaths, []);
  const loader = new FilteredResourceLoader(f.options);
  await loader.reload();
  assertSingleGuard(loader);
  assert.equal(globalThis[f.marker], undefined);
});

test("renamed links resolve to the old installation before importing", async t => {
  const f = await fixture(t);
  const oldDir = join(f.root, "pi-automode");
  await f.file(join(oldDir, "index.js"));
  const alias = join(f.root, "alias");
  await symlink(oldDir, alias, process.platform === "win32" ? "junction" : "dir");
  const entry = join(alias, "index.js");
  assert.equal(isLegacyAutomodeExtension(entry), true);
  f.options.additionalExtensionPaths = [entry];
  const loader = new FilteredResourceLoader(f.options);
  await loader.reload();
  assertSingleGuard(loader);
  assert.equal(globalThis[f.marker], undefined);
});

test("identity matching is exact and does not claim generic auto-mode extensions", async t => {
  const f = await fixture(t);
  for (const path of ["C:\\Users\\fixture\\PI-AUTOMODE\\extensions\\auto-mode.ts", "/tmp/pi-automode/index.ts", "/tmp/pi-automode.ts"]) {
    assert.equal(isLegacyAutomodeExtension(path), true, path);
  }
  for (const path of ["builtin:pi-automode", BUILTIN_AUTOMODE_PATH, "/tmp/pi-automode-extra/index.ts", "/tmp/auto-mode.ts", "/tmp/my-pi-automode.ts"]) {
    assert.equal(isLegacyAutomodeExtension(path), false, path);
  }
  const unrelated = await f.file(join(f.root, "other-package", "auto-mode.js"), "export default function() {}");
  await f.file(join(f.root, "other-package", "package.json"), JSON.stringify({ name: "pi-automode", pi: { extensions: ["./different.js"] } }));
  assert.equal(isLegacyAutomodeExtension(unrelated), false);
});

test("hosts without the built-in retain the standalone plugin", async t => {
  const f = await fixture(t);
  const old = await f.file(join(f.agentDir, "extensions", "pi-automode", "index.js"), 'export default function(pi) { pi.registerCommand("standalone", { handler: async () => {} }); }');
  f.options.extensionFactories = [];
  const filtered = await filteredSubagentLoaderOptions(f.options, f.options.settingsManager);
  assert.deepEqual(filtered.additionalExtensionPaths, [old]);
  const loader = new FilteredResourceLoader(f.options);
  await loader.reload();
  assert.deepEqual(loader.getExtensions().errors, []);
  assert.equal(loader.getExtensions().extensions[0].commands.has("standalone"), true);
});

test("production builtin keeps original config and one guard under normal and restricted child policies", { timeout: 30000 }, async t => {
  const f = await fixture(t);
  const home = join(f.root, "home");
  const configPath = join(home, ".pi", "agent", "extensions", "pi-automode", "config.json");
  const config = JSON.stringify({ autoMode: { enabled: true, classifierModel: "fixture/mock", classifierReasoningLevel: "low", log: { enabled: false } }, permissions: { deny: ["Bash(never-run-fixture-command)"] } }, null, 2);
  await f.file(configPath, config);
  const legacy = await f.file(join(home, ".pi", "agent", "extensions", "pi-automode", "index.js"));
  const script = `
    import assert from "node:assert/strict";
    import os from "node:os";
    import { readFile } from "node:fs/promises";
    import { createJiti } from "jiti";
    import { SettingsManager } from "@earendil-works/pi-coding-agent";
    const jiti = createJiti(${JSON.stringify(import.meta.url)});
    const { createDesktopSessionExtensions, applyDesktopSessionExtensionPolicy, createAgentExtensionPolicy } = await jiti.import("../lib/desktop-session-extensions.ts");
    const { FilteredResourceLoader } = await jiti.import("../lib/filtered-resource-loader.ts");
    const { BUILTIN_AUTOMODE_PATH } = await jiti.import("../lib/automode-builtin.ts");
    assert.equal(os.homedir(), process.env.USERPROFILE);
    const cwd = ${JSON.stringify(f.cwd)}, agentDir = ${JSON.stringify(f.agentDir)};
    for (const restricted of [false, true]) {
      const settingsManager = SettingsManager.create(cwd, agentDir);
      const options = { cwd, agentDir, settingsManager, noExtensions: restricted, noSkills: true, noPromptTemplates: true, noThemes: true, noContextFiles: true,
        disabledBuiltinExtensions: ["responses-instructions", "codemode-preference", "model-thinking-memory"],
        additionalExtensionPaths: [${JSON.stringify(legacy)}],
        extensionFactories: createDesktopSessionExtensions(cwd, settingsManager, false),
        extensionsOverride: base => applyDesktopSessionExtensionPolicy(base, restricted ? createAgentExtensionPolicy(false, undefined, cwd) : undefined) };
      const loader = new FilteredResourceLoader(options);
      for (let i = 0; i < 2; i++) {
        await loader.reload();
        const loaded = loader.getExtensions();
        assert.deepEqual(loaded.errors, []);
        assert.equal(globalThis[${JSON.stringify(f.marker)}], undefined);
        assert.deepEqual(loaded.extensions.map(e => e.path), [BUILTIN_AUTOMODE_PATH]);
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
