import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, readdir, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { DefaultResourceLoader, SettingsManager, initTheme } from "@earendil-works/pi-coding-agent";
import { buildBuiltinPlugins } from "./build-builtin-plugins.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const json = async path => JSON.parse(await readFile(path, "utf8"));
async function fixture(t) {
  const path = await mkdtemp(join(tmpdir(), "pi-official-build-"));
  t.after(() => rm(path, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }));
  const source = join(path, "source"), output = join(path, "main", "builtin");
  await mkdir(source);
  return { path, source, output };
}
async function plugin(source, id, { nested = false, entries = ["./extension.ts"], official = true } = {}) {
  const dir = join(source, id, ...(nested ? ["plugin"] : []));
  await mkdir(dir, { recursive: true });
  await writeFile(join(dir, "package.json"), JSON.stringify({ name: `@fixture/${id}`, version: "1.2.3", type: "module", pi: { extensions: entries, desktop: { official, displayName: id, defaultEnabled: true, aliases: [`legacy-${id}`] } } }));
  for (const entry of entries.filter(entry => !entry.includes(".."))) await writeFile(resolve(dir, entry), "export default function(pi) { pi.registerCommand('fixture', { handler: async () => {} }); }");
  return dir;
}

test("discovers arbitrary declared packages, nested package and all extension entries", async t => {
  const f = await fixture(t);
  await plugin(f.source, "future-official", { entries: ["./extension.ts", "./another.ts"] });
  await plugin(f.source, "nested", { nested: true });
  await plugin(f.source, "upstream", { official: false });
  const built = await buildBuiltinPlugins(f);
  assert.deepEqual(built.map(p => p.id), ["future-official", "nested"]);
  for (const p of built) {
    assert.equal(p.entry, p.extensions[0]);
    assert.equal(p.defaultEnabled, true);
    assert.equal(p.resources.extensions, p.extensions.length);
    assert.ok(p.aliases.includes(`legacy-${p.id}`));
    assert.ok(p.aliases.includes(p.packageName));
    for (const entry of p.extensions) await readFile(resolve(dirname(f.output), entry));
  }
  assert.equal(built[0].extensions.length, 2);
  assert.deepEqual(await json(join(f.output, "builtin-plugins.json")), { schema: 1, plugins: built });
  await writeFile(join(f.output, "unowned"), "keep");
  await rm(join(f.source, "nested"), { recursive: true });
  await buildBuiltinPlugins(f);
  await assert.rejects(readFile(join(f.output, "nested", "package.json")), { code: "ENOENT" });
  assert.equal(await readFile(join(f.output, "unowned"), "utf8"), "keep");
});

test("empty inventories publish a valid empty manifest and never overlap source", async t => {
  const f = await fixture(t);
  for (const output of [f.source, f.path, join(f.source, "output")]) await assert.rejects(buildBuiltinPlugins({ source: f.source, output }), /overlap/);
  assert.deepEqual(await buildBuiltinPlugins(f), []);
  assert.deepEqual(await json(join(f.output, "builtin-plugins.json")), { schema: 1, plugins: [] });
});

test("rejects duplicate ids and escaping entries before touching output", async t => {
  const f = await fixture(t);
  await plugin(f.source, "duplicate");
  await plugin(f.source, "duplicate", { nested: true });
  await assert.rejects(buildBuiltinPlugins(f), /Duplicate official plugin id/);
  await assert.rejects(readFile(join(f.output, "builtin-plugins.json")), { code: "ENOENT" });
  await rm(join(f.source, "duplicate"), { recursive: true });
  await plugin(f.source, "escape", { entries: ["../outside.ts"] });
  await assert.rejects(buildBuiltinPlugins(f), /escapes source/);
  await writeFile(join(f.source, "escape", "package.json"), JSON.stringify({ pi: { extensions: ["C:\\outside.ts"], desktop: { official: true } } }));
  await assert.rejects(buildBuiltinPlugins(f), /escapes source/);
});

test("rejects symlink output overlap and official source escape", async t => {
  const f = await fixture(t);
  await symlink(f.source, join(f.path, "source-link"), process.platform === "win32" ? "junction" : "dir");
  await assert.rejects(buildBuiltinPlugins({ source: f.source, output: join(f.path, "source-link", "nested") }), /overlap/);
  const official = await plugin(f.source, "official");
  await mkdir(f.output, { recursive: true });
  await symlink(official, join(f.output, "official"), process.platform === "win32" ? "junction" : "dir");
  await assert.rejects(buildBuiltinPlugins(f), /overlap/);
  await rm(join(f.output, "official"));
  await plugin(f.path, "outside");
  await symlink(join(f.path, "outside"), join(f.source, "escape"), process.platform === "win32" ? "junction" : "dir");
  await assert.rejects(buildBuiltinPlugins(f), /escapes source/);
});

