import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { createCipheriv, createHash, randomBytes, randomUUID, scryptSync } from "node:crypto";
import { ARCHIVE_LIMITS, CHECKPOINT_MANIFEST_LIMIT, readArchive, validateManifest, writeArchive } from "./archive.ts";
import { captureUndo } from "./undo-checkpoint.ts";
import { restoreBackup, inspectBackup } from "./index.ts";
import { checkpointPath } from "./checkpoints.ts";

const password = "synthetic-checkpoint-limit-password";
const invalid = /^Invalid backup or password$/;
const digest = data => createHash("sha256").update(data).digest("hex");
function manifest() {
  return { formatVersion: 2, archiveId: randomUUID(), appVersion: "test", sdkVersion: "test", createdAt: "2026-01-01T00:00:00.000Z",
    roots: [{ id: "agent", kind: "agent", label: "Agent", originalPath: "/synthetic" }],
    resources: [], entries: [], warnings: [], checkpoint: { version: 1, absent: [], permissions: [] } };
}
function collection(m) {
  return { manifest: m, entries: m.entries.map(e => ({ ...e, data: Buffer.alloc(0) })),
    preview: { entries: m.entries.length, bytes: 0, kinds: {}, warnings: [], blockers: [], roots: m.roots, resources: m.resources, fingerprint: "synthetic" } };
}
async function fixture(t) {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), "checkpoint-limits-"));
  t.after(() => fs.rm(base, { recursive: true, force: true }));
  return base;
}
const prefix = size => { const p = Buffer.alloc(4); p.writeUInt32BE(size); return p; };
const frame = value => { const b = Buffer.from(JSON.stringify(value)); return Buffer.concat([prefix(b.length), b]); };
// Seal intentionally invalid tails without passing through the production writer's validators.
async function seal(file, m, tail = frame(m)) {
  const header = Buffer.alloc(48); Buffer.from("PIDESK02").copy(header);
  header.writeUInt32BE(16384, 8); header.writeUInt32BE(8, 12); header.writeUInt32BE(1, 16);
  randomBytes(16).copy(header, 20); randomBytes(12).copy(header, 36);
  const key = scryptSync(password, header.subarray(20, 36), 32, { N: 16384, r: 8, p: 1 });
  const cipher = createCipheriv("aes-256-gcm", key, header.subarray(36)); cipher.setAAD(header);
  const out = await fs.open(file, "w", 0o600);
  try {
    await out.writeFile(header); await out.writeFile(cipher.update(frame({ formatVersion: 2, count: m.entries.length })));
    for (const e of m.entries) await out.writeFile(cipher.update(frame(e)));
    await out.writeFile(cipher.update(tail)); await out.writeFile(cipher.final()); await out.writeFile(cipher.getAuthTag());
  } finally { cipher.destroy(); key.fill(0); await out.close(); }
}
function errorIsInvalid(error) { assert.match(error.message, invalid); assert.equal(error.cause, undefined); return true; }

