import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";
import { createJiti } from "jiti";

const root = await mkdtemp(join(tmpdir(), "pi-desktop-builtins-"));
const agentDir = join(root, "agent");
const oldAgentDir = process.env.PI_CODING_AGENT_DIR;
process.env.PI_CODING_AGENT_DIR = agentDir;
await mkdir(agentDir);
const jiti = createJiti(import.meta.url, { alias: {
  "@": process.cwd(), "next/server": join(process.cwd(), "desktop/shims/next-server.ts"),
}});
const { GET, PUT } = await jiti.import("./route.ts");
const { POST } = await jiti.import("../route.ts");
const settingsPath = join(agentDir, "settings.json");
const configPath = join(agentDir, "extensions", "responses-instructions", "config.json");
const ids = ["responses-instructions", "codemode-preference", "model-thinking-memory"];
const put = (body, extra = {}) => PUT(new Request("http://localhost/api/plugins/builtins", {
  method: "PUT", headers: { host: "localhost", "Content-Type": "application/json", ...extra }, body: JSON.stringify(body),
}));
const read = async () => {
  const result = await GET();
  assert.equal(result.status, 200);
  return (await result.json()).builtins;
};
after(async () => {
  if (oldAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
  else process.env.PI_CODING_AGENT_DIR = oldAgentDir;
  await rm(root, { recursive: true, force: true });
});

test("three independent switches default on and retain unknown settings/extensions", async () => {
  await writeFile(settingsPath, JSON.stringify({ custom: { retain: true }, extensions: ["other.ts", "-builtin:mcp"] }));
  assert.deepEqual((await read()).map((item) => item.enabled), [true, true, true]);
  for (const id of ids) {
    const result = await put({ id, enabled: false });
    assert.equal(result.status, 200);
    assert.equal((await result.json()).builtins.find((item) => item.id === id).enabled, false);
    assert.deepEqual((await read()).filter((item) => item.id !== id).map((item) => item.enabled), [true, true]);
    assert.equal((await put({ id, enabled: true })).status, 200);
    assert.equal((await read()).find((item) => item.id === id).enabled, true);
  }
  const saved = JSON.parse(await readFile(settingsPath, "utf8"));
  assert.deepEqual(saved.custom, { retain: true });
  assert.ok(saved.extensions.includes("other.ts"));
  assert.ok(saved.extensions.includes("-builtin:mcp"));
});

test("SDK negative exact override wins regardless of ordering; explicit enable replaces it", async () => {
  for (const entries of [
    ["-builtin:codemode-preference", "+builtin:codemode-preference"],
    ["+builtin:codemode-preference", "-builtin:codemode-preference"],
    ["!builtin:*"],
  ]) {
    await writeFile(settingsPath, JSON.stringify({ extensions: entries }));
    assert.equal((await read()).find((item) => item.id === "codemode-preference").enabled, false);
    assert.equal((await put({ id: "codemode-preference", enabled: true })).status, 200);
    assert.equal((await read()).find((item) => item.id === "codemode-preference").enabled, true);
  }
});

test("Desktop enable is independent of the legacy TUI switch and preserves shared options", async () => {
  await writeFile(settingsPath, JSON.stringify({ extensions: ["+builtin:responses-instructions"] }));
  await mkdir(join(agentDir, "extensions", "responses-instructions"), { recursive: true });
  await writeFile(configPath, JSON.stringify({ enabled: false, excludedProviders: ["old"], custom: { retain: 7 } }));
  assert.equal((await read())[0].enabled, true);
  assert.equal((await put({ id: ids[0], options: { excludedProviders: ["provider-a", "provider-b"] } })).status, 200);
  assert.equal((await read())[0].enabled, true);
  assert.equal((await put({ id: ids[0], enabled: true })).status, 200);
  assert.deepEqual(JSON.parse(await readFile(configPath, "utf8")), {
    enabled: false, excludedProviders: ["provider-a", "provider-b"], custom: { retain: 7 },
  });
  await put({ id: ids[0], enabled: false });
  assert.equal(JSON.parse(await readFile(configPath, "utf8")).enabled, false);
});

test("invalid envelopes/types never write settings", async () => {
  const before = await readFile(settingsPath, "utf8");
  for (const body of [null, [], {}, { id: "unknown", enabled: true },
    { id: ids[0], enabled: "true" }, { id: ids[0], enabled: null },
    { id: ids[0], options: null }, { id: ids[0], options: {} },
    { id: ids[0], options: { excludedProviders: [1] } },
    { id: ids[0], options: { excludedProviders: [""] } },
    { id: ids[0], options: { excludedProviders: ["  "] } },
    { id: ids[0], options: { excludedProviders: [], extra: true } },
    { id: ids[1], options: { excludedProviders: [] } }, { id: ids[0], extra: true, enabled: true },
  ]) assert.equal((await put(body)).status, 400, JSON.stringify(body));
  assert.equal(await readFile(settingsPath, "utf8"), before);
  assert.equal((await PUT(new Request("http://localhost/api/plugins/builtins", { method: "PUT", headers: { host: "localhost", "Content-Type": "application/json" }, body: "{" }))).status, 400);
  assert.equal((await PUT(new Request("http://localhost/api/plugins/builtins", { method: "PUT", headers: { host: "localhost" }, body: "{}" }))).status, 415);
  assert.equal((await put({ id: ids[0], enabled: true }, { Origin: "https://untrusted.invalid" })).status, 403);
});

test("corrupt settings/config fail without replacing existing content", async () => {
  const settings = await readFile(settingsPath, "utf8");
  await writeFile(settingsPath, "invalid");
  assert.equal((await put({ id: ids[1], enabled: false })).status, 500);
  assert.equal(await readFile(settingsPath, "utf8"), "invalid");
  await writeFile(settingsPath, settings);
  await writeFile(configPath, "invalid");
  assert.equal((await put({ id: ids[0], enabled: true })).status, 500);
  assert.equal(await readFile(configPath, "utf8"), "invalid");
  assert.equal(await readFile(settingsPath, "utf8"), settings);
});

test("invalid legacy config is isolated, accurately reported and can still be disabled", async () => {
  for (const value of ["{", JSON.stringify({ enabled: "false" }), JSON.stringify({ excludedProviders: [" "] })]) {
    await writeFile(configPath, value);
    const items = await read();
    assert.equal(items[0].enabled, false);
    assert.ok(items[0].error);
    assert.equal((await put({ id: ids[1], enabled: false })).status, 200);
    assert.equal((await read())[1].enabled, false);
    assert.equal((await put({ id: ids[1], enabled: true })).status, 200);
    assert.equal((await put({ id: ids[0], enabled: false })).status, 200);
    assert.equal(await readFile(configPath, "utf8"), value);
    assert.equal((await put({ id: ids[0], enabled: true })).status, 500);
  }
});

test("package mutation API rejects builtin update/remove before package resolution", async () => {
  for (const action of ["update", "remove"]) {
    for (const id of ids) {
      const result = await POST(new Request("http://localhost/api/plugins", {
        method: "POST", headers: { host: "localhost", "Content-Type": "application/json" },
        body: JSON.stringify({ action, source: `builtin:${id}`, cwd: root }),
      }));
      assert.equal(result.status, 400);
      assert.match((await result.json()).error, /Built-in extensions/);
    }
  }
});
