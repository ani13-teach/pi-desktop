import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile, utimes, lstat, rm, symlink } from "node:fs/promises";
import { execFileSync } from "node:child_process";
import { tmpdir } from "node:os";
import { dirname } from "node:path";
import { join } from "node:path";
import test from "node:test";
import { cleanLocalArtifacts } from "./local-maintenance.ts";

const DAY = 24 * 60 * 60 * 1000;

async function touch(path, ageDays, now) {
  await mkdir(join(path, ".."), { recursive: true });
  await writeFile(path, "x");
  const date = new Date(now - ageDays * DAY);
  await utimes(path, date, date);
  let parent = dirname(path);
  while (dirname(parent) !== parent && parent.includes("pi-local-cleanup-")) {
    await utimes(parent, date, date);
    parent = dirname(parent);
  }
}

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), "pi-local-cleanup-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  execFileSync("git", ["init", "--quiet", root]);
  await writeFile(join(root, ".gitignore"), ".tmp-*\n.artifacts/\n.backup-validation/\ndist/\noutput/\nrelease/\n*.log\n");
  return root;
}

test("removes only stale whitelisted artifacts and retains recent files", async t => {
  const root = await fixture(t);
  const now = Date.now();
  const staleLog = join(root, ".tmp-old.log");
  const recentLog = join(root, ".tmp-current.log");
  const staleArtifact = join(root, ".artifacts", "old.png");
  const userFile = join(root, "private", "old.txt");
  await touch(staleLog, 9, now);
  await touch(recentLog, 2, now);
  await touch(staleArtifact, 10, now);
  await touch(userFile, 10, now);
  const result = await cleanLocalArtifacts(root, now);
  await assert.rejects(lstat(staleLog), { code: "ENOENT" });
  await assert.rejects(lstat(staleArtifact), { code: "ENOENT" });
  assert.equal((await lstat(recentLog)).isFile(), true);
  assert.equal((await lstat(userFile)).isFile(), true);
  assert.equal(result.removed, 2);
  assert.equal(result.bytes, 2);
});

test("preserves current unpacked build and newest three installers", async t => {
  const root = await fixture(t);
  const now = Date.now();
  const release = join(root, "release");
  const unpacked = join(release, "out", "win-unpacked", "Pi Desktop.exe");
  await touch(unpacked, 15, now);
  for (let version = 1; version <= 4; version++) await touch(join(release, "out", `Pi Desktop Setup 0.0.${version}.exe`), 15, now);
  const result = await cleanLocalArtifacts(root, now);
  assert.equal((await lstat(unpacked)).isFile(), true);
  for (let version = 2; version <= 4; version++) assert.equal((await lstat(join(release, "out", `Pi Desktop Setup 0.0.${version}.exe`))).isFile(), true);
  await assert.rejects(lstat(join(release, "out", "Pi Desktop Setup 0.0.1.exe")), { code: "ENOENT" });
  assert.equal(result.removed, 1);
});

test("removes stale legacy release snapshots and keeps the current unpacked tree", async t => {
  const root = await fixture(t);
  const now = Date.now();
  const legacy = join(root, "release", "decoupled-0.4.2");
  await touch(join(legacy, "Pi Desktop Setup 0.4.2.exe"), 20, now);
  await touch(join(legacy, "builder-debug.yml"), 20, now);
  await touch(join(root, "release", "out", "win-unpacked", "Pi Desktop.exe"), 20, now);
  const result = await cleanLocalArtifacts(root, now);
  await assert.rejects(lstat(legacy), { code: "ENOENT" });
  assert.equal((await lstat(join(root, "release", "out", "win-unpacked", "Pi Desktop.exe"))).isFile(), true);
  assert.equal(result.removed, 1);
});

test("skips a temporary directory containing a recently changed file", async t => {
  const root = await fixture(t);
  const now = Date.now();
  const fresh = join(root, ".tmp-validation", "current.log");
  await touch(join(root, ".tmp-validation", "old.log"), 10, now);
  await touch(fresh, 1, now);
  const result = await cleanLocalArtifacts(root, now);
  assert.equal((await lstat(fresh)).isFile(), true);
  assert.equal(result.removed, 0);
  assert.equal(result.skipped, 1);
});

test("retains tracked files, unignored files and unignored descendants", async t => {
  const root = await fixture(t), now = Date.now();
  await touch(join(root, ".tmp-tracked.log"), 10, now);
  execFileSync("git", ["-C", root, "add", "--force", ".tmp-tracked.log"]);
  await touch(join(root, "output", "keep.txt"), 10, now);
  await writeFile(join(root, ".gitignore"), ".tmp-*\noutput/*\n!output/keep.txt\n");
  await touch(join(root, "dist", "source.txt"), 10, now);
  const result = await cleanLocalArtifacts(root, now);
  assert.equal(result.removed, 0);
  for (const path of [".tmp-tracked.log", "output/keep.txt", "dist/source.txt"]) await lstat(join(root, path));
});

test("retains current runtime paths and supports a non-destructive preview", async t => {
  const root = await fixture(t), now = Date.now();
  const runtime = join(root, "dist", "main", "main.cjs");
  await touch(runtime, 10, now);
  await touch(join(root, ".tmp-preview.log"), 10, now);
  const preview = await cleanLocalArtifacts(root, now, { dryRun: true, protectedPaths: [runtime] });
  assert.equal(preview.removed, 1);
  await lstat(runtime); await lstat(join(root, ".tmp-preview.log"));
  const applied = await cleanLocalArtifacts(root, now, { protectedPaths: [runtime] });
  assert.equal(applied.removed, 1);
  await lstat(runtime);
});

test("skips directory links, nested links and linked validation parents", async t => {
  const root = await fixture(t), outside = await fixture(t), now = Date.now();
  await touch(join(outside, "release-0.2.11", "keep.log"), 10, now);
  await mkdir(join(root, "docs"));
  const linkType = process.platform === "win32" ? "junction" : "dir";
  await symlink(outside, join(root, "docs", "validation"), linkType);
  await symlink(outside, join(root, ".tmp-link"), linkType);
  await mkdir(join(root, ".tmp-nested"));
  await symlink(outside, join(root, ".tmp-nested", "linked"), linkType);
  await cleanLocalArtifacts(root, now);
  await lstat(join(outside, "release-0.2.11", "keep.log"));
  await lstat(join(root, ".tmp-link")); await lstat(join(root, ".tmp-nested"));
});

test("retains newly created directories even when all contained files are old", async t => {
  const root = await fixture(t), now = Date.now();
  const directory = join(root, ".tmp-active");
  await touch(join(directory, "old.log"), 12, now);
  await utimes(directory, new Date(now), new Date(now));
  assert.equal((await cleanLocalArtifacts(root, now)).removed, 0);
});

test("removes stale sidecars and build archives while retaining update metadata", async t => {
  const root = await fixture(t), now = Date.now();
  const out = join(root, "release", "out");
  for (let i = 1; i <= 4; i++) {
    await touch(join(out, `Pi Desktop Setup 0.0.${i}.exe`), 15, now);
    await touch(join(out, `Pi Desktop Setup 0.0.${i}.exe.blockmap`), 15, now);
  }
  await touch(join(out, "pi-desktop-old.nsis.7z"), 15, now);
  await touch(join(out, "latest.yml"), 15, now);
  const result = await cleanLocalArtifacts(root, now);
  assert.equal(result.removed, 3);
  await lstat(join(out, "Pi Desktop Setup 0.0.4.exe.blockmap"));
  await lstat(join(out, "latest.yml"));
});
