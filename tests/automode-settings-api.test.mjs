import assert from "node:assert/strict";
import { build } from "esbuild";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import test, { after, beforeEach } from "node:test";

const repo = fileURLToPath(new URL("../", import.meta.url));
const root = await mkdtemp(join(tmpdir(), "pi-automode-api-"));
const home = join(root, "home");
const agentDir = join(home, ".pi", "agent");
const cwd = join(root, "project");
const globalPath = join(agentDir, "extensions", "pi-automode", "config.json");
const oldAgentDir = process.env.PI_CODING_AGENT_DIR;
const oldInline = process.env.PI_AUTOMODE_SETTINGS_JSON;
process.env.PI_CODING_AGENT_DIR = agentDir;
delete process.env.PI_AUTOMODE_SETTINGS_JSON;

await build({
  entryPoints: [join(repo, "app/api/automode/route.ts")],
  outfile: join(root, "route.mjs"), bundle: true, platform: "node", format: "esm",
  alias: { "@": repo, "next/server": join(repo, "desktop/shims/next-server.ts") },
  plugins: [{ name: "isolated-settings", setup(build) {
    build.onLoad({ filter: /automode-settings[\\/]constants\.ts$/ }, async args => ({
      contents: (await readFile(args.path, "utf8")).replace("homedir()", JSON.stringify(home)), loader: "ts",
    }));
    build.onResolve({ filter: /^[^./]|^@/ }, args => {
      if (args.path === "next/server") return { path: join(repo, "desktop/shims/next-server.ts") };
      if (args.path.startsWith("node:") || ["fs", "path"].includes(args.path)) return { path: args.path, external: true };
      if (!args.path.startsWith("@/", 0) && !args.path.startsWith(repo) && !/^[A-Za-z]:/.test(args.path)) {
        return { path: import.meta.resolve(args.path), external: true };
      }
    });
  } }],
});
const { GET, PUT } = await import(pathToFileURL(join(root, "route.mjs")));
const { ProjectTrustStore } = await import("@earendil-works/pi-coding-agent");

after(async () => {
  if (oldAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR; else process.env.PI_CODING_AGENT_DIR = oldAgentDir;
  if (oldInline === undefined) delete process.env.PI_AUTOMODE_SETTINGS_JSON; else process.env.PI_AUTOMODE_SETTINGS_JSON = oldInline;
  await rm(root, { recursive: true, force: true });
});
beforeEach(async () => {
  await rm(home, { recursive: true, force: true });
  await rm(cwd, { recursive: true, force: true });
  await mkdir(agentDir, { recursive: true });
  await mkdir(cwd, { recursive: true });
});
async function save(path, data) {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, typeof data === "string" ? data : JSON.stringify(data));
}
const get = (headers = {}) => GET(new Request(`http://localhost/api/automode?cwd=${encodeURIComponent(cwd)}`, { headers: { host: "localhost", ...headers } }));
const put = (patch, scope = "global", headers = {}) => PUT(new Request("http://localhost/api/automode", {
  method: "PUT", headers: { host: "localhost", "content-type": "application/json", ...headers }, body: JSON.stringify({ cwd, scope, patch }),
}));
async function plugin(packageRoot, name = "@czottmann/pi-automode") {
  await save(join(packageRoot, "package.json"), { name, version: "1.14.0", pi: { extensions: ["./extensions/auto-mode.ts"] } });
  await save(join(packageRoot, "extensions/auto-mode.ts"), 'throw new Error("must not execute during settings discovery");');
  return join(packageRoot, "extensions/auto-mode.ts");
}

test("missing extensions still return configuration and never report an active builtin", async () => {
  const response = await get();
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.plugin.installed, false);
  assert.equal(body.plugin.active, null);
  assert.equal(body.plugin.error, null);
  assert.deepEqual(body.builtin, { version: null, basedOn: null });
  assert.equal(body.effective.ruleCounts, null);
  assert.equal(body.globalEffective.ruleCounts, null);
  assert.equal(body.effective.classifierTimeoutMs, 20000);
  assert.equal(body.paths.global, globalPath);
  await assert.rejects(readFile(globalPath), { code: "ENOENT" });
});

