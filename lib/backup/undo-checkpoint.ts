import fs from "node:fs/promises";
import { constants, type Stats } from "node:fs";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type { BackupEntry, BackupManifest, BackupResource, Collection, OperationOptions, SourceEntry } from "./types.ts";
import type { InternalPlan, PlannedEntry } from "./restore-plan.ts";
import type { DeleteEntry } from "./transaction.ts";
import { allowedCheckpointDirectory, ARCHIVE_LIMITS, CHECKPOINT_MANIFEST_LIMIT, validArchivePath, validateManifest } from "./archive.ts";
import { abort, checkParents, digest, maybeStat, permissions, readFileState, sameIdentity, verifyParents, within, type FileState, type Identity, type Permissions } from "./platform.ts";
import { automaticRoot } from "./snapshot-rules.ts";
import { validateBackupUiState } from "../../shared/backup-preferences.ts";

type Location = { rootId: string; relativePath: string };
type RemovedDirectory = Location & Permissions;
type CaptureOptions = OperationOptions & {
  agentDir: string; homeDir?: string; manifest: BackupManifest; roots: Record<string, string>; plan: InternalPlan;
  deletions?: DeleteEntry[]; pruneDirs?: { path: string; identity: Identity }[]; restoreDirectories?: RemovedDirectory[]; uiState?: Record<string, string>;
};
const fold = (s: string) => s.normalize("NFC").toLowerCase();
const changed = () => new Error("Restore target changed before undo capture");
function matches(stat: Stats, state: FileState) {
  return stat.isFile() && !stat.isSymbolicLink() && sameIdentity(stat, state) && stat.size === state.size &&
    stat.mtimeMs === state.mtimeMs && stat.ctimeMs === state.ctimeMs;
}
function savedPermissions(state: Permissions): Permissions {
  return { mode: state.mode, uid: state.uid, gid: state.gid, ...(state.acl !== undefined ? { acl: state.acl } : {}) };
}
function automaticRoots(manifest: BackupManifest, agentDir: string, homeDir = os.homedir()) {
  const roots: Record<string, string> = Object.create(null);
  for (const root of manifest.roots) if (root.kind !== "ui") roots[root.id] = automaticRoot(root, agentDir, homeDir);
  const effective = new Set<string>();
  for (const resource of manifest.resources) {
    const target = fold(path.resolve(roots[resource.rootId], resource.relativePath));
    if (effective.has(target)) throw new Error("Overlapping undo resource boundaries");
    effective.add(target);
  }
  for (const target of effective) {
    for (let parent = path.dirname(target); parent !== path.dirname(parent); parent = path.dirname(parent))
      if (effective.has(parent)) throw new Error("Overlapping undo resource boundaries");
  }
  return roots;
}
async function rawBefore(item: PlannedEntry, signal?: AbortSignal): Promise<Buffer | null> {
  abort(signal);
  if (item.parents.length) await verifyParents(item.parents);
  await checkParents(path.dirname(item.target), true);
  const named = await maybeStat(item.target), expected = item.state;
  if (!expected) {
    if (named) throw changed();
    return null;
  }
  if (!named || !matches(named, expected) || expected.size > ARCHIVE_LIMITS.file) throw changed();
  const handle = await fs.open(item.target, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  try {
    if (!matches(await handle.stat(), expected)) throw changed();
    const chunks: Buffer[] = [];
    for (let offset = 0; offset < expected.size;) {
      abort(signal);
      const chunk = Buffer.alloc(Math.min(65536, expected.size - offset));
      const { bytesRead } = await handle.read(chunk, 0, chunk.length, offset);
      if (!bytesRead) throw changed();
      chunks.push(chunk.subarray(0, bytesRead)); offset += bytesRead;
    }
    const data = Buffer.concat(chunks);
    if (digest(data) !== expected.hash || !matches(await handle.stat(), expected) ||
      JSON.stringify(await permissions(item.target)) !== JSON.stringify(savedPermissions(expected))) throw changed();
    const after = await fs.lstat(item.target);
    if (!matches(after, expected)) throw changed();
    if (item.parents.length) await verifyParents(item.parents);
    abort(signal);
    return data;
  } finally { await handle.close(); }
}
async function directoryState(target: string) {
  const parents = await checkParents(target, true), stat = await maybeStat(target);
  const checked = parents.at(-1);
  if (stat && (!stat.isDirectory() || stat.isSymbolicLink() || checked?.path !== target || !sameIdentity(stat, checked.identity)))
    throw new Error("Unsafe undo directory identity");
  await verifyParents(parents);
  return stat;
}
async function missingParents(target: string, root: string, signal?: AbortSignal, includeTarget = false): Promise<string[]> {
  const missing: string[] = [];
  for (let parent = includeTarget ? target : path.dirname(target); parent !== root; parent = path.dirname(parent)) {
    abort(signal);
    if (!within(root, parent)) throw new Error("Unsafe undo directory boundary");
    if (await maybeStat(parent)) { await checkParents(parent); break; }
    missing.push(parent);
  }
  return missing;
}
/** Capture only the final mutation list. Files are opaque bytes, including malformed configuration and identity files. */
export async function captureUndo(o: CaptureOptions): Promise<Collection> {
  abort(o.signal); validateManifest(o.manifest);
  const expectedRoots = automaticRoots(o.manifest, o.agentDir, o.homeDir);
  const resourceByPath = new Map(o.manifest.resources.map(r => [`${r.rootId}/${r.relativePath}`, r]));
  function resourceFor(location: Location): BackupResource {
    if (!validArchivePath(location.relativePath)) throw new Error("Invalid undo mutation path");
    const parts = location.relativePath.split("/");
    for (let n = parts.length; n > 0; n--) {
      const resource = resourceByPath.get(`${location.rootId}/${parts.slice(0, n).join("/")}`);
      if (resource) return resource;
    }
    throw new Error("Undo mutation outside resource boundary");
  }
  const mutations: { item: PlannedEntry; location: Location; resource: BackupResource }[] = [];
  for (const item of o.plan.entries) {
    const entry = o.manifest.entries[item.index];
    if (!entry) throw new Error("Undo mutation has no manifest entry");
    mutations.push({ item, location: entry, resource: resourceFor(entry) });
  }
  for (const item of o.deletions ?? []) {
    if (!item.state) throw new Error("Undo deletion has no original state");
    mutations.push({ item, location: item, resource: resourceFor(item) });
  }
  if (mutations.length > ARCHIVE_LIMITS.entries) throw new Error("Undo mutation limit exceeded");
  if ((o.pruneDirs?.length ?? 0) + (o.restoreDirectories?.length ?? 0) > ARCHIVE_LIMITS.entries) throw new Error("Undo directory limit exceeded");
  const directoryRoots = [...o.manifest.roots].filter(r => r.kind !== "ui").sort((a, b) =>
    ["agent", "home", "project", "external"].indexOf(a.kind) - ["agent", "home", "project", "external"].indexOf(b.kind));
  const directoryRootIds = new Set<string>(), removedTargets = new Set<string>();
  function directoryLocation(target: string): { location: Location; root: string } {
    let descriptor = directoryRoots.find(r => {
      const root = automaticRoot(r, o.agentDir, o.homeDir ?? os.homedir());
      const relative = path.relative(root, target).split(path.sep).join("/");
      return root !== target && within(root, target) && allowedCheckpointDirectory(r, relative);
    });
    if (!descriptor) throw new Error("Unsafe undo directory boundary");
    // External roots require exactly one file resource. Empty-directory-only checkpoints use the agent's managed namespace instead.
    if (descriptor.kind === "external") {
      let agent = directoryRoots.find(r => r.kind === "agent");
      if (!agent) {
        let id = "undo-agent";
        for (let n = 1; o.manifest.roots.some(r => fold(r.id) === fold(id)); n++) id = `undo-agent-${n}`;
        agent = { id, kind: "agent", label: "Agent", originalPath: path.resolve(o.agentDir) };
        directoryRoots.unshift(agent);
      }
      descriptor = agent;
    }
    const root = automaticRoot(descriptor, o.agentDir, o.homeDir ?? os.homedir());
    const relativePath = path.relative(root, target).split(path.sep).join("/");
    if (root === target || !within(root, target) || !allowedCheckpointDirectory(descriptor, relativePath) ||
      (Object.hasOwn(o.roots, descriptor.id) && o.roots[descriptor.id] !== root)) throw new Error("Unsafe undo directory boundary");
    return { location: { rootId: descriptor.id, relativePath }, root };
  }
  const removed = (o.pruneDirs ?? []).map(item => {
    if (!path.isAbsolute(item.path) || path.resolve(item.path) !== item.path ||
      !item.identity || [item.identity.dev, item.identity.ino].some(n => !Number.isInteger(n) || n < 0))
      throw new Error("Invalid undo directory identity/path");
    const key = fold(item.path);
    if (removedTargets.has(key)) throw new Error("Duplicate undo directory");
    removedTargets.add(key);
    const { location } = directoryLocation(item.path);
    directoryRootIds.add(location.rootId);
    return { item, location };
  });
  const restoreTargets = new Set<string>();
  const restored = (o.restoreDirectories ?? []).map(item => {
    const descriptor = o.manifest.roots.find(r => r.id === item.rootId), root = o.roots[item.rootId];
    if (!descriptor || !validArchivePath(item.relativePath) || !allowedCheckpointDirectory(descriptor, item.relativePath) ||
      !root || root !== expectedRoots[item.rootId] || root !== o.plan.roots[item.rootId]) throw new Error("Unsafe undo directory boundary");
    const target = path.resolve(root, item.relativePath);
    if (target === root || !within(root, target)) throw new Error("Unsafe undo directory boundary");
    const key = fold(target);
    if (restoreTargets.has(key) || removedTargets.has(key)) throw new Error("Duplicate/conflicting undo directory");
    restoreTargets.add(key);
    return { target, ...directoryLocation(target) };
  });
  const checkpoint: NonNullable<BackupManifest["checkpoint"]> = { version: 1, absent: [], permissions: [] };
  const entries: SourceEntry[] = [], retained = new Set<string>(), seen = new Set<string>(), directoryTargets = new Set<string>();
  let total = 0;
  const report = (completed: number) => {
    o.progress?.({ operationId: o.operationId ?? "", phase: "checkpoint", completed, total: mutations.length + restored.length + removed.length });
    abort(o.signal);
  };
  report(0);
  for (const [n, { item, location, resource }] of mutations.entries()) {
    abort(o.signal);
    const root = o.roots[location.rootId], target = root && path.resolve(root, location.relativePath);
    if (!root || root !== expectedRoots[location.rootId] || root !== o.plan.roots[location.rootId] || item.root !== root ||
      item.target !== target || !within(root, target) || target === root) throw new Error("Unsafe undo mutation boundary");
    const key = fold(target);
    if (seen.has(key)) throw new Error("Duplicate undo mutation");
    seen.add(key); retained.add(resource.id);
    if (item.state && (total += item.state.size) > ARCHIVE_LIMITS.total) throw new Error("Undo byte limit exceeded");
    const data = await rawBefore(item, o.signal);
    const locationOnly = { rootId: location.rootId, relativePath: location.relativePath };
    if (data === null) {
      checkpoint.absent.push(locationOnly);
      for (const directory of await missingParents(target, root, o.signal)) {
        const directoryKey = fold(directory);
        if (directoryTargets.has(directoryKey)) continue;
        directoryTargets.add(directoryKey);
        if (directoryTargets.size > ARCHIVE_LIMITS.entries) throw new Error("Undo directory limit exceeded");
        (checkpoint.directories ??= []).push({ rootId: location.rootId, relativePath: path.relative(root, directory).split(path.sep).join("/") });
      }
    } else {
      const entry: BackupEntry = { ...locationOnly, path: `${location.rootId}/${location.relativePath}`, resourceId: resource.id,
        size: data.length, sha256: digest(data), kind: resource.kind };
      entries.push({ ...entry, data });
      checkpoint.permissions.push({ ...locationOnly, ...savedPermissions(item.state!) });
    }
    report(n + 1);
  }
  const supportedDirectoryParents = new Set<string>();
  for (const item of [...checkpoint.absent, ...removed.map(r => r.location)]) {
    const parts = item.relativePath.split("/");
    for (let n = 1; n < parts.length; n++) supportedDirectoryParents.add(`${item.rootId}/${parts.slice(0, n).join("/")}`);
  }
  for (const [n, { target, location, root }] of restored.entries()) {
    abort(o.signal);
    if (seen.has(fold(target))) throw new Error("Conflicting undo directory");
    if (!await directoryState(target)) {
      for (const directory of await missingParents(target, root, o.signal, true)) {
        const key = fold(directory);
        if (directoryTargets.has(key)) continue;
        if (seen.has(key) || removedTargets.has(key)) throw new Error("Conflicting undo directory");
        const relativePath = path.relative(root, directory).split(path.sep).join("/");
        const descriptor = directoryRoots.find(r => r.id === location.rootId)!;
        if (["home", "project"].includes(descriptor.kind) && [".pi", ".agents"].includes(relativePath) &&
          !supportedDirectoryParents.has(`${location.rootId}/${relativePath}`)) continue;
        directoryTargets.add(key);
        if (directoryTargets.size + removed.length > ARCHIVE_LIMITS.entries) throw new Error("Undo directory limit exceeded");
        directoryRootIds.add(location.rootId);
        (checkpoint.directories ??= []).push({ rootId: location.rootId, relativePath });
      }
    }
    report(mutations.length + n + 1);
  }
  for (const [n, { item, location }] of removed.entries()) {
    abort(o.signal);
    if (directoryTargets.has(fold(item.path)) || seen.has(fold(item.path))) throw new Error("Conflicting undo directory");
    if (directoryTargets.size + removed.length > ARCHIVE_LIMITS.entries) throw new Error("Undo directory limit exceeded");
    const parents = await checkParents(item.path), stat = await fs.lstat(item.path);
    if (!stat.isDirectory() || stat.isSymbolicLink() || !sameIdentity(stat, item.identity)) throw changed();
    const perms = await permissions(item.path), after = await fs.lstat(item.path);
    if (!after.isDirectory() || after.isSymbolicLink() || !sameIdentity(after, stat) || after.ctimeMs !== stat.ctimeMs ||
      perms.mode !== (after.mode & 0o777) || perms.uid !== after.uid || perms.gid !== after.gid) throw changed();
    await verifyParents(parents);
    (checkpoint.removedDirectories ??= []).push({ ...location, ...savedPermissions(perms) });
    report(mutations.length + restored.length + n + 1);
  }
  const resources = o.manifest.resources.filter(r => retained.has(r.id)).map(r => {
    const { stableId: _stableId, ...resource } = r;
    return { ...resource, availability: "offlineReady" as const };
  });
  const retainedRoots = new Set([...resources.flatMap(r => [r.rootId, ...(r.requiredRootIds ?? [])]), ...directoryRootIds]);
  const manifest: BackupManifest = {
    formatVersion: 2, archiveId: randomUUID(), appVersion: o.manifest.appVersion, sdkVersion: o.manifest.sdkVersion,
    createdAt: new Date().toISOString(), roots: [...o.manifest.roots, ...directoryRoots.filter(r => !o.manifest.roots.some(old => old.id === r.id))]
      .filter(r => retainedRoots.has(r.id)).map(r => ({ ...r })), resources,
    entries: entries.map(({ data: _data, ...entry }) => entry), warnings: [], checkpoint,
    ...(o.uiState !== undefined ? { uiState: { ...validateBackupUiState(o.uiState) } } : {}),
  };
  const manifestBytes = Buffer.byteLength(JSON.stringify(manifest));
  if (manifestBytes > CHECKPOINT_MANIFEST_LIMIT) throw new Error("Undo checkpoint manifest exceeds capacity (CHECKPOINT_MANIFEST_LIMIT)");
  try { validateManifest(manifest); }
  catch { throw new Error("Undo checkpoint manifest validation failed (CHECKPOINT_MANIFEST_INVALID)"); }
  const kinds: Record<string, number> = Object.create(null);
  for (const resource of resources) kinds[resource.kind] = (kinds[resource.kind] ?? 0) + 1;
  return { manifest, entries, preview: { entries: entries.length, bytes: total, kinds, warnings: [], blockers: [],
    roots: manifest.roots, resources, fingerprint: digest(JSON.stringify(manifest)) } };
}
/** Call only for authenticated internal checkpoints. Never interpret external archives' absent records as deletion consent. */
export async function materializeUndo(o: { agentDir: string; homeDir?: string; manifest: BackupManifest; signal?: AbortSignal }): Promise<{
  manifest: BackupManifest; deletions: DeleteEntry[]; roots: Record<string, string>; pruneDirs: { path: string; identity: Identity }[];
  restoreDirectories: RemovedDirectory[];
}> {
  abort(o.signal); validateManifest(o.manifest);
  if (!o.manifest.checkpoint) throw new Error("Internal undo checkpoint required");
  const roots = automaticRoots(o.manifest, o.agentDir, o.homeDir), deletions: DeleteEntry[] = [];
  for (const location of o.manifest.checkpoint.absent) {
    abort(o.signal);
    const root = roots[location.rootId], target = path.resolve(root, location.relativePath);
    if (!within(root, target) || target === root) throw new Error("Unsafe undo absent boundary");
    const { state, parents } = await readFileState(target, o.signal);
    if (state) deletions.push({ ...location, index: o.manifest.entries.length + deletions.length, root, target, state, parents });
  }
  const pruneDirs: { path: string; identity: Identity }[] = [];
  for (const location of o.manifest.checkpoint.directories ?? []) {
    abort(o.signal);
    const root = roots[location.rootId], target = path.resolve(root, location.relativePath);
    if (!within(root, target) || target === root) throw new Error("Unsafe undo directory boundary");
    const stat = await directoryState(target);
    if (!stat) continue;
    pruneDirs.push({ path: target, identity: { dev: stat.dev, ino: stat.ino } });
  }
  pruneDirs.sort((a, b) => b.path.split(path.sep).length - a.path.split(path.sep).length || a.path.localeCompare(b.path));
  const restoreDirectories: RemovedDirectory[] = [];
  for (const location of o.manifest.checkpoint.removedDirectories ?? []) {
    abort(o.signal);
    const root = roots[location.rootId], target = path.resolve(root, location.relativePath);
    if (!within(root, target) || target === root) throw new Error("Unsafe undo directory boundary");
    await directoryState(target);
    restoreDirectories.push({ rootId: location.rootId, relativePath: location.relativePath, ...savedPermissions(location) });
  }
  abort(o.signal);
  return { manifest: o.manifest, deletions, roots, pruneDirs, restoreDirectories };
}
/** Absolute target keys for the final transaction's permission restoration option. */
export function undoPermissions(manifest: BackupManifest, roots: Record<string, string>): Record<string, Permissions> {
  validateManifest(manifest);
  if (!manifest.checkpoint) throw new Error("Internal undo checkpoint required");
  const result: Record<string, Permissions> = Object.create(null);
  for (const item of manifest.checkpoint.permissions) {
    const root = roots[item.rootId];
    if (!root || !path.isAbsolute(root)) throw new Error("Missing undo permission root");
    const target = path.resolve(root, item.relativePath);
    if (!within(root, target) || target === root) throw new Error("Unsafe undo permission boundary");
    result[target] = savedPermissions(item);
  }
  return result;
}
