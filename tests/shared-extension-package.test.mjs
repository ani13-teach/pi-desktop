import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { createJiti } from "jiti";
import { DefaultResourceLoader, SettingsManager } from "@earendil-works/pi-coding-agent";

const jiti = createJiti(import.meta.url);
const { FilteredResourceLoader } = await jiti.import("../lib/filtered-resource-loader.ts");
const { isOwnedSharedExtension } = await jiti.import("../lib/shared-extension-package.ts");
const { createBuiltinSessionExtensions } = await jiti.import("../lib/session-extensions-builtin.ts");
const { readDesktopBuiltinSettings, writeDesktopBuiltinSettings } = await jiti.import("../lib/desktop-builtin-settings.ts");
const packagePath = fileURLToPath(new URL("../dist/main/local-plugins/pi-shared-extensions/", import.meta.url));
const owners = {
  "responses-instructions": "responses-instructions", "codemode-preference": "codemode-preference",
  "model-thinking-memory": "model-thinking-memory", "rpiv-todo": "pi-desktop-rpiv-todo",
  "project-command-bash": "pi-desktop-project-command-environment", mcp: "mcp", codemode: "codemode", "tool-search": "tool-search",
};
async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), "pi-shared-package-"));
  const agentDir = join(root, "agent"), cwd = join(root, "project");
  await mkdir(agentDir); await mkdir(cwd);
  t.after(() => rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  return { root, agentDir, cwd };
}
const quiet = { noSkills: true, noPromptTemplates: true, noThemes: true, noContextFiles: true };

test("built package loads all eight TUI entries outside the source tree with no legacy copies", async t => {
  const { root, agentDir, cwd } = await fixture(t);
  const destination = join(root, "portable");
  await cp(packagePath, destination, { recursive: true });
  const manifest = JSON.parse(await readFile(join(destination, "package.json"), "utf8"));
  assert.equal(manifest.pi.extensions.length, 8);
  const settingsManager = SettingsManager.inMemory({ packages: [destination], extensions: Object.values(owners).map(id => `-builtin:${id}`) });
  const loader = new DefaultResourceLoader({ cwd, agentDir, settingsManager, ...quiet });
  await loader.reload();
  assert.deepEqual(loader.getExtensions().errors, []);
  const extensions = loader.getExtensions().extensions;
  assert.equal(extensions.length, 8);
  assert.deepEqual(new Set(extensions.map(e => basename(e.path, ".js"))), new Set(Object.keys(owners)));
  const tools = extensions.flatMap(e => [...e.tools.keys()]);
  assert.equal(new Set(tools).size, tools.length);
  assert.ok(tools.includes("codemode")); assert.ok(tools.includes("tool_search")); assert.ok(tools.includes("bash"));
  settingsManager.setExtensionPaths([`-${resolve(destination, manifest.pi.extensions[0])}`]);
  await loader.reload();
  assert.deepEqual(loader.getExtensions().errors, []);
  assert.equal(loader.getExtensions().extensions.length, 7);
});

test("Desktop excludes shared package entries before their module side effects, including disabled builtins", async t => {
  const { root, agentDir, cwd } = await fixture(t);
  const destination = join(root, "shared"); await mkdir(destination);
  const entries = Object.keys(owners).map(id => `./dist/${id}.js`);
  await mkdir(join(destination, "dist"));
  await writeFile(join(destination, "package.json"), JSON.stringify({ name: "@local/pi-shared-extensions", type: "module", pi: { extensions: entries } }));
  for (const entry of entries) await writeFile(join(destination, entry), 'throw new Error("SHARED_DISK_COPY_EXECUTED");');
  const settingsManager = SettingsManager.inMemory({ packages: [destination], extensions: ["-builtin:responses-instructions"] });
  const counts = new Map();
  const extensionFactories = Object.values(owners).map(name => ({ name, builtin: true, replaceable: true, factory() { counts.set(name, (counts.get(name) ?? 0) + 1); } }));
  const loader = new FilteredResourceLoader({ cwd, agentDir, settingsManager, extensionFactories, ...quiet });
  await loader.reload(); await loader.reload();
  assert.deepEqual(loader.getExtensions().errors, []);
  assert.equal(counts.has("responses-instructions"), false);
  for (const name of Object.values(owners).filter(name => name !== "responses-instructions")) assert.equal(counts.get(name), 2);
  assert.ok(loader.getExtensions().extensions.every(e => e.path.startsWith("<inline:") || e.path.startsWith("builtin:")));
  const names = new Set(Object.values(owners));
  assert.equal(isOwnedSharedExtension(join(destination, entries[0]), names), true);
  await writeFile(join(destination, "package.json"), JSON.stringify({ name: "unrelated-package", pi: { extensions: entries } }));
  assert.equal(isOwnedSharedExtension(join(destination, entries[0]), names), false);
});

test("Responses Desktop and TUI switches are independent while provider options remain shared", async t => {
  const { agentDir } = await fixture(t);
  const previous = process.env.PI_CODING_AGENT_DIR; process.env.PI_CODING_AGENT_DIR = agentDir;
  t.after(() => { if (previous === undefined) delete process.env.PI_CODING_AGENT_DIR; else process.env.PI_CODING_AGENT_DIR = previous; });
  const config = join(agentDir, "extensions", "responses-instructions", "config.json");
  await mkdir(join(agentDir, "extensions", "responses-instructions"), { recursive: true });
  await writeFile(config, JSON.stringify({ enabled: false, excludedProviders: ["excluded"], custom: 9 }));
  const { default: tuiFactory } = await jiti.import("../local-plugins/pi-shared-extensions/entries/responses-instructions.ts");
  const desktopFactory = createBuiltinSessionExtensions(agentDir).find(e => e.name === "responses-instructions").factory;
  function request(factory, provider = "included") {
    const handlers = new Map(); factory({ on: (name, handler) => handlers.set(name, handler) });
    return handlers.get("before_provider_request")({ payload: { input: [{ role: "developer", content: "system" }, { role: "user", content: "hello" }] } },
      { model: { api: "openai-responses", provider }, getSystemPrompt: () => "system" });
  }
  assert.equal(request(tuiFactory), undefined);
  assert.equal(request(desktopFactory).instructions, "system");
  assert.equal((await readDesktopBuiltinSettings(agentDir))[0].enabled, true);
  await writeDesktopBuiltinSettings({ id: "responses-instructions", enabled: false }, agentDir);
  assert.equal(JSON.parse(await readFile(config, "utf8")).enabled, false);
  await writeFile(config, JSON.stringify({ enabled: true, excludedProviders: ["excluded"], custom: 9 }));
  assert.equal(request(tuiFactory).instructions, "system");
  assert.equal((await readDesktopBuiltinSettings(agentDir))[0].enabled, false);
  await writeDesktopBuiltinSettings({ id: "responses-instructions", options: { excludedProviders: ["included"] } }, agentDir);
  assert.equal(request(tuiFactory), undefined); assert.equal(request(desktopFactory), undefined);
  assert.equal(JSON.parse(await readFile(config, "utf8")).custom, 9);
  await writeDesktopBuiltinSettings({ id: "responses-instructions", enabled: true }, agentDir);
  assert.equal(request(tuiFactory, "other").instructions, "system");
  assert.equal(request(desktopFactory, "other").instructions, "system");
});
