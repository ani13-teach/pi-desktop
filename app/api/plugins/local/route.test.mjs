import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test, { after } from "node:test";
import { createJiti } from "jiti";

const tempBase = process.platform === "win32"
  ? join(process.env.PUBLIC ?? join(dirname(homedir()), "Public"), "Documents") : tmpdir();
const root = await mkdtemp(join(tempBase, "pi-local-plugin-api-"));
const cwd = join(root, "project"), agentDir = join(root, "agent"), plugin = join(agentDir, "local-plugins", "unknown-name");
const previous = process.env.PI_CODING_AGENT_DIR;
process.env.PI_CODING_AGENT_DIR = agentDir;
await mkdir(cwd); await mkdir(plugin, { recursive: true });
await writeFile(join(plugin, "package.json"), JSON.stringify({ name: "unknown-name", pi: { extensions: ["./extension.ts"] } }));
await writeFile(join(plugin, "extension.ts"), 'throw new Error("API_MUST_NOT_IMPORT"); export default function () {}');
const jiti = createJiti(import.meta.url, { alias: { "@": process.cwd(), "next/server": join(process.cwd(), "desktop/shims/next-server.ts") } });
const { allowFileRoot } = await jiti.import("../../../../lib/file-access.ts");
const { ensureLocalPluginInstallation } = await jiti.import("../../../../lib/local-plugin-installation.ts");
const programRoot = join(root, "program"), gift = join(programRoot, "local-plugins", "api-gift");
await mkdir(gift, { recursive: true });
await writeFile(join(gift, "package.json"), JSON.stringify({ name: "api-gift", pi: { extensions: ["./extension.js"] } }));
await writeFile(join(gift, "extension.js"), 'throw new Error("GIFT_MUST_NOT_EXECUTE"); export default () => {};');
await writeFile(join(gift, ".pi-local-plugin-build.json"), JSON.stringify({ builder: "pi-local-plugins-v1", complete: true }));
await ensureLocalPluginInstallation({ agentDir, programRoot });
const { GET, POST } = await jiti.import("./route.ts");
allowFileRoot(cwd);
const request = (body, headers = {}) => POST(new Request("http://localhost/api/plugins/local", {
  method: "POST", headers: { host: "localhost", "Content-Type": "application/json", ...headers }, body: JSON.stringify(body),
}));
const get = (path = cwd, headers = {}) => GET(new Request(`http://localhost/api/plugins/local?cwd=${encodeURIComponent(path)}`, { headers: { host: "localhost", ...headers } }));
after(async () => {
  if (previous === undefined) delete process.env.PI_CODING_AGENT_DIR; else process.env.PI_CODING_AGENT_DIR = previous;
  await rm(root, { recursive: true, force: true });
});

test("catalog API lists discovered opt-in package without executing it and round-trips SDK settings", async () => {
  let response = await get(); assert.equal(response.status, 200);
  let body = await response.json();
  assert.ok(Array.isArray(body.diagnostics));
  assert.equal(body.plugins.find(p => p.path === plugin).enabled, false);
  for (const enabled of [true, false]) {
    response = await request({ cwd, path: plugin, enabled }); assert.equal(response.status, 200);
    body = await response.json(); assert.equal(body.plugins.find(p => p.path === plugin).enabled, enabled);
  }
  assert.ok(JSON.parse(await readFile(join(agentDir, "settings.json"), "utf8")).packages);
});

test("catalog API refuses unscanned paths, unknown entries, removal/scripts, unallowed cwd and cross-origin requests", async () => {
  const before = await readFile(join(agentDir, "settings.json"), "utf8");
  for (const body of [null, [], { cwd, path: root, enabled: true }, { cwd, path: plugin, enabled: "true" },
    { cwd, path: plugin, enabled: true, entryPath: join(root, "evil.ts") },
    { cwd, path: plugin, enabled: true, action: "remove" }, { cwd, path: plugin, enabled: true, script: "install" }]) {
    assert.equal((await request(body)).status, 400, JSON.stringify(body));
  }
  assert.equal((await get(root)).status, 403);
  assert.equal((await get(cwd, { origin: "https://attacker.invalid" })).status, 403);
  assert.equal((await request({ cwd, path: plugin, enabled: true }, { origin: "https://attacker.invalid" })).status, 403);
  assert.equal(await readFile(join(agentDir, "settings.json"), "utf8"), before);
});

test("project catalog API cannot enable an untrusted project package", async () => {
  const path = join(cwd, ".pi", "local-plugins", "project-package");
  await mkdir(path, { recursive: true });
  await writeFile(join(path, "package.json"), JSON.stringify({ name: "project-package", pi: { extensions: ["./extension.ts"] } }));
  await writeFile(join(path, "extension.ts"), "export default () => {};");
  assert.equal((await request({ cwd, path, enabled: true })).status, 400);
  assert.ok(!(await (await get()).json()).plugins.some(p => p.path === path));
});

test("managed gift update conflicts return 409 without overwriting local edits or settings", async () => {
  const path = join(agentDir, "local-plugins", "api-gift"), file = join(path, "extension.js");
  const before = await readFile(join(agentDir, "settings.json"), "utf8");
  await writeFile(file, 'throw new Error("LOCAL_EDIT_MUST_SURVIVE"); export default () => {};');
  const response = await request({ cwd, path, action: "update" });
  const body = await response.json();
  assert.match(body.error, /conflict.*local modifications/);
  assert.equal(await readFile(file, "utf8"), 'throw new Error("LOCAL_EDIT_MUST_SURVIVE"); export default () => {};');
  assert.equal(await readFile(join(agentDir, "settings.json"), "utf8"), before);
  assert.equal(response.status, 409);
});

test("managed gift removal preserves the initialized marker and repeated API reads never reinstall it", async () => {
  const path = join(agentDir, "local-plugins", "api-gift");
  const response = await request({ cwd, path, action: "remove" });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).plugins.some(p => p.path === path), false);
  await assert.rejects(readFile(join(path, "package.json")), { code: "ENOENT" });
  for (let i = 0; i < 2; i++) {
    const listing = await get();
    assert.equal(listing.status, 200);
    assert.equal((await listing.json()).plugins.some(p => p.path === path), false);
  }
  const state = JSON.parse(await readFile(join(agentDir, ".local-plugin-installation.json"), "utf8"));
  assert.equal(state.initialized, true);
  assert.equal(Object.hasOwn(state.installed, "api-gift"), false);
  assert.equal((JSON.parse(await readFile(join(agentDir, "settings.json"), "utf8")).packages).some(p => (typeof p === "string" ? p : p.source) === path), false);
  await assert.rejects(readFile(join(path, "package.json")), { code: "ENOENT" });
});

test("unmanaged controlled local directory removal removes its declaration and files but leaves neighbors intact", async () => {
  const neighbor = join(agentDir, "local-plugins", "keep.txt");
  await writeFile(neighbor, "keep");
  assert.equal((await request({ cwd, path: plugin, enabled: true })).status, 200);
  const response = await request({ cwd, path: plugin, action: "remove" });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).plugins.some(p => p.path === plugin), false);
  await assert.rejects(readFile(join(plugin, "package.json")), { code: "ENOENT" });
  assert.equal(await readFile(neighbor, "utf8"), "keep");
  assert.equal(JSON.parse(await readFile(join(agentDir, "settings.json"), "utf8")).packages.some(p => (typeof p === "string" ? p : p.source) === plugin), false);
  assert.equal((await get()).status, 200);
  await assert.rejects(readFile(join(plugin, "package.json")), { code: "ENOENT" });
});