test("2500 zero-byte entries with bounded repeated SDDL exceed 32MiB and roundtrip only with internal opt-in", async t => {
  const base = await fixture(t), m = manifest();
  const acl = "O:SYG:SYD:P" + "(A;;FA;;;SY)".repeat(1200);
  assert.ok(Buffer.byteLength(acl) < 1024 * 1024);
  m.resources.push({ id: "extensions", rootId: "agent", relativePath: "extensions", label: "Extensions", kind: "extensions", executable: true, sensitive: false, availability: "offlineReady" });
  for (let i = 0; i < 2500; i++) {
    const relativePath = `extensions/unit-${i}.js`;
    m.entries.push({ path: `agent/${relativePath}`, rootId: "agent", resourceId: "extensions", relativePath, size: 0, sha256: digest(""), kind: "extensions" });
    m.checkpoint.permissions.push({ rootId: "agent", relativePath, mode: 0o600, uid: 0, gid: 0, acl });
  }
  const bytes = Buffer.byteLength(JSON.stringify(m));
  t.diagnostic(`synthetic checkpoint manifest bytes=${bytes}, entries=${m.entries.length}`);
  assert.ok(bytes > ARCHIVE_LIMITS.manifest && bytes < CHECKPOINT_MANIFEST_LIMIT);
  assert.doesNotThrow(() => validateManifest(m));
  const archivePath = path.join(base, "large.pibak");
  const written = await writeArchive({ outputPath: archivePath, password, collection: collection(m) });
  assert.equal(written.entries, 2500); assert.ok(written.bytes > ARCHIVE_LIMITS.manifest);
  const read = await readArchive({ archivePath, password, allowCheckpointManifest: true });
  try { assert.deepEqual(read.manifest, m); } finally { read.key.fill(0); }
  await assert.rejects(readArchive({ archivePath, password }), errorIsInvalid);
  await assert.rejects(inspectBackup({ archivePath, password }), errorIsInvalid);
  await assert.rejects(readArchive({ archivePath, password: "wrong", allowCheckpointManifest: true }), errorIsInvalid);
  const file = await fs.open(archivePath, "r+");
  try { const stat = await file.stat(), tag = Buffer.alloc(1); await file.read(tag, 0, 1, stat.size - 1); tag[0] ^= 1; await file.write(tag, 0, 1, stat.size - 1); }
  finally { await file.close(); }
  await assert.rejects(readArchive({ archivePath, password, allowCheckpointManifest: true }), errorIsInvalid);
});

test("ordinary manifests remain limited to 32MiB even for an opted-in reader", async t => {
  const base = await fixture(t), m = manifest(); delete m.checkpoint;
  m.warnings = Array(9000).fill("w".repeat(4096));
  assert.ok(Buffer.byteLength(JSON.stringify(m)) > ARCHIVE_LIMITS.manifest);
  assert.throws(() => validateManifest(m), errorIsInvalid);
  const archivePath = path.join(base, "ordinary.pibak"); await seal(archivePath, m);
  await assert.rejects(readArchive({ archivePath, password, allowCheckpointManifest: true }), errorIsInvalid);
  await assert.rejects(writeArchive({ outputPath: path.join(base, "not-published.pibak"), password, collection: collection(m) }), /EXPORT_MANIFEST_INVALID/);
});

test("128MiB checkpoint cap applies before tail allocation and in schema validation", async t => {
  const base = await fixture(t), m = manifest(), archivePath = path.join(base, "oversize.pibak");
  const byteLength = Buffer.byteLength;
  const mock = t.mock.method(Buffer, "byteLength", (value, ...args) => typeof value === "string" && value.includes('"checkpoint"') ? CHECKPOINT_MANIFEST_LIMIT + 1 : byteLength(value, ...args));
  assert.throws(() => validateManifest(m), errorIsInvalid); mock.mock.restore();
  await seal(archivePath, m, prefix(CHECKPOINT_MANIFEST_LIMIT + 1));
  const alloc = Buffer.alloc;
  const allocations = t.mock.method(Buffer, "alloc", (size, ...args) => { assert.ok(size <= CHECKPOINT_MANIFEST_LIMIT); return alloc(size, ...args); });
  await assert.rejects(readArchive({ archivePath, password, allowCheckpointManifest: true }), errorIsInvalid);
  assert.equal(allocations.mock.calls.some(call => call.arguments[0] > CHECKPOINT_MANIFEST_LIMIT), false);
});

