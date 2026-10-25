import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { build } from "esbuild";
import { buildBuiltinPlugins } from "../../scripts/build-builtin-plugins.mjs";

const repository = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const defaultEntries = ["lib/subagent-extension.ts", "lib/rpc-manager.ts", "lib/filtered-resource-loader.ts", "lib/codemode-settings.ts", "lib/mcp-runtime.ts", "lib/official-plugins.ts", "lib/chat-only.ts", "builtin/automode/src/extension.ts", "builtin/automode/src/config.ts"];
const pathEnvKeys = ["HOME", "USERPROFILE", "PI_CODING_AGENT_DIR", "PI_CODING_AGENT_SESSION_DIR", "APPDATA", "LOCALAPPDATA", "XDG_CONFIG_HOME"];
const overrideEnvKeys = ["PI_AUTOMODE_SETTINGS_JSON"];
const envKeys = [...pathEnvKeys, ...overrideEnvKeys];

/** Compile the current official packages beside one shared Desktop backend graph. */
export async function createOfficialPluginFixture({ entryPoints = defaultEntries } = {}) {
  const root = await mkdtemp(join(tmpdir(), "pi-official-plugin-fixture-"));
  const previous = Object.fromEntries(envKeys.map(key => [key, process.env[key]]));
  const previousFetch = globalThis.fetch;
  let disposed = false;
  const dispose = async () => {
    if (disposed) return;
    disposed = true;
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
    globalThis.fetch = previousFetch;
    await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  };
  try {
    const home = join(root, "home");
    const mainDir = join(root, "main");
    const agentDir = join(home, ".pi", "agent");
    for (const path of [mainDir, agentDir, join(root, "appdata"), join(root, "localappdata")]) await mkdir(path, { recursive: true });
    Object.assign(process.env, { HOME: home, USERPROFILE: home, PI_CODING_AGENT_DIR: agentDir, PI_CODING_AGENT_SESSION_DIR: join(agentDir, "sessions"), APPDATA: join(root, "appdata"), LOCALAPPDATA: join(root, "localappdata"), XDG_CONFIG_HOME: join(home, ".config") });
    // These overrides belong to the invoking session, not this test runtime.
    for (const key of overrideEnvKeys) delete process.env[key];
    globalThis.fetch = async () => { throw new Error("Network requests are forbidden in the official plugin fixture"); };
    // The real classifier handlers use only the explicitly registered local model.
    await writeFile(join(agentDir, "automode.json"), JSON.stringify({ autoMode: { classifierModel: "DeepSeek/deepseek-flash", classifierFallbackModels: [], log: { enabled: false } } }));
    await symlink(join(repository, "node_modules"), join(mainDir, "node_modules"), "junction");
    await buildBuiltinPlugins({ output: join(mainDir, "builtin") });
    const manifestPath = join(mainDir, "builtin", "builtin-plugins.json");
    const manifest = JSON.parse(await readFile(manifestPath, "utf8"));
    const entries = Object.fromEntries(manifest.plugins.map(plugin => [plugin.id, resolve(mainDir, plugin.entry)]));
    const entryFile = join(mainDir, "backend.mjs");
    await build({ stdin: { contents: entryPoints.map(path => `export * from ${JSON.stringify(resolve(repository, path).replaceAll("\\", "/"))};`).join("\n"), resolveDir: repository, sourcefile: "official-fixture-entry.ts", loader: "ts" }, outfile: entryFile, bundle: true, packages: "external", platform: "node", format: "esm", target: "node24", banner: { js: 'import { createRequire } from "node:module"; globalThis.require = createRequire(import.meta.url);' } });
    const backend = await import(pathToFileURL(entryFile).href);
    return { root, home, agentDir, mainDir, manifestPath, entries, backend, dispose };
  } catch (error) {
    await dispose();
    throw error;
  }
}
