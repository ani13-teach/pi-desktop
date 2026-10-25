import assert from "node:assert/strict";
import { access, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { createEventBus, SettingsManager } from "@earendil-works/pi-coding-agent";
import { createOfficialPluginFixture } from "./official-plugin-fixture.mjs";

const pathKeys = ["HOME", "USERPROFILE", "PI_CODING_AGENT_DIR", "PI_CODING_AGENT_SESSION_DIR", "APPDATA", "LOCALAPPDATA", "XDG_CONFIG_HOME"];
const keys = [...pathKeys, "PI_AUTOMODE_SETTINGS_JSON"];
const environment = () => Object.fromEntries(keys.map(key => [key, process.env[key]]));
function restoreEnvironment(values) {
  for (const [key, value] of Object.entries(values)) {
    if (value === undefined) delete process.env[key]; else process.env[key] = value;
  }
}

test("official fixture builds current entries beside default discovery, reloads and restores isolation", async () => {
  const before = environment();
  const fetch = globalThis.fetch;
  const f = await createOfficialPluginFixture();
  try {
    assert.notDeepEqual(environment(), before);
    assert.ok(pathKeys.every(key => resolve(process.env[key]).startsWith(resolve(f.root))));
    assert.equal(process.env.PI_AUTOMODE_SETTINGS_JSON, undefined);
    const manifest = JSON.parse(await readFile(f.manifestPath, "utf8"));
    assert.equal(manifest.schema, 1);
    assert.ok(manifest.plugins.length > 5);
    assert.equal(f.backend.officialManifestPath(), f.manifestPath);
    assert.deepEqual(f.backend.readOfficialPlugins().map(p => p.entry).sort(), Object.values(f.entries).sort());
    for (const entry of Object.values(f.entries)) {
      await access(entry);
      assert.ok(resolve(entry).startsWith(resolve(f.mainDir)), "all runtime entries are compiled inside this fixture, not repository dist");
    }
    await assert.rejects(globalThis.fetch("https://example.invalid"), /Network requests are forbidden/);
    const cwd = join(f.root, "project"); await mkdir(cwd);
    const path = join(f.agentDir, "settings.json");
    await writeFile(path, JSON.stringify({ officialPlugins: { codemode: false } }));
    const settingsManager = SettingsManager.create(cwd, f.agentDir);
    const options = { cwd, agentDir: f.agentDir, settingsManager, eventBus: createEventBus(), noExtensions: true, noSkills: true, noPromptTemplates: true, noThemes: true, noContextFiles: true };
    const closed = await f.backend.filteredSubagentLoaderOptions(options, settingsManager);
    assert.deepEqual(closed.additionalExtensionPaths, []);
    const loader = new f.backend.FilteredResourceLoader({ ...options, additionalExtensionPaths: [f.entries.codemode] });
    await loader.reload();
    assert.deepEqual(loader.getExtensions().extensions, [], "explicit path cannot bypass official disabled switch");
    await writeFile(path, JSON.stringify({ officialPlugins: { codemode: true } }));
    await loader.reload();
    assert.deepEqual(loader.getExtensions().errors, []);
    assert.deepEqual(loader.getExtensions().extensions.map(e => e.path), [f.entries.codemode]);
    await writeFile(path, JSON.stringify({ officialPlugins: { codemode: false } }));
    await loader.reload();
    assert.deepEqual(loader.getExtensions().extensions, [], "reload rediscovers the same manifest and updated switch");
  } finally { await f.dispose(); }
  assert.deepEqual(environment(), before);
  assert.equal(globalThis.fetch, fetch);
  await assert.rejects(access(f.root), { code: "ENOENT" });
  await f.dispose();
});

for (const inherited of [JSON.stringify({ autoMode: { enabled: false, classifierModel: "external/never-call", classifierFallbackModels: ["external/fallback"], hard_deny: [], log: { enabled: true } }, permissions: { allow: ["*"] } }), "{invalid inherited JSON"]) test(`official fixture ignores inherited settings (${inherited.startsWith("{invalid") ? "invalid" : "hostile"}) and restores them`, async () => {
  const before = environment();
  const outside = await mkdtemp(join(tmpdir(), "pi-fixture-inherited-config-"));
  const configPath = join(outside, "fixture-probe", "config.json");
  const configText = JSON.stringify({ marker: "inherited config must not load" });
  let f;
  try {
    await mkdir(join(outside, "fixture-probe"));
    await writeFile(configPath, configText);
    process.env.PI_AUTOMODE_SETTINGS_JSON = inherited;
    process.env.XDG_CONFIG_HOME = outside;
    const inheritedEnvironment = environment();
    f = await createOfficialPluginFixture({ entryPoints: ["builtin/automode/src/config.ts", "builtin/pi-rpiv-todo/src/config-support.ts"] });
    assert.equal(process.env.PI_AUTOMODE_SETTINGS_JSON, undefined);
    assert.equal(process.env.XDG_CONFIG_HOME, join(f.home, ".config"));
    const prepared = f.backend.prepareGlobalConfig();
    assert.ok(resolve(prepared.activePath).startsWith(resolve(f.home)));
    const { config, diagnostics } = f.backend.loadEffectiveConfigWithDiagnostics(f.root, false, prepared.activePath);
    assert.deepEqual(diagnostics, []);
    assert.equal(config.enabled, true);
    assert.equal(config.classifierModel, "DeepSeek/deepseek-flash");
    assert.deepEqual(config.classifierFallbackModels, []);
    assert.ok(config.hardDeny.length > 0, "default safety rules remain active");
    assert.deepEqual(config.permissionAllow, []);
    assert.deepEqual(f.backend.loadJsonConfigWithLegacyFallback("fixture-probe"), {});
    assert.equal(await readFile(configPath, "utf8"), configText, "inherited config is not modified");
    await f.dispose();
    assert.deepEqual(environment(), inheritedEnvironment);
  } finally {
    if (f) await f.dispose();
    restoreEnvironment(before);
    await rm(outside, { recursive: true, force: true });
  }
  assert.deepEqual(environment(), before);
});

for (const stage of ["build", "import"]) test(`official fixture restores environment and removes its root after ${stage} failure`, async () => {
  const before = environment(); const fetch = globalThis.fetch;
  const existing = new Set((await readdir(tmpdir())).filter(name => name.startsWith("pi-official-plugin-fixture-")));
  const input = join(tmpdir(), `official-fixture-failing-input-${process.pid}.mjs`);
  try {
    if (stage === "import") await writeFile(input, 'throw new Error("fixture import failure"); export const unused = true;');
    await assert.rejects(createOfficialPluginFixture({ entryPoints: [stage === "build" ? input + ".missing" : input] }));
    assert.deepEqual(environment(), before);
    assert.equal(globalThis.fetch, fetch);
    assert.deepEqual((await readdir(tmpdir())).filter(name => name.startsWith("pi-official-plugin-fixture-") && !existing.has(name)), []);
  } finally { await rm(input, { force: true }); }
});
