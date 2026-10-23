import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import test from "node:test";
import { buildLocalPlugin, buildLocalPlugins, validateOutput } from "./build-local-plugins.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
async function fixture(t) {
  const path = await mkdtemp(join(tmpdir(), "pi-local-plugin-build-"));
  t.after(() => rm(path, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  return path;
}
async function json(path) { return JSON.parse(await readFile(path, "utf8")); }

test("unknown direct plugin builds declared TS entries, metadata and resources without running scripts", async t => {
  const path = await fixture(t), source = join(path, "plugins"), output = join(path, "output");
  const plugin = join(source, "unknown-plugin");
  await mkdir(join(plugin, "entries"), { recursive: true });
  const metadata = { id: "unknown", legacyBuiltin: "old", hostOwner: "owner", settingsPage: "tools", defaultEnabled: false };
  const manifest = { name: "unknown-plugin", type: "module", scripts: { build: "node missing-dangerous-script.mjs" }, pi: { extensions: ["./entries/main.ts"], desktop: { entries: [{ ...metadata, path: "./entries/main.ts" }, { id: "desktop-only", path: "./entries/desktop.ts" }] }, skills: ["./skills"] } };
  await writeFile(join(plugin, "package.json"), JSON.stringify(manifest));
  await writeFile(join(plugin, "entries", "main.ts"), 'import { readFileSync } from "node:fs"; export default () => readFileSync(new URL("./asset.txt", import.meta.url), "utf8");');
  await writeFile(join(plugin, "entries", "desktop.ts"), 'export default () => "desktop";');
  await writeFile(join(plugin, "entries", "asset.txt"), "asset-content");
  await writeFile(join(plugin, "LICENSE"), "fixture-license");
  await mkdir(join(plugin, "skills"));
  await writeFile(join(plugin, "skills", "SKILL.md"), "fixture-skill");
  await mkdir(join(source, "not-a-package"));
  assert.deepEqual(await buildLocalPlugins({ source, output }), ["unknown-plugin"]);
  const built = join(output, "unknown-plugin"), result = await json(join(built, "package.json"));
  assert.equal(result.scripts, undefined);
  const { legacyBuiltin, hostOwner, ...ordinaryMetadata } = metadata;
  assert.deepEqual(result.pi.desktop.entries[0], { ...ordinaryMetadata, path: result.pi.extensions[0] });
  assert.equal((await json(join(built, ".pi-local-plugin-build.json"))).complete, true);
  assert.deepEqual(result.pi.skills, manifest.pi.skills);
  for (const entry of result.pi.desktop.entries) await readFile(resolve(built, entry.path));
  assert.equal((await import(pathToFileURL(resolve(built, result.pi.extensions[0])).href)).default(), "asset-content");
  assert.equal(await readFile(join(built, "LICENSE"), "utf8"), "fixture-license");
  assert.equal(await readFile(join(built, "skills", "SKILL.md"), "utf8"), "fixture-skill");
  await writeFile(join(built, "stale.txt"), "stale");
  await buildLocalPlugins({ source, output });
  await assert.rejects(readFile(join(built, "stale.txt")), { code: "ENOENT" });
  await mkdir(join(output, "unowned")); await writeFile(join(output, "unowned", "keep"), "keep");
  await rm(plugin, { recursive: true });
  await buildLocalPlugins({ source, output });
  await assert.rejects(readFile(join(built, "package.json")), { code: "ENOENT" });
  assert.equal(await readFile(join(output, "unowned", "keep"), "utf8"), "keep");
});

test("output and entry validation protect sources and unowned directories", async t => {
  const path = await fixture(t), source = join(path, "source");
  await mkdir(source);
  await writeFile(join(source, "package.json"), JSON.stringify({ name: "fixture", pi: { extensions: ["../outside.ts"] } }));
  await writeFile(join(path, "outside.ts"), "export default 1;");
  for (const output of [source, path, join(source, "nested")]) await assert.rejects(validateOutput(source, output), /overlap/);
  await assert.rejects(buildLocalPlugin(source, join(path, "built")), /escapes source/);
  await writeFile(join(source, "package.json"), JSON.stringify({ name: "fixture", pi: {} }));
  const output = join(path, "unowned"); await mkdir(output); await writeFile(join(output, "keep"), "keep");
  await assert.rejects(buildLocalPlugin(source, output), /unowned/);
  assert.equal(await readFile(join(output, "keep"), "utf8"), "keep");
});

test("failed compilation never publishes a completed gift marker", async t => {
  const path = await fixture(t), source = join(path, "source"), output = join(path, "output");
  await mkdir(source);
  await writeFile(join(source, "package.json"), JSON.stringify({ name: "broken", pi: { extensions: ["./broken.ts"] } }));
  await writeFile(join(source, "broken.ts"), "export default = invalid syntax;");
  await assert.rejects(buildLocalPlugin(source, output), /Build failed/);
  assert.equal((await json(join(output, ".pi-local-plugin-build.json"))).complete, false);
});

test("production plugins build in isolation with valid entries, metadata, licenses and subagent runtime", async t => {
  const output = join(await fixture(t), "plugins");
  assert.deepEqual(new Set(await buildLocalPlugins({ output })), new Set(["pi-grill-me", "pi-shared-extensions", "pi-subagents"]));
  for (const name of ["pi-shared-extensions", "pi-subagents"]) {
    const source = await json(join(root, "local-plugins", name, "package.json"));
    const result = await json(join(output, name, "package.json"));
    for (const entry of result.pi.extensions) await readFile(resolve(output, name, entry));
    assert.deepEqual(result.pi.desktop.entries.map(({ path, ...rest }) => rest), source.pi.desktop.entries.map(({ path, legacyBuiltin, hostOwner, ...rest }) => rest));
    assert.equal((await json(join(output, name, ".pi-local-plugin-build.json"))).complete, true);
    for (const entry of result.pi.desktop.entries) await readFile(resolve(output, name, entry.path));
  }
  const runtime = await json(join(output, "pi-subagents", "dist", "runtime.json"));
  assert.match(runtime.module, /^runtime\.[a-f0-9]{64}\.mjs$/);
  assert.equal(await readFile(join(output, "pi-subagents", "dist", runtime.module), "utf8"), await readFile(join(output, "pi-subagents", "dist", "runtime.mjs"), "utf8"));
  await readFile(join(output, "pi-subagents", "LICENSE"));
  for (const name of ["rpiv-todo", "mcp"]) await readFile(join(output, "pi-shared-extensions", "src", name, "LICENSE"));
  const env = { ...process.env, PI_SHARED_PACKAGE_TEST_PATH: join(output, "pi-shared-extensions") };
  delete env.NODE_TEST_CONTEXT;
  execFileSync(process.execPath, ["--test", "--test-name-pattern=built package loads", "tests/shared-extension-package.test.mjs"], {
    cwd: root, env, stdio: "inherit",
  });
  const host = await json(join(root, "package.json"));
  assert.ok(host.build.asarUnpack.includes("dist/main/local-plugins/**/*"));
});
