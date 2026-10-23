import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test, { after } from "node:test";
import { createJiti } from "jiti";

const tempBase = process.platform === "win32"
  ? join(process.env.PUBLIC ?? join(dirname(homedir()), "Public"), "Documents") : tmpdir();
const root = await mkdtemp(join(tempBase, "pi-plugin-options-api-"));
const cwd = join(root, "project"), agentDir = join(root, "agent");
const path = join(agentDir, "local-plugins", "configurable"), entryPath = join(path, "extension.js");
const configDir = join(agentDir, "extensions", "responses-instructions"), configPath = join(configDir, "config.json");
const settingsPath = join(agentDir, "settings.json");
const previous = process.env.PI_CODING_AGENT_DIR;
process.env.PI_CODING_AGENT_DIR = agentDir;
await mkdir(cwd);
await mkdir(path, { recursive: true });
await mkdir(configDir, { recursive: true });
await writeFile(join(path, "package.json"), JSON.stringify({ name: "configurable", pi: {
  extensions: ["./extension.js", "./other.js"],
  desktop: { entries: [{ id: "responses-instructions", path: "./extension.js", settingsPage: "responses-instructions" },
    { id: "other", path: "./other.js" }] },
} }));
for (const file of [entryPath, join(path, "other.js")]) await writeFile(file, 'throw new Error("OPTIONS_MUST_NOT_EXECUTE"); export default () => {};');
await writeFile(settingsPath, JSON.stringify({ theme: "dark", packages: [{ source: path, extensions: [], skills: [], prompts: [], themes: [] }] }));
const initialConfig = { enabled: false, excludedProviders: ["original"], unknown: { nested: [1, "keep"] } };
await writeFile(configPath, JSON.stringify(initialConfig));
const jiti = createJiti(import.meta.url, { alias: { "@": process.cwd(), "next/server": join(process.cwd(), "desktop/shims/next-server.ts") } });
const { allowFileRoot } = await jiti.import("../../../../lib/file-access.ts");
const { GET, PUT } = await jiti.import("./route.ts");
allowFileRoot(cwd);
const get = (overrides = {}, headers = {}) => GET(new Request("http://localhost/api/plugins/options?" + new URLSearchParams({ cwd, path, entryPath, ...overrides }), { headers: { host: "localhost", ...headers } }));
const put = (body, headers = {}) => PUT(new Request("http://localhost/api/plugins/options", {
  method: "PUT", headers: { host: "localhost", "content-type": "application/json", ...headers }, body: JSON.stringify(body),
}));
const payload = (options, overrides = {}) => ({ cwd, path, entryPath, options, ...overrides });
after(async () => {
  if (previous === undefined) delete process.env.PI_CODING_AGENT_DIR; else process.env.PI_CODING_AGENT_DIR = previous;
  await rm(root, { recursive: true, force: true });
});

test("GET/PUT round-trip options while preserving unknown configuration, enabled and SDK package filters", async () => {
  const beforeSettings = await readFile(settingsPath, "utf8");
  let response = await get();
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { options: { excludedProviders: ["original"] } });
  response = await put(payload({ excludedProviders: ["provider-a", "provider-b"] }));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { options: { excludedProviders: ["provider-a", "provider-b"] } });
  assert.deepEqual(JSON.parse(await readFile(configPath, "utf8")), { ...initialConfig, excludedProviders: ["provider-a", "provider-b"] });
  assert.equal(await readFile(settingsPath, "utf8"), beforeSettings);
  assert.deepEqual(await (await get()).json(), { options: { excludedProviders: ["provider-a", "provider-b"] } });
});

test("wrong package, wrong entry, traversal and unallowed cwd are rejected without writes", async () => {
  const before = await readFile(configPath, "utf8");
  for (const overrides of [{ path: root }, { entryPath: join(path, "other.js") },
    { entryPath: join(root, "outside.js") }, { path: join(path, ".."), entryPath: join(path, "..", "outside.js") },
    { cwd: root }]) {
    assert.equal((await get(overrides)).status, 400, JSON.stringify(overrides));
    assert.equal((await put(payload({ excludedProviders: [] }, overrides))).status, 400, JSON.stringify(overrides));
  }
  assert.equal(await readFile(configPath, "utf8"), before);
});

test("illegal provider arrays, unknown payload keys and cross-origin requests cannot mutate options", async () => {
  const before = await readFile(configPath, "utf8");
  for (const options of [null, [], {}, { excludedProviders: "provider" }, { excludedProviders: [1] },
    { excludedProviders: [""] }, { excludedProviders: ["  "] }, { excludedProviders: [null] },
    { excludedProviders: [], enabled: true }]) {
    assert.equal((await put(payload(options))).status, 400, JSON.stringify(options));
  }
  assert.equal((await put({ ...payload({ excludedProviders: [] }), unexpected: true })).status, 400);
  assert.equal((await get({}, { origin: "https://attacker.invalid" })).status, 403);
  assert.equal((await put(payload({ excludedProviders: [] }), { origin: "https://attacker.invalid" })).status, 403);
  assert.equal((await put(payload({ excludedProviders: [] }), { "content-type": "text/plain" })).status, 415);
  assert.equal(await readFile(configPath, "utf8"), before);
});

test("configuration directory links cannot redirect reads or writes outside the agent directory", async () => {
  const outside = join(root, "outside");
  await mkdir(outside);
  await writeFile(join(outside, "config.json"), '{"excludedProviders":["outside"],"enabled":true}');
  const before = await readFile(join(outside, "config.json"), "utf8");
  await rm(configDir, { recursive: true });
  await symlink(outside, configDir, "junction");
  const response = await get();
  assert.equal(response.status, 500);
  assert.match((await response.json()).error, /escapes its owner/);
  assert.equal((await put(payload({ excludedProviders: [] }))).status, 500);
  assert.equal(await readFile(join(outside, "config.json"), "utf8"), before);
});