test("discovery uses actual enabled SDK entries and manifests without executing the extension", async () => {
  const location = join(agentDir, "extensions", "pi-automode");
  // A directory with only a config is not an installed extension.
  await save(join(location, "config.json"), {});
  assert.equal((await (await get()).json()).plugin.installed, false);
  const entry = await plugin(location);
  const settingsPath = join(agentDir, "settings.json");
  await save(settingsPath, { extensions: [location] });
  const before = await readFile(settingsPath, "utf8");
  let body = await (await get()).json();
  assert.equal(body.plugin.installed, true);
  assert.equal(body.plugin.enabled, true);
  assert.equal(body.plugin.active, null);
  assert.deepEqual(body.plugin.paths, [entry]);
  assert.equal(body.plugin.version, "1.14.0");
  assert.equal(await readFile(settingsPath, "utf8"), before);
  await save(settingsPath, { extensions: [location, `-${entry}`] });
  body = await (await get()).json();
  assert.equal(body.plugin.installed, true);
  assert.equal(body.plugin.enabled, false);
  assert.deepEqual(body.plugin.paths, [entry]);
});

test("discovery retains enabled and disabled matches together", async () => {
  const enabledRoot = join(agentDir, "extensions", "enabled-automode");
  const disabledRoot = join(agentDir, "extensions", "disabled-automode");
  const enabledEntry = await plugin(enabledRoot);
  const disabledEntry = await plugin(disabledRoot, "pi-automode");
  await save(join(agentDir, "settings.json"), { extensions: [enabledRoot, disabledRoot, `-${disabledEntry}`] });
  const body = await (await get()).json();
  assert.equal(body.plugin.active, null);
  assert.equal(body.plugin.enabled, true);
  assert.deepEqual(new Set(body.plugin.paths), new Set([enabledEntry, disabledEntry]));
});

test("configured relocated packages are recognized by manifest rather than folder name", async () => {
  const location = join(root, "relocated-package");
  const entry = await plugin(location);
  await save(join(agentDir, "settings.json"), { packages: [location] });
  const body = await (await get()).json();
  assert.equal(body.plugin.installed, true);
  assert.deepEqual(body.plugin.paths, [entry]);
  await rm(location, { recursive: true, force: true });
});

test("discovery errors are separate from missing and do not block settings", async () => {
  await save(join(agentDir, "settings.json"), "{broken");
  const response = await get();
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.plugin.installed, null);
  assert.ok(body.plugin.error);
  assert.equal(body.effective.enabled, true);
});

test("saving preserves compatible configuration, merges logs and only changes the selected scope", async () => {
  await save(globalPath, { autoMode: { classifierModel: "provider/model", environment: [], log: { enabled: true, classifierIo: false } }, permissions: { deny: ["Bash(git push *)"] } });
  const response = await put({ classifierFallbackModels: ["provider/fallback/nested"], log: { classifierIo: true } });
  assert.equal(response.status, 200);
  const saved = JSON.parse(await readFile(globalPath, "utf8"));
  assert.deepEqual(saved.autoMode.environment, []);
  assert.deepEqual(saved.permissions, { deny: ["Bash(git push *)"] });
  assert.deepEqual(saved.autoMode.log, { enabled: true, classifierIo: true });
  assert.deepEqual(saved.autoMode.classifierFallbackModels, ["provider/fallback/nested"]);
  assert.equal((await (await put({ classifierModel: null })).json()).effective.classifierModel, null);
  const before = await readFile(globalPath, "utf8");
  await save(join(cwd, ".pi", "extensions", "fixture.ts"), "export default function () {}");
  assert.equal((await put({ enabled: false }, "project")).status, 409);
  new ProjectTrustStore(agentDir).set(cwd, true);
  assert.equal((await put({ enabled: false }, "project")).status, 200);
  assert.equal(await readFile(globalPath, "utf8"), before);
  assert.deepEqual(JSON.parse(await readFile(join(cwd, ".pi", "automode.local.json"), "utf8")), { autoMode: { enabled: false } });
});

test("request and validation failures leave configuration untouched", async () => {
  await save(globalPath, { autoMode: { enabled: true } });
  const before = await readFile(globalPath, "utf8");
  assert.equal((await get({ host: "attacker.invalid" })).status, 403);
  assert.equal((await put({ enabled: false }, "global", { origin: "https://attacker.invalid" })).status, 403);
  assert.equal((await put({ enabled: false }, "global", { "content-type": "text/plain" })).status, 415);
  for (const patch of [{ unknown: true }, { classifierTimeoutMs: 1 }, { classifierModel: "bad" }, { deniedPaths: [""] }, { log: { enabled: "yes" } }]) assert.equal((await put(patch)).status, 400);
  assert.equal(await readFile(globalPath, "utf8"), before);
});
