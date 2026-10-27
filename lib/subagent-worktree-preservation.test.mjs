import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { pathToFileURL } from "node:url";
import test from "node:test";
import { build } from "esbuild";

const exec = promisify(execFile);
const bundleDir = await mkdtemp(join(tmpdir(), "subagent-worktree-tests-"));
const bundle = join(bundleDir, "worktree.mjs");
await build({ entryPoints: ["builtin/pi-subagents/plugin/src/worktree.ts"], outfile: bundle, bundle: true, platform: "node", format: "esm" });
const { createWorktree, cleanupWorktree } = await import(pathToFileURL(bundle).href);
test.after(() => rm(bundleDir, { recursive: true, force: true }));

async function fixture(fn) {
  const dir = await mkdtemp(join(tmpdir(), "subagent-worktree-repo-"));
  const cwd = join(dir, "repo");
  const empty = join(dir, "empty");
  const env = { ...process.env, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: join(dir, "no-global-config") };
  const git = (args, at = cwd) => exec("git", args, { cwd: at, env });
  let wt;
  let fail;
  let before;
  const calls = [];
  const pi = { exec: async (command, args, options) => {
    calls.push(args);
    await before?.(args);
    if (fail?.(args)) return { code: 1, killed: false, stdout: "", stderr: "Injected Git failure" };
    try { return { ...await exec(command, args, { cwd: options.cwd, env, timeout: options.timeout }), code: 0, killed: false }; }
    catch (error) { return { code: error.code ?? 1, killed: !!error.killed, stdout: error.stdout ?? "", stderr: error.stderr ?? "" }; }
  } };
  try {
    await mkdir(cwd); await mkdir(empty);
    await git(["init", `--template=${empty}`]);
    await git(["config", "user.name", "Local Test"]);
    await git(["config", "user.email", "local@example.invalid"]);
    await git(["config", "core.hooksPath", empty]);
    await writeFile(join(cwd, "seed.txt"), "seed\n");
    await git(["add", "seed.txt"]); await git(["commit", "-m", "seed"]);
    wt = await createWorktree(pi, cwd, "preservation-test");
    assert.ok(wt);
    await fn({ cwd, wt, pi, git, calls, failWhen(predicate) { fail = predicate; }, beforeGit(callback) { before = callback; } });
  } finally {
    if (wt && existsSync(wt.path)) await git(["worktree", "remove", "--force", wt.path]).catch(() => {});
    await rm(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  }
}

for (const operation of ["status", "add", "commit", "branch"]) {
  test(`${operation} failure preserves uncommitted or detached results and reports recovery`, () => fixture(async ({ cwd, wt, pi, git, calls, failWhen }) => {
    await writeFile(join(wt.path, "result.txt"), "irreplaceable child result");
    failWhen(args => args[0] === operation);
    const result = await cleanupWorktree(pi, cwd, wt, "Preserve child work");
    assert.equal(result.cleanupStatus, "retained");
    assert.equal(result.path, wt.path);
    assert.match(result.error, /Injected Git failure/);
    assert.equal(result.hasChanges, operation === "status" ? null : true);
    assert.equal(await readFile(join(wt.path, "result.txt"), "utf8"), "irreplaceable child result");
    assert.equal(result.branch, undefined, "never name a branch that failed to save");
    assert.equal(calls.some(args => args[0] === "worktree" && args[1] === "remove"), false);
    if (operation === "branch") assert.match((await git(["show", "HEAD:result.txt"], wt.path)).stdout, /irreplaceable/);
  }));
}

test("successful save creates a reachable branch before removing the worktree", () => fixture(async ({ cwd, wt, pi, git, calls }) => {
  await writeFile(join(wt.path, "result.txt"), "saved result");
  const result = await cleanupWorktree(pi, cwd, wt, "Save child work");
  assert.equal(result.cleanupStatus, "removed");
  assert.equal(result.hasChanges, true);
  assert.equal(result.error, undefined);
  assert.equal(result.path, undefined);
  assert.equal(existsSync(wt.path), false);
  assert.equal((await git(["show", `${result.branch}:result.txt`])).stdout, "saved result");
  assert.equal(calls.some(args => args.includes("--force")), false);
}));

test("unchanged worktree is removed without a result branch", () => fixture(async ({ cwd, wt, pi }) => {
  const result = await cleanupWorktree(pi, cwd, wt, "No changes");
  assert.equal(result.cleanupStatus, "removed");
  assert.equal(result.hasChanges, false);
  assert.equal(result.branch, undefined);
  assert.equal(existsSync(wt.path), false);
}));

test("already committed detached work is saved before removal", () => fixture(async ({ cwd, wt, pi, git }) => {
  await writeFile(join(wt.path, "result.txt"), "agent committed result");
  await git(["add", "result.txt"], wt.path); await git(["commit", "-m", "agent change"], wt.path);
  const result = await cleanupWorktree(pi, cwd, wt, "Already committed");
  assert.equal(result.hasChanges, true);
  assert.equal(result.cleanupStatus, "removed");
  assert.equal((await git(["show", `${result.branch}:result.txt`])).stdout, "agent committed result");
}));

for (const changed of [false, true]) {
  test(`remove failure preserves worktree and accurate branch metadata (changed=${changed})`, () => fixture(async ({ cwd, wt, pi, git, failWhen }) => {
    if (changed) await writeFile(join(wt.path, "result.txt"), "retained saved result");
    failWhen(args => args[0] === "worktree" && args[1] === "remove");
    const result = await cleanupWorktree(pi, cwd, wt, "Retain on removal failure");
    assert.equal(result.cleanupStatus, "retained");
    assert.equal(result.hasChanges, changed);
    assert.equal(result.path, wt.path);
    assert.match(result.error, /Injected Git failure/);
    assert.equal(existsSync(wt.path), true);
    if (changed) assert.equal((await git(["show", `${result.branch}:result.txt`])).stdout, "retained saved result");
    else assert.equal(result.branch, undefined);
  }));
}

test("ignored child output is retained instead of relying on Git removal", () => fixture(async ({ cwd, wt, pi, git }) => {
  await writeFile(join(wt.path, ".gitignore"), "ignored-result.txt\n");
  await git(["add", ".gitignore"], wt.path); await git(["commit", "-m", "ignore output"], wt.path);
  await writeFile(join(wt.path, "ignored-result.txt"), "ignored but valuable output");
  const result = await cleanupWorktree(pi, cwd, wt, "Ignored result");
  assert.equal(result.cleanupStatus, "retained");
  assert.equal(await readFile(join(wt.path, "ignored-result.txt"), "utf8"), "ignored but valuable output");
}));

test("concurrent files written just before removal are retained", () => fixture(async ({ cwd, wt, pi, beforeGit }) => {
  beforeGit(async args => {
    if (args[0] === "worktree" && args[1] === "remove") await writeFile(join(wt.path, "late-output.txt"), "late child output");
  });
  const result = await cleanupWorktree(pi, cwd, wt, "Late result");
  assert.equal(result.cleanupStatus, "retained");
  assert.equal(await readFile(join(wt.path, "late-output.txt"), "utf8"), "late child output");
}));

test("missing worktree is an explicit failure, not a no-change success", () => fixture(async ({ cwd, wt, pi, git }) => {
  await git(["worktree", "remove", wt.path]);
  const result = await cleanupWorktree(pi, cwd, wt, "Missing output");
  assert.equal(result.cleanupStatus, "missing");
  assert.equal(result.hasChanges, null);
  assert.equal(result.path, wt.path);
  assert.ok(result.error);
}));