test("failed builds preserve the previously published complete manifest", async t => {
  const f = await fixture(t);
  const dir = await plugin(f.source, "first");
  await buildBuiltinPlugins(f);
  const before = await readFile(join(f.output, "builtin-plugins.json"), "utf8");
  await writeFile(join(dir, "extension.ts"), "export default = broken syntax;");
  await assert.rejects(buildBuiltinPlugins(f), /Build failed/);
  assert.equal(await readFile(join(f.output, "builtin-plugins.json"), "utf8"), before);
  assert.deepEqual((await readdir(f.output)).filter(name => name.endsWith(".tmp")), []);
});

test("production official packages load through the SDK, retain licenses and isolate hashed subagent factories", async t => {
  const f = await fixture(t);
  const plugins = await buildBuiltinPlugins({ output: f.output });
  const ids = ["automode", "codemode", "model-thinking-memory", "pi-grill-me", "pi-mcp", "pi-rpiv-todo", "pi-subagents", "pi-tool-search", "project-command-bash", "responses-instructions"];
  assert.deepEqual(new Set(plugins.map(p => p.id)), new Set(ids));
  const aliases = Object.fromEntries(plugins.map(p => [p.id, p.aliases]));
  for (const alias of ["pi-automode", "auto-mode"]) assert.ok(aliases.automode.includes(alias));
  for (const alias of ["pi-model-thinking-memory", "model-thinking-memory.ts"]) assert.ok(aliases["model-thinking-memory"].includes(alias));
  assert.ok(aliases.codemode.includes("codemode-preference"));
  assert.ok(aliases["pi-grill-me"].includes("pi-desktop-grill-me"));
  for (const alias of ["pi-subagent", "pi-subagents"]) assert.ok(aliases["pi-subagents"].includes(alias));
  initTheme();
  const cwd = join(f.path, "workspace"), agentDir = join(f.path, "agent");
  await mkdir(cwd); await mkdir(agentDir);
  const previousAgentDir = process.env.PI_CODING_AGENT_DIR;
  process.env.PI_CODING_AGENT_DIR = agentDir;
  t.after(() => { if (previousAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR; else process.env.PI_CODING_AGENT_DIR = previousAgentDir; });
  const previousFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error("Network forbidden in official build test"); };
  t.after(() => { globalThis.fetch = previousFetch; });
  for (const p of plugins) {
    assert.equal(p.defaultEnabled, true);
    assert.equal(p.entry, p.extensions[0]);
    assert.equal((await json(join(f.output, p.id, ".pi-local-plugin-build.json"))).complete, true);
    for (const entry of p.extensions) await readFile(resolve(dirname(f.output), entry));
    const loader = new DefaultResourceLoader({ cwd, agentDir, settingsManager: SettingsManager.inMemory(), noExtensions: true, noSkills: true, noPromptTemplates: true, noThemes: true, noContextFiles: true, additionalExtensionPaths: [join(f.output, p.id)] });
    await loader.reload();
    const loaded = loader.getExtensions();
    assert.deepEqual(loaded.errors, [], p.id);
    assert.equal(loaded.extensions.length, p.extensions.length, p.id);
    for (const extension of loaded.extensions) {
      for (const handler of extension.handlers.get("session_shutdown") ?? []) await handler({ type: "session_shutdown" }, { cwd, hasUI: false, sessionManager: { getSessionId: () => `build-${p.id}` } });
    }
  }
  for (const path of ["automode/src/LICENSE.md", "pi-mcp/src/LICENSE", "pi-rpiv-todo/src/LICENSE", "pi-subagents/LICENSE", "pi-grill-me/LICENSE"]) await readFile(join(f.output, path));
  const subagent = join(f.output, "pi-subagents");
  const revision = await json(join(subagent, "dist/runtime.json"));
  const runtime = await readFile(join(subagent, "dist/runtime.mjs"));
  assert.equal(revision.module, `runtime.${createHash("sha256").update(runtime).digest("hex")}.mjs`);
  assert.deepEqual(await readFile(join(subagent, "dist", revision.module)), runtime);
  assert.deepEqual([...runtime.toString().matchAll(/^import .+? from ["']([^"']+)["'];?$/gm)].map(match => match[1]), ["node:module"]);
  const host = await json(join(root, "package.json"));
  assert.ok(host.build.asarUnpack.includes("dist/main/builtin/**/*"));
});
