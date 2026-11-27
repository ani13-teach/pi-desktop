import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import test from "node:test";
import { permissions, protect, verifyPrivate, renameNoReplace, digest } from "./platform.ts";
import { recoverTransactions, executeRestore } from "./transaction.ts";
import { BACKUP_SDK_VERSION } from "./runtime.ts";

const exec = promisify(execFile);
const windows = { skip: process.platform !== "win32" };
async function fixture(t) {
  const home = await fs.mkdtemp(path.join(os.tmpdir(), "pi-backup-acl-"));
  t.after(() => fs.rm(home, { recursive: true, force: true }));
  const agentDir = path.join(home, "agent"), base = path.join(agentDir, ".backup-transactions");
  await fs.mkdir(agentDir); await protect(agentDir, true); await fs.mkdir(base);
  await changeAcl(base, "inherited");
  return { home, agentDir, base };
}
async function changeAcl(target, variant) {
  const script = `
$ErrorActionPreference='Stop'
$p=[Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($env:PI_TEST_PATH))
$acl=[IO.Directory]::GetAccessControl($p)
$sid=[Security.Principal.WindowsIdentity]::GetCurrent().User
$acl.SetOwner($sid)
if ($env:PI_TEST_VARIANT -notin @('missing','limited','propagation')) {
 $acl.SetAccessRuleProtection($false,$false)
 foreach ($r in @($acl.GetAccessRules($true,$false,[Security.Principal.SecurityIdentifier]))) { $acl.PurgeAccessRules($r.IdentityReference) }
}
switch ($env:PI_TEST_VARIANT) {
 'extra' { $acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new([Security.Principal.SecurityIdentifier]::new('S-1-1-0'),'Read','ContainerInherit,ObjectInherit','None','Allow')) }
 'explicit' { $acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new($sid,'Read','None','None','Allow')) }
 'deny' { $acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new([Security.Principal.SecurityIdentifier]::new('S-1-5-18'),'Write','None','None','Deny')) }
 'missing' { $acl.SetAccessRuleProtection($true,$true); $acl.PurgeAccessRules([Security.Principal.SecurityIdentifier]::new('S-1-5-18')) }
 'limited' { $acl.SetAccessRuleProtection($true,$true); $acl.PurgeAccessRules([Security.Principal.SecurityIdentifier]::new('S-1-5-18')); $acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new([Security.Principal.SecurityIdentifier]::new('S-1-5-18'),'Read','ContainerInherit,ObjectInherit','None','Allow')) }
 'propagation' { $acl.SetAccessRuleProtection($true,$true); $acl.PurgeAccessRules([Security.Principal.SecurityIdentifier]::new('S-1-5-18')); $acl.AddAccessRule([Security.AccessControl.FileSystemAccessRule]::new([Security.Principal.SecurityIdentifier]::new('S-1-5-18'),'FullControl','ContainerInherit,ObjectInherit','NoPropagateInherit','Allow')) }
}
[IO.Directory]::SetAccessControl($p,$acl)
`;
  await exec(path.join(process.env.SystemRoot, "System32", "WindowsPowerShell", "v1.0", "powershell.exe"), ["-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(script, "utf16le").toString("base64")], {
    windowsHide: true, env: { ...process.env, PI_TEST_PATH: Buffer.from(target).toString("base64"), PI_TEST_VARIANT: variant },
  });
}

test("Windows startup repairs an equivalent inherited transaction root and stays idempotent", windows, async t => {
  const { agentDir, base } = await fixture(t), parent = await permissions(agentDir);
  const child = path.join(base, "unrecognized.txt"); await fs.writeFile(child, "untouched");
  await assert.rejects(verifyPrivate(base, true), /: Unsafe owner\/inheritance$/);
  const result = await recoverTransactions({ agentDir });
  assert.equal(result.blocked, true); // The unknown entry is retained for review.
  await verifyPrivate(base, true);
  const repaired = await permissions(base);
  await recoverTransactions({ agentDir });
  assert.deepEqual(await permissions(base), repaired);
  assert.deepEqual(await permissions(agentDir), parent);
  assert.equal(await fs.readFile(child, "utf8"), "untouched");
});

test("Windows startup accepts the repaired empty transaction root", windows, async t => {
  const { agentDir, base } = await fixture(t);
  assert.deepEqual(await recoverTransactions({ agentDir }), { recovered: 0, blocked: false, warnings: [] });
  await verifyPrivate(base, true);
});

