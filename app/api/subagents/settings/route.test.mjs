import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { after } from "node:test";
import { createJiti } from "jiti";

const originalAgentDir = process.env.PI_CODING_AGENT_DIR;
const testAgentDir = await mkdtemp(join(tmpdir(), "pi-desktop-subagent-settings-route-"));
process.env.PI_CODING_AGENT_DIR = testAgentDir;

const jiti = createJiti(import.meta.url, {
  alias: { "@": process.cwd(), "next/server": `${process.cwd()}/desktop/shims/next-server.ts` },
  interopDefault: true,
  moduleCache: false,
});
const { GET, PUT } = await jiti.import("./route.ts");

after(async () => {
  if (originalAgentDir === undefined) delete process.env.PI_CODING_AGENT_DIR;
  else process.env.PI_CODING_AGENT_DIR = originalAgentDir;
  await rm(testAgentDir, { recursive: true, force: true });
});

function request(body, contentType = "application/json") {
  return new Request("http://localhost/api/subagents/settings", {
    method: "PUT",
    headers: { "Content-Type": contentType, Host: "localhost" },
    body: JSON.stringify(body),
  });
}

test("settings route reads and persists concurrency", async () => {
  let response = await GET();
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { maxConcurrent: 10 });

  response = await PUT(request({ maxConcurrent: 2 }));
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), { maxConcurrent: 2 });
  assert.deepEqual(
    JSON.parse(await readFile(join(testAgentDir, "agents", "settings.json"), "utf8")),
    { version: 1, maxConcurrent: 2 },
  );
  assert.deepEqual(await (await GET()).json(), { maxConcurrent: 2 });
});

test("settings route rejects invalid and unsupported mutations", async () => {
  let response = await PUT(request({ maxConcurrent: 0 }));
  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /between 1 and 32/);

  response = await PUT(request({ enabled: true }));
  assert.equal(response.status, 400);
  assert.deepEqual(await response.json(), { error: "maxConcurrent is required" });

  response = await PUT(request({ maxConcurrent: 2, enabled: true }));
  assert.equal(response.status, 400);

  response = await PUT(request({ maxConcurrent: 2 }, "text/plain"));
  assert.equal(response.status, 415);
  assert.deepEqual(await response.json(), { error: "Content-Type must be application/json" });
});
