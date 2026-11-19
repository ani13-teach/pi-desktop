import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { buildEffectiveConfigFromSources, loadEffectiveConfigWithDiagnostics, validateSettingsFile } from "../lib/automode-settings/config.ts";
import { parseModelSpec } from "../lib/automode-settings/model.ts";
import { automodePluginStatus } from "../components/automode-plugin-status.ts";

test("settings defaults and scalar precedence match the extension format", () => {
  const defaults = buildEffectiveConfigFromSources();
  assert.equal(defaults.enabled, true);
  assert.equal(defaults.classifierTimeoutMs, 20000);
  assert.equal(defaults.fastClassifierMaxTokens, 512);
  assert.equal(defaults.maxToolTranscriptTokens, 4000);
  const config = buildEffectiveConfigFromSources({
    globalSettings: [{ autoMode: { classifierModel: "one/a", deniedPaths: ["**/global"], log: { enabled: true } } }],
    projectLocalSettings: [{ autoMode: { classifierModel: "two/b", deniedPaths: ["**/project"], classifierFallbackModels: ["two/c/d"] } }],
    inlineSettings: [{ autoMode: { enabled: false, log: { classifierIo: true } } }],
  });
  assert.equal(config.classifierModel, "two/b");
  assert.equal(config.enabled, false);
  assert.deepEqual(config.deniedPaths, ["**/global", "**/project"]);
  assert.deepEqual(config.classifierFallbackModels, ["two/c/d"]);
  assert.deepEqual(config.log, { enabled: true, classifierIo: true });
  assert.deepEqual(parseModelSpec("provider/model/nested"), { provider: "provider", id: "model/nested" });
  assert.equal(parseModelSpec("provider/"), undefined);
});

test("read-only loader respects project trust and never migrates or creates config", async t => {
  const root = await mkdtemp(join(tmpdir(), "pi-automode-settings-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const globalPath = join(root, "global.json");
  await mkdir(join(root, ".pi"));
  await writeFile(globalPath, JSON.stringify({ autoMode: { classifierTimeoutMs: 21000 } }));
  await writeFile(join(root, ".pi", "automode.local.json"), JSON.stringify({ autoMode: { classifierTimeoutMs: 22000 } }));
  await writeFile(join(root, ".pi", "automode.json"), JSON.stringify({ autoMode: { classifierTimeoutMs: 23000 }, permissions: { allow: ["bash"] } }));
  const before = await readFile(globalPath, "utf8");
  const env = process.env.PI_AUTOMODE_SETTINGS_JSON;
  delete process.env.PI_AUTOMODE_SETTINGS_JSON;
  try {
    const untrusted = loadEffectiveConfigWithDiagnostics(root, false, globalPath);
    assert.equal(untrusted.config.classifierTimeoutMs, 21000);
    assert.equal(untrusted.diagnostics.filter(line => line.includes("not trusted")).length, 2);
    const trusted = loadEffectiveConfigWithDiagnostics(root, true, globalPath);
    assert.equal(trusted.config.classifierTimeoutMs, 22000);
    assert.ok(trusted.diagnostics.some(line => line.includes("permissions.allow is ignored")));
    process.env.PI_AUTOMODE_SETTINGS_JSON = '{"autoMode":{"classifierTimeoutMs":24000}}';
    assert.equal(loadEffectiveConfigWithDiagnostics(root, true, globalPath).config.classifierTimeoutMs, 24000);
    assert.equal(await readFile(globalPath, "utf8"), before);
    assert.deepEqual((await readdir(root)).sort(), [".pi", "global.json"]);
    await writeFile(globalPath, "null");
    assert.ok(loadEffectiveConfigWithDiagnostics(root, false, globalPath).diagnostics.some(line => line.includes("root must")));
  } finally {
    if (env === undefined) delete process.env.PI_AUTOMODE_SETTINGS_JSON; else process.env.PI_AUTOMODE_SETTINGS_JSON = env;
  }
});

test("settings validation preserves known compatibility aliases and rejects invalid fields", () => {
  assert.deepEqual(validateSettingsFile({ autoMode: { softDeny: [], hard_deny: [], log: { enabled: true } }, permissions: { deny: ["Bash(git *)"] } }, "fixture"), []);
  for (const autoMode of [{ classifierTimeoutMs: 999 }, { classifierFallbackModels: ["bad"] }, { enabled: "yes" }, { log: { classifierIo: 1 } }, { deniedPaths: [""] }]) {
    assert.ok(validateSettingsFile({ autoMode }, "fixture").length > 0);
  }
});

test("dormant sessions stay distinct from plugin errors", () => {
  const plugin = { installed: true, enabled: true, paths: ["C:/test/extensions/auto-mode.ts"], error: null };
  const dormant = { runtimeActive: false };
  assert.deepEqual(automodePluginStatus(plugin, dormant, null, "session"), { kind: "dormant" });
  assert.deepEqual(automodePluginStatus({ ...plugin, installed: false }, dormant, null, "session"), { kind: "missing" });
  assert.deepEqual(automodePluginStatus({ ...plugin, enabled: false }, dormant, null, "session"), { kind: "disabled" });
  assert.deepEqual(automodePluginStatus({ ...plugin, error: "resolve failed" }, dormant, null, "session"), { kind: "error", error: "resolve failed" });
  assert.deepEqual(automodePluginStatus(plugin, null, "connection failed", "session"), { kind: "error", error: "connection failed" });
});

test("plugin state distinguishes missing, installed, disabled, loaded and failed", () => {
  const plugin = { installed: true, enabled: true, paths: ["C:/test/extensions/auto-mode.ts"], error: null };
  assert.deepEqual(automodePluginStatus(null, null, null, null), { kind: "loading" });
  assert.deepEqual(automodePluginStatus({ ...plugin, installed: false, paths: [] }, null, null, null), { kind: "missing" });
  assert.deepEqual(automodePluginStatus(plugin, null, null, null), { kind: "pending" });
  assert.deepEqual(automodePluginStatus({ ...plugin, enabled: false }, null, null, "session"), { kind: "disabled" });
  assert.deepEqual(automodePluginStatus(plugin, { extensionRuntime: { loaded: [{ path: "c:/TEST/extensions/auto-mode.ts" }], errors: [] } }, null, "session"), { kind: "loaded" });
  assert.deepEqual(automodePluginStatus(plugin, { extensionRuntime: { loaded: [], errors: [{ path: plugin.paths[0], error: "factory failed" }] } }, null, "session"), { kind: "error", error: "factory failed" });
  assert.deepEqual(automodePluginStatus({ ...plugin, enabled: false }, { extensionRuntime: { loaded: [], errors: [{ path: plugin.paths[0], error: "previous session factory failed" }] } }, null, "session"), { kind: "error", error: "previous session factory failed" });
  assert.deepEqual(automodePluginStatus({ ...plugin, installed: null, error: "resolve failed" }, null, null, null), { kind: "error", error: "resolve failed" });
});