test("Windows startup repairs inherited permissions before rolling back a pending transaction", windows, async t => {
  const { home, agentDir, base } = await fixture(t), stageDir = path.join(home, "stage"), target = path.join(agentDir, "auth.json");
  await fs.mkdir(stageDir); await fs.writeFile(path.join(stageDir, "0"), "NEW"); await fs.writeFile(target, "OLD");
  const manifest = {
    formatVersion: 2, archiveId: "acl-recovery", appVersion: "test", sdkVersion: BACKUP_SDK_VERSION, createdAt: new Date().toISOString(),
    roots: [{ id: "agent", kind: "agent", label: "Agent", originalPath: "old" }],
    resources: [{ id: "auth", rootId: "agent", relativePath: "auth.json", label: "Credentials", kind: "auth", executable: false, sensitive: true, availability: "offlineReady" }],
    entries: [{ path: "agent/auth.json", relativePath: "auth.json", rootId: "agent", resourceId: "auth", kind: "auth", size: 3, sha256: digest("NEW") }], warnings: [],
  };
  await assert.rejects(executeRestore({ agentDir, stageDir, manifest, configurationConsent: true, decisions: [{ resourceId: "auth", conflict: "replace", activation: "enable" }], fault: phase => {
    if (phase === "published") throw Object.assign(new Error("crash"), { simulatedCrash: true });
  } }), /crash/);
  await changeAcl(base, "inherited");
  await assert.rejects(verifyPrivate(base, true), /: Unsafe owner\/inheritance$/);
  assert.deepEqual(await recoverTransactions({ agentDir }), { recovered: 1, blocked: false, warnings: [] });
  assert.equal(await fs.readFile(target, "utf8"), "OLD");
  await verifyPrivate(base, true);
});

for (const variant of ["extra", "explicit", "deny"]) test(`Windows startup refuses ${variant} transaction ACLs without changing them`, windows, async t => {
  const { agentDir, base } = await fixture(t);
  await changeAcl(base, variant);
  const before = await permissions(base);
  await assert.rejects(recoverTransactions({ agentDir }), /: Unsafe ACL$/);
  assert.deepEqual(await permissions(base), before);
});

for (const variant of ["missing", "limited", "propagation"]) test(`Windows startup refuses inherited ${variant} ACLs without widening permissions`, windows, async t => {
  const { home, agentDir, base } = await fixture(t);
  await fs.rmdir(base);
  await changeAcl(agentDir, variant);
  await fs.mkdir(base); await changeAcl(base, "inherited");
  const before = await permissions(base);
  await assert.rejects(recoverTransactions({ agentDir }), /: Unsafe ACL$/);
  assert.deepEqual(await permissions(base), before);
  await protect(agentDir, true); // Keep fixture cleanup independent of the mutated parent.
});

test("Windows recovery does not normalize inherited file ACLs", windows, async t => {
  const { base } = await fixture(t), file = path.join(base, "file.txt");
  await fs.writeFile(file, "content");
  const before = await permissions(file);
  await assert.rejects(verifyPrivate(file, false, { repairInherited: true }), /: Unsafe owner\/inheritance$/);
  assert.deepEqual(await permissions(file), before);
});

test("Windows recovery refuses a linked transaction root and leaves its target unchanged", windows, async t => {
  const { home, agentDir, base } = await fixture(t), target = path.join(home, "outside");
  await fs.rmdir(base); await fs.mkdir(target);
  const before = await permissions(target);
  await fs.symlink(target, base, "junction");
  await assert.rejects(recoverTransactions({ agentDir }), /Link\/reparse|Reparse/);
  assert.deepEqual(await permissions(target), before);
});

test("Windows worker returns only fixed reasons and redacts arbitrary system errors", windows, async t => {
  const { home, base } = await fixture(t), link = path.join(home, "junction");
  await fs.symlink(base, link, "junction");
  await assert.rejects(permissions(link), { message: "Windows backup permission/atomic file operation failed: Reparse point refused" });
  await assert.rejects(protect(path.join(home, "SECRET-PATH-that-does-not-exist")), { message: "Windows backup permission/atomic file operation failed" });
  const from = path.join(home, "from"), to = path.join(home, "to");
  await fs.writeFile(from, "source"); await fs.writeFile(to, "existing");
  await assert.rejects(renameNoReplace(from, to), { message: "Windows backup permission/atomic file operation failed: Atomic move failed" });
  assert.equal(await fs.readFile(to, "utf8"), "existing");
  await verifyPrivate(base, true, { repairInherited: true });
});
