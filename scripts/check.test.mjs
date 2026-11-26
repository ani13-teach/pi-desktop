import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";

const runner = fileURLToPath(new URL("./check.mjs", import.meta.url));

test("a failed check stops the pipeline and returns failure in both modes", async t => {
  const fixture = await mkdtemp(join(tmpdir(), "pi check failure "));
  t.after(() => rm(fixture, { recursive: true, force: true }));
  const npm = join(fixture, "npm fixture.mjs");
  await writeFile(npm, 'console.log("fixture failure"); process.exit(7);');
  for (const mode of ["quick", "release"]) {
    const result = spawnSync(process.execPath, [runner, mode], {
      env: { ...process.env, npm_execpath: npm }, encoding: "utf8", timeout: 10_000,
    });
    assert.ifError(result.error);
    assert.equal(result.status, 1);
    assert.match(result.stdout, /fixture failure/);
    assert.match(result.stderr, /TypeScript type check failed \(exit 7\)/);
    assert.doesNotMatch(result.stdout, /=== Build desktop|PASS quick|PASS release/);
  }
});

test("an unknown mode fails before running any checks", () => {
  const result = spawnSync(process.execPath, [runner, "unknown"], { encoding: "utf8", timeout: 10_000 });
  assert.ifError(result.error);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Usage:/);
  assert.doesNotMatch(result.stdout, /===/);
});
