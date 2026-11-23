import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { configureDesktopDataEnvironment, migrateLegacyDesktopData } from "./desktop-data-paths.ts";

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), "desktop-migration-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const source = join(root, "legacy", ".pi", "agent"), target = join(root, "desktop"), agentDir = join(target, "agent");
  await mkdir(source, { recursive: true });
  const put = async (file, data) => { await mkdir(join(file, ".."), { recursive: true }); await writeFile(file, data); };
  return { source, target, agentDir, put, migrate: options => migrateLegacyDesktopData(source, { root: target, agentDir, ...options }) };
}
test("configuration leaves operating system home and explicit test profile intact", () => {
  const env = { ...process.env };
  try {
    process.env.PI_CODING_AGENT_DIR = join(tmpdir(), "explicit-agent");
    configureDesktopDataEnvironment(join(tmpdir(), "desktop-profile"));
    assert.equal(process.env.HOME, env.HOME);
    assert.equal(process.env.USERPROFILE, env.USERPROFILE);
    assert.equal(process.env.PI_CODING_AGENT_DIR, join(tmpdir(), "explicit-agent"));
  } finally { for (const key of Object.keys(process.env)) if (!(key in env)) delete process.env[key]; Object.assign(process.env, env); }
});
test("verified migration preserves tool assets and source bytes, excluding root transient files", async t => {
  const f = await fixture(t);
  await f.put(join(f.source, "models.json"), "{}");
  await f.put(join(f.source, "skills", "demo", "logs", "example.log"), "asset");
  await f.put(join(f.source, "logs", "app.log"), "transient");
  await f.put(join(f.source, "..", "..", ".agents", "skills", "shared", "SKILL.md"), "# Shared");
  const result = await f.migrate();
  assert.equal(result.migrated, true);
  assert.equal(await readFile(join(f.agentDir, "models.json"), "utf8"), "{}");
  assert.equal(await readFile(join(f.agentDir, "skills", "demo", "logs", "example.log"), "utf8"), "asset");
  assert.equal(await readFile(join(f.target, ".agents", "skills", "shared", "SKILL.md"), "utf8"), "# Shared");
  await assert.rejects(readFile(join(f.agentDir, "logs", "app.log")), { code: "ENOENT" });
  await f.put(join(f.source, "models.json"), "changed");
  assert.equal((await f.migrate()).migrated, false);
  assert.equal(await readFile(join(f.agentDir, "models.json"), "utf8"), "{}");
});
test("prepared snapshots refresh source changes before activation", async t => {
  const f = await fixture(t);
  await f.put(join(f.source, "settings.json"), '{"value":"first"}');
  await f.migrate({ snapshot: true });
  await f.put(join(f.source, "settings.json"), '{"value":"second"}');
  await f.migrate();
  assert.equal(await readFile(join(f.agentDir, "settings.json"), "utf8"), '{"value":"second"}');
});
test("known paths and parent session relations relocate without rewriting chat text", async t => {
  const f = await fixture(t);
  const parent = join(f.source, "sessions", "parent.jsonl");
  await f.put(join(f.source, "settings.json"), JSON.stringify({ skills: [join(f.source, "skills")], packages: ["npm:fixture"], sessionDir: join(f.source, "sessions") }));
  const body = JSON.stringify({ type: "message", message: { content: parent } });
  await f.put(join(f.source, "sessions", "child.jsonl"), JSON.stringify({ type: "session", parentSession: parent }) + "\n" + body);
  await f.migrate();
  const settings = JSON.parse(await readFile(join(f.agentDir, "settings.json"), "utf8"));
  assert.deepEqual(settings.skills, [join(f.agentDir, "skills")]);
  assert.deepEqual(settings.packages, ["npm:fixture"]);
  const lines = (await readFile(join(f.agentDir, "sessions", "child.jsonl"), "utf8")).split("\n");
  assert.equal(JSON.parse(lines[0]).parentSession, join(f.agentDir, "sessions", "parent.jsonl"));
  assert.equal(lines[1], body);
});
test("lock and overlapping destinations fail without changing source", async t => {
  const f = await fixture(t);
  await f.put(join(f.source, "settings.json"), "original");
  await f.put(join(f.target, ".migration.lock"), "busy");
  await assert.rejects(f.migrate(), { code: "EEXIST" });
  await assert.rejects(migrateLegacyDesktopData(f.source, { root: f.source, agentDir: join(f.source, "nested") }));
  assert.equal(await readFile(join(f.source, "settings.json"), "utf8"), "original");
});
