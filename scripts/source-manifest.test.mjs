import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), "pi-source-manifest-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const source = join(root, "original"), desktop = join(root, "desktop");
  await mkdir(join(source, "src"), { recursive: true });
  await writeFile(join(source, "src", "shared.ts"), "export const value = 1;\n");
  await writeFile(join(source, "src", "removed.ts"), "export const old = true;\n");
  for (const name of ["LICENSE", "LOCAL-CHANGES.md"]) await writeFile(join(source, name), name);
  await writeFile(join(source, "package.json"), JSON.stringify({ name: "fixture", version: "1.0.0" }));
  await cp(source, desktop, { recursive: true });
  await mkdir(join(desktop, "scripts"));
  const script = join(desktop, "scripts", "source-manifest.mjs");
  await cp(new URL("../builtin/pi-subagents/scripts/source-manifest.mjs", import.meta.url), script);
  const run = (...args) => spawnSync(process.execPath, [script, ...args], { encoding: "utf8" });
  assert.equal(run("--refresh", "--source", source).status, 0);
  return { source, desktop, run, manifest: () => readFile(join(desktop, "SOURCE-MANIFEST.json"), "utf8").then(JSON.parse) };
}

test("migration and intentional deletion retain original hashes and validate both inventories", async t => {
  const f = await fixture(t);
  await rename(join(f.desktop, "src", "shared.ts"), join(f.desktop, "src", "json-schema.ts"));
  await rm(join(f.desktop, "src", "removed.ts"));
  assert.notEqual(f.run().status, 0);
  assert.equal(f.run("--refresh", "--source", f.source).status, 0);
  const manifest = await f.manifest();
  assert.equal(manifest.files["src/removed.ts"].desktopSha256, null);
  assert.match(manifest.files["src/removed.ts"].sourceSha256, /^[a-f0-9]{64}$/);
  assert.equal(manifest.files["src/json-schema.ts"].sourceSha256, null);
  assert.equal(f.run("--source", f.source).status, 0);
});

test("verification rejects modified files, unexpected files and resurrection of deleted files", async t => {
  const f = await fixture(t);
  const file = join(f.desktop, "src", "shared.ts");
  await writeFile(file, "changed");
  assert.notEqual(f.run().status, 0);
  await cp(join(f.source, "src", "shared.ts"), file);
  await writeFile(join(f.desktop, "src", "unexpected.ts"), "unexpected");
  assert.notEqual(f.run().status, 0);
  await rm(join(f.desktop, "src", "unexpected.ts"));
  await rm(join(f.desktop, "src", "removed.ts"));
  assert.equal(f.run("--refresh", "--source", f.source).status, 0);
  await cp(join(f.source, "src", "removed.ts"), join(f.desktop, "src", "removed.ts"));
  assert.notEqual(f.run().status, 0);
});

test("refresh never silently accepts changed upstream source", async t => {
  const f = await fixture(t);
  const before = await f.manifest();
  await writeFile(join(f.source, "src", "shared.ts"), "upstream drift");
  assert.notEqual(f.run("--source", f.source).status, 0);
  assert.notEqual(f.run("--refresh", "--source", f.source).status, 0);
  assert.deepEqual(await f.manifest(), before);
});
