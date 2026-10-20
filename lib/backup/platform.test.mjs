import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { permissions, protect, verifyPrivate, restorePermissions, readFileState, checkParents } from "./platform.ts";

const exec = promisify(execFile);
async function fixture(t) {
  const home = await fs.mkdtemp(path.join(os.tmpdir(), "pi-permissions-"));
  t.after(() => fs.rm(home, { recursive: true, force: true }));
  return home;
}

test("file observations return the fresh parent chain for present and absent files", async t => {
  const home = await fixture(t), file = path.join(home, "file.txt");
  await fs.writeFile(file, "content");
  const observation = await readFileState(file);
  assert.equal(observation.state.size, 7);
  assert.deepEqual(observation.parents, await checkParents(home));
  const absent = await readFileState(path.join(home, "missing", "file.txt"));
  assert.equal(absent.state, null);
  assert.deepEqual(absent.parents, await checkParents(home));
});

test("missing file observations still reject a linked parent", async t => {
  const home = await fixture(t), directory = path.join(home, "real"), link = path.join(home, "link");
  await fs.mkdir(directory);
  await fs.symlink(directory, link, process.platform === "win32" ? "junction" : "dir");
  await assert.rejects(readFileState(path.join(link, "missing.txt")), /Link\/reparse|Reparse/);
});

test("Windows protection remains idempotent and original ACLs restore exactly", { skip: process.platform !== "win32" }, async t => {
  const home = await fixture(t), directory = path.join(home, "权限 ' [literal]"), file = path.join(directory, "file.txt");
  await fs.mkdir(directory); await fs.writeFile(file, "private content");
  for (const target of [file, directory]) {
    const isDirectory = target === directory, before = await permissions(target);
    await assert.rejects(verifyPrivate(target, isDirectory), /Windows backup permission|Unsafe/);
    await protect(target, isDirectory);
    await verifyPrivate(target, isDirectory);
    const protectedState = await permissions(target);
    await protect(target, isDirectory);
    assert.deepEqual(await permissions(target), protectedState);
    await restorePermissions(target, before);
    assert.deepEqual(await permissions(target), before);
  }
  assert.equal(await fs.readFile(file, "utf8"), "private content");
});

test("Windows permission operations refuse junctions without touching their target", { skip: process.platform !== "win32" }, async t => {
  const home = await fixture(t), directory = path.join(home, "real"), link = path.join(home, "junction");
  await fs.mkdir(directory); await fs.symlink(directory, link, "junction");
  const before = await permissions(directory);
  await assert.rejects(permissions(link), /Windows backup permission/);
  await assert.rejects(protect(link, true), /Windows backup permission/);
  await assert.rejects(verifyPrivate(link, true), /Unsafe private path/);
  assert.deepEqual(await permissions(directory), before);
});

test("native Windows ACL reads match Get-Acl for inherited and protected file/directory ACLs", { skip: process.platform !== "win32" }, async t => {
  const home = await fixture(t), directory = path.join(home, "目录 ' [test]"), file = path.join(directory, "测试.txt");
  await fs.mkdir(directory);
  await fs.writeFile(file, "content");
  const script = "$ErrorActionPreference='Stop';$p=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($env:PI_TEST_ACL_PATH));(Get-Acl -LiteralPath $p).GetSecurityDescriptorSddlForm([Security.AccessControl.AccessControlSections]'Access,Owner,Group')";
  async function expected(p) {
    const { stdout } = await exec(path.join(process.env.SystemRoot, "System32", "WindowsPowerShell", "v1.0", "powershell.exe"), ["-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(script, "utf16le").toString("base64")], { windowsHide: true, env: { ...process.env, PI_TEST_ACL_PATH: Buffer.from(p).toString("base64") } });
    return stdout.trim();
  }
  for (const target of [directory, file]) {
    assert.equal((await permissions(target)).acl, await expected(target));
    await protect(target, target === directory);
    assert.equal((await permissions(target)).acl, await expected(target));
  }
});