test("restoreBackup opts in only for the exact internal UUID checkpoint path before decryption", async t => {
  const base = await fixture(t), agentDir = path.join(base, "agent");
  await fs.mkdir(path.join(agentDir, ".backup-history"), { recursive: true });
  const id = randomUUID(), m = manifest(), size = ARCHIVE_LIMITS.manifest + 17;
  const internal = checkpointPath(agentDir, id);
  const cases = [
    [internal, true],
    [path.join(base, `${id}.pibak`), false],
    [path.join(agentDir, ".backup-history", "not-a-uuid.pibak"), false],
    [path.join(agentDir, ".backup-history", `${id}.other`), false],
    [path.join(agentDir, ".backup-history", `${id.toUpperCase()}.pibak`), false],
  ];
  const alloc = Buffer.alloc; let attempted = false;
  t.mock.method(Buffer, "alloc", (length, ...args) => {
    if (length === size) { attempted = true; throw new Error("Synthetic allocation boundary reached"); }
    return alloc(length, ...args);
  });
  for (const [archivePath, expected] of cases) {
    await seal(archivePath, m, prefix(size)); attempted = false;
    await assert.rejects(restoreBackup({ agentDir, archivePath, password }), errorIsInvalid);
    assert.equal(attempted, expected, `internal allocation gate for ${path.basename(archivePath)}`);
  }
  assert.deepEqual((await fs.readdir(agentDir)).filter(name => name.startsWith(".backup-restore-full-")), []);
});

test("small checkpoints remain readable by default but external restore remains forbidden", async t => {
  const base = await fixture(t), agentDir = path.join(base, "agent"); await fs.mkdir(agentDir);
  const archivePath = path.join(base, `${randomUUID()}.pibak`), m = manifest();
  await writeArchive({ outputPath: archivePath, password, collection: collection(m) });
  const read = await readArchive({ archivePath, password }); read.key.fill(0);
  await assert.rejects(restoreBackup({ agentDir, archivePath, password }), /Only internal checkpoints/);
});

test("local capture capacity and generated schema failures use fixed errors without secrets", async t => {
  const base = await fixture(t), m = manifest(); delete m.checkpoint;
  const options = { agentDir: base, manifest: m, roots: { agent: base }, plan: { entries: [], roots: { agent: base } } };
  const byteLength = Buffer.byteLength;
  const mock = t.mock.method(Buffer, "byteLength", (value, ...args) => typeof value === "string" && value.includes('"checkpoint"') ? CHECKPOINT_MANIFEST_LIMIT + 1 : byteLength(value, ...args));
  await assert.rejects(captureUndo(options), error => {
    assert.equal(error.message, "Undo checkpoint manifest exceeds capacity (CHECKPOINT_MANIFEST_LIMIT)"); assert.equal(error.cause, undefined); return true;
  });
  mock.mock.restore();
  const secret = "SYNTHETIC_PRIVATE_ACL_AND_PATH";
  await assert.rejects(captureUndo({ ...options, progress: () => { m.appVersion = secret + "\u0000"; } }), error => {
    assert.equal(error.message, "Undo checkpoint manifest validation failed (CHECKPOINT_MANIFEST_INVALID)");
    assert.equal(error.cause, undefined); assert.equal(error.stack.includes(secret), false); assert.equal(error.message.includes(base), false); return true;
  });
  m.appVersion = "test";
  await assert.rejects(captureUndo({ ...options, restoreDirectories: [{ rootId: "agent", relativePath: "../outside", mode: 0o700, uid: 0, gid: 0 }] }), /Unsafe undo directory boundary/);
});

test("larger capacity does not relax checkpoint path, ACL or entry-count constraints", () => {
  for (const mutate of [
    m => { m.checkpoint.absent.push({ rootId: "agent", relativePath: "../escape" }); },
    m => { m.checkpoint.removedDirectories = [{ rootId: "agent", relativePath: "extensions/unit", mode: 0o700, uid: 0, gid: 0, acl: "x".repeat(1024 * 1024 + 1) }]; },
    m => { m.entries = Array(ARCHIVE_LIMITS.entries + 1).fill({}); },
  ]) { const m = manifest(); mutate(m); assert.throws(() => validateManifest(m), errorIsInvalid); }
});
