import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { permissions, protect, readFileState, checkParents } from "./platform.ts";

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
