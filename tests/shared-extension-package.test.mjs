import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { createJiti } from "jiti";
import { DefaultResourceLoader, SettingsManager } from "@earendil-works/pi-coding-agent";
const jiti = createJiti(import.meta.url);
const { filteredSubagentLoaderOptions: filter } = await jiti.import("../lib/extension-loader-options.ts");
const { createDesktopSessionExtensions } = await jiti.import("../lib/desktop-session-extensions.ts");
const { readLocalPluginCatalog, setLocalPluginEnabled } = await jiti.import("../lib/local-plugin-catalog.ts");
const { default: bashEntry } = await jiti.import("../local-plugins/pi-shared-extensions/entries/project-command-bash.ts");
const packagePath = process.env.PI_SHARED_PACKAGE_TEST_PATH ?? fileURLToPath(new URL("../dist/main/local-plugins/pi-shared-extensions/", import.meta.url));
async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), "pi-shared-package-"));
  const agentDir = join(root, "agent"), cwd = join(root, "project");
  await mkdir(agentDir); await mkdir(cwd);
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  return { root, agentDir, cwd };
}
test("disk bash entry uses the session working directory and agent bin directory", async t => {
  const { cwd, agentDir } = await fixture(t);
  let tool;
  bashEntry({ events: { emit(name, query) {
    assert.equal(name, "pi-desktop:session-context");
    Object.assign(query, { cwd, agentDir, settingsManager: SettingsManager.inMemory({}), desktop: true });
  } }, registerTool(value) { tool = value; } });
  const result = await tool.execute("context", { command: "node -e 'console.log(JSON.stringify({cwd:process.cwd(),path:process.env.PATH}))'" }, undefined, undefined, undefined);
  const value = JSON.parse(result.content[0].text);
  assert.equal(value.cwd, cwd);
  assert.ok(value.path.split(delimiter).includes(join(agentDir, "bin")));
});
const quiet = { noSkills: true, noPromptTemplates: true, noThemes: true, noContextFiles: true };
test("built package loads all eight disk entries outside the source tree and obeys ordinary filters", async t => {
  const { root, agentDir, cwd } = await fixture(t);
  const destination = join(root, "portable"); await cp(packagePath, destination, { recursive: true });
  const manifest = JSON.parse(await readFile(join(destination, "package.json"), "utf8"));
  assert.equal(manifest.pi.extensions.length, 8);
  assert.deepEqual(manifest.pi.desktop.entries.map(e => e.path), manifest.pi.extensions);
  assert.ok(manifest.pi.desktop.entries.every(e => !("legacyBuiltin" in e) && !("hostOwner" in e)));
  const settingsManager = SettingsManager.inMemory({ packages: [destination] });
  const loader = new DefaultResourceLoader({ cwd, agentDir, settingsManager, ...quiet });
  await loader.reload(); assert.deepEqual(loader.getExtensions().errors, []);
  assert.equal(loader.getExtensions().extensions.length, 8);
  const tools = loader.getExtensions().extensions.flatMap(e => [...e.tools.keys()]);
  assert.equal(new Set(tools).size, tools.length);
  for (const tool of ["codemode", "tool_search", "bash", "todo"]) assert.ok(tools.includes(tool));
  settingsManager.setPackages([{ source: destination, extensions: ["-" + manifest.pi.extensions[0]] }]);
  await loader.reload(); assert.deepEqual(loader.getExtensions().errors, []);
  assert.equal(loader.getExtensions().extensions.length, 7);
});
test("Desktop executes business entries from user-owned disk copies and never injects host factories", async t => {
  const { cwd, agentDir } = await fixture(t), settingsManager = SettingsManager.create(cwd, agentDir);
  const factories = createDesktopSessionExtensions(cwd, settingsManager);
  assert.deepEqual(factories.map(e => e.name), ["pi-desktop-automode"]);
  const selected = await filter({ cwd, agentDir, settingsManager, extensionFactories: factories, ...quiet }, settingsManager, { programRoot: resolve("dist/main") });
  const paths = selected.additionalExtensionPaths.filter(path => path.includes("pi-shared-extensions"));
  assert.equal(paths.length, 8); assert.ok(paths.every(path => path.startsWith(agentDir)));
  const loader = new DefaultResourceLoader(selected); await loader.reload(); assert.deepEqual(loader.getExtensions().errors, []);
  const catalog = await readLocalPluginCatalog({ cwd, agentDir }, settingsManager);
  const shared = catalog.plugins.find(p => p.name === "@local/pi-shared-extensions");
  await setLocalPluginEnabled({ cwd, agentDir }, settingsManager, shared.path, false);
  const disabled = await filter({ cwd, agentDir, settingsManager, extensionFactories: factories, ...quiet }, settingsManager, { programRoot: resolve("dist/main") });
  assert.equal(disabled.additionalExtensionPaths.filter(path => path.includes("pi-shared-extensions")).length, 0);
});
test("session context selects the real settings root rather than host process defaults", async t => {
  const { cwd, agentDir } = await fixture(t);
  const config = join(agentDir, "extensions", "responses-instructions", "config.json");
  await mkdir(join(config, ".."), { recursive: true });
  await writeFile(config, JSON.stringify({ enabled: false, excludedProviders: ["excluded"] }));
  const { default: responses } = await jiti.import("../local-plugins/pi-shared-extensions/entries/responses-instructions.ts");
  function request(provider) {
    const handlers = new Map();
    responses({ events: { emit(name, query) {
      assert.equal(name, "pi-desktop:session-context"); Object.assign(query, { cwd, agentDir, settingsManager: SettingsManager.inMemory({}), desktop: true });
    } }, on(name, handler) { handlers.set(name, handler); } });
    return handlers.get("before_provider_request")({ payload: { input: [{ role: "developer", content: "system" }, { role: "user", content: "hello" }] } },
      { model: { api: "openai-responses", provider }, getSystemPrompt: () => "system" });
  }
  assert.equal(request("included").instructions, "system");
  assert.equal(request("excluded"), undefined);
});
