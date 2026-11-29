import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { getAgentDir } from "@earendil-works/pi-coding-agent";
import { desktopAgentDir } from "./desktop-data-paths.ts";

function environment(t) {
  const env = { ...process.env };
  t.after(() => { for (const key of Object.keys(process.env)) if (!(key in env)) delete process.env[key]; Object.assign(process.env, env); });
}

test("default data directory is shared with Pi even with a stale Desktop root", t => {
  environment(t);
  delete process.env.PI_CODING_AGENT_DIR;
  process.env.PI_DESKTOP_DATA_ROOT = resolve("unused-desktop-profile");
  const before = { ...process.env };
  assert.equal(desktopAgentDir(), join(homedir(), ".pi", "agent"));
  assert.equal(desktopAgentDir(), getAgentDir());
  assert.deepEqual({ ...process.env }, before);
});

test("explicit fixture directories and home expansion match the SDK", t => {
  environment(t);
  for (const value of [resolve("fixture-agent"), "~/fixture-agent", "~\\fixture-agent", "~"]) {
    process.env.PI_CODING_AGENT_DIR = value;
    assert.equal(desktopAgentDir(), getAgentDir(), value);
  }
});

test("startup reports the shared data without migration", async () => {
  const source = await readFile(new URL("../desktop/main.ts", import.meta.url), "utf8");
  const backend = await readFile(new URL("../desktop/backend.ts", import.meta.url), "utf8");
  assert.ok(backend.includes('import("../lib/session-reader").then((m) => m.getAgentDir())'));
  assert.ok(backend.includes("agentDir: AGENT_DIR"));
  assert.doesNotMatch(source + backend, /configureDesktopDataEnvironment|migrateLegacyDesktopData|PI_DESKTOP_DATA_ROOT/);
});
