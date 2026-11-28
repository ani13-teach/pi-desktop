import { constants, type Dirent, type Stats } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { createHash, randomUUID } from "node:crypto";
import type { BackupProgress } from "../../shared/backup.ts";
import type { BackupEntry, BackupManifest, BackupResource, BackupRoot, Collection, SourceEntry } from "./types.ts";
import { digest, maybeStat, relativePath, within } from "./platform.ts";
import { generatedRedirectOutput } from "./generated-output.ts";
import { readIdentityCatalog, resourceIdentity, type IdentityCatalog } from "./identities.ts";
import { indexConfigEntities } from "./entities.ts";
import { executableConfig, requiresExecutable, securityConfig } from "./resource-safety.ts";
import { BACKUP_SDK_VERSION } from "./runtime.ts";
import { BACKUP_UI_RESOURCE_ID, portableBackupUiState } from "../../shared/backup-preferences.ts";
import { IDENTITY_FILE, MANAGED_DIR, SNAPSHOT_CATEGORIES, SNAPSHOT_DIRS, SNAPSHOT_FILES, UNAVAILABLE_DIR, snapshotExcluded } from "./snapshot-rules.ts";

type RestoreStateOptions = {
  agentDir: string; homeDir?: string; mode: "full" | "merge"; manifest: BackupManifest;
  roots: Record<string, string>; uiState?: Record<string, string>; signal?: AbortSignal;
  operationId?: string; progress?: (p: BackupProgress) => void; indexOnly?: boolean; protectedExtensions?: string[];
};
export type RestoreStateFile = {
  path: string; rootId: string; resourceId: string; relativePath: string; kind: string; source: string;
  size: number; dev: number; ino: number; mtimeMs: number; ctimeMs: number; preserveOnly?: boolean;
};
const fileSnapshots = new WeakMap<Collection, RestoreStateFile[]>();
const sourceParents = new WeakMap<Collection, Witness[]>();
type DirectoryMembers = { path: string; runtime: boolean; modules: boolean; names: Dirent[] };
const memberSnapshots = new WeakMap<Collection, DirectoryMembers[]>();
const memberNames = (names: Dirent[], runtime: boolean, modules: boolean) => names
  .filter(item => !item.isSymbolicLink() && (runtime ? !/^\.git$/i.test(item.name) : /^node_modules$/i.test(item.name) ? modules : !snapshotExcluded(item.name)))
  .map(item => item.name + (item.isDirectory() ? "/" : item.isFile() ? "" : "?")).sort();
type Witness = { path: string; state: Stats | null; empty?: boolean };
const witnesses = new WeakMap<Collection, Witness[]>();
type DirectorySnapshot = { path: string; identity: { dev: number; ino: number } };
const directorySnapshots = new WeakMap<Collection, DirectorySnapshot[]>();
type PreservedOutput = { path: string; relative: string; state: Stats; parents: Witness[] };
const preservedOutputs = new WeakMap<Collection, PreservedOutput[]>();
const protectedBoundaries = new WeakMap<Collection, string[]>();
const MAX_FILE = 8 * 1024 ** 3, MAX_TOTAL = 16 * 1024 ** 3, MAX_ENTRIES = 100000, MAX_JSON = 16 * 1024 ** 2;
const fold = (value: string) => value.normalize("NFC").toLowerCase();
const identity = (a: Stats, b: Stats) => a.dev === b.dev && a.ino === b.ino && a.isFile() === b.isFile() && a.isDirectory() === b.isDirectory() && a.isSymbolicLink() === b.isSymbolicLink();
const unchanged = (a: Stats, b: Stats) => identity(a, b) && a.size === b.size && a.mtimeMs === b.mtimeMs && a.ctimeMs === b.ctimeMs;
const kindFor = (relative: string) => {
  const name = path.posix.basename(relative);
  if (/^(?:auth|mcp-auth|provider-credentials|web-push)\.json$/.test(name)) return "auth";
  if (name === "models.json") return "models";
  if (/^(?:settings|subagents|skills-lock|mcp|keybindings|automode(?:\.(?:local|settings))?)\.json$/.test(name) || name === ".skill-lock.json") return "settings";
  for (const kind of ["skills", "extensions", "prompts", "themes", "agents", "workflows"]) if (relative.split("/").includes(kind)) return kind;
  if (relative.split("/").includes("desktop-agents")) return "agents";
  return "instructions";
};

/** Walk only the named ancestors, refusing links before any descendant operation. */
async function inspect(file: string, signal?: AbortSignal): Promise<{ state: Stats | null; parents: Witness[]; linked: boolean }> {
  signal?.throwIfAborted();
  const absolute = path.resolve(file), parsed = path.parse(absolute), parts = absolute.slice(parsed.root.length).split(path.sep).filter(Boolean);
  let current = parsed.root;
  const parents: Witness[] = [];
  for (let i = 0; i <= parts.length; i++) {
    if (i) current = path.join(current, parts[i - 1]);
    signal?.throwIfAborted();
    const state = await maybeStat(current);
    if (!state) return { state: null, parents, linked: false };
    if (i === parts.length) return { state, parents, linked: state.isSymbolicLink() };
    if (state.isSymbolicLink()) return { state: null, parents, linked: true };
    if (!state.isDirectory()) throw new Error("Non-directory restore state parent");
    parents.push({ path: current, state });
  }
  throw new Error("Invalid restore state path");
}
async function verifyParents(parents: Witness[], signal?: AbortSignal) {
  for (const parent of parents) {
    signal?.throwIfAborted();
    const named = await maybeStat(parent.path);
    if (!named || named.isSymbolicLink() || !identity(parent.state!, named)) throw new Error("Restore state parent changed");
  }
}
async function readSource(file: string, signal?: AbortSignal, capture = false) {
  const named = await inspect(file, signal), original = named.state;
  if (named.linked || !original?.isFile() || original.size > MAX_FILE) throw new Error("Unsafe restore state source");
  const handle = await fs.open(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  try {
    const before = await handle.stat();
    if (!unchanged(original, before)) throw new Error("Restore state source changed before read");
    const hash = createHash("sha256"), chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of handle.createReadStream({ autoClose: false, signal })) {
      signal?.throwIfAborted(); hash.update(chunk); size += chunk.length;
      if (size > MAX_FILE) throw new Error("Restore state source limit exceeded");
      if (capture && before.size <= MAX_JSON) chunks.push(chunk);
    }
    const after = await handle.stat(), final = await maybeStat(file);
    if (!final || !unchanged(before, after) || !unchanged(after, final) || final.isSymbolicLink() || size !== before.size) throw new Error("Restore state source changed during read");
    await verifyParents(named.parents, signal);
    return { state: before, size, sha256: hash.digest("hex"), data: capture && before.size <= MAX_JSON ? Buffer.concat(chunks) : undefined, parents: named.parents };
  } finally { await handle.close(); }
}

/** Current checkpoint state, limited to fixed managed boundaries or incoming merge targets. */
export async function collectRestoreState(o: RestoreStateOptions): Promise<Collection> {
  o.signal?.throwIfAborted();
  if (o.mode !== "full" && o.mode !== "merge") throw new Error("Invalid restore state mode");
  const agent = path.resolve(o.agentDir), home = path.resolve(o.homeDir ?? os.homedir()), managed = path.join(agent, MANAGED_DIR);
  const agentState = await inspect(agent, o.signal);
  if (agentState.linked || !agentState.state?.isDirectory()) throw new Error("Invalid restore state agent directory");
  const roots: BackupRoot[] = [
    { id: "restore-agent", kind: "agent", label: "Application environment", originalPath: agent },
    { id: "restore-home", kind: "home", label: "Shared user tools", originalPath: home },
  ];
  const [agentRoot, homeRoot] = roots;
  const resources: BackupResource[] = [], entries: SourceEntry[] = [], observed: Witness[] = [], used = new Set<string>(), seen = new Set<string>();
  const warnings: string[] = [], blockers: string[] = [];
  const files: RestoreStateFile[] = [], parents = new Map<string, Witness>(), members: DirectoryMembers[] = [], preserved: PreservedOutput[] = [];
  const rememberParents = (items: Witness[]) => {
    for (const item of items) {
      const old = parents.get(item.path);
      if (old && !identity(old.state!, item.state!)) throw new Error("Restore state parent changed");
      parents.set(item.path, item);
    }
  };
  const readDirectory = async (file: string, runtime = false) => {
    o.signal?.throwIfAborted();
    const names = await fs.readdir(file, { withFileTypes: true });
    if (new Set(names.map(item => fold(item.name))).size !== names.length) throw new Error("Restore state case collision");
    members.push({ path: file, runtime, modules: runtime, names });
    return names.map(item => item.name).sort();
  };
  const directories = new Map<string, DirectorySnapshot>(), walkedResources = new Set<string>();
  const rememberDirectory = (file: string, state: Stats) => {
    const old = directories.get(file);
    if (old && (old.identity.dev !== state.dev || old.identity.ino !== state.ino)) throw new Error("Restore state directory changed");
    directories.set(file, { path: file, identity: { dev: state.dev, ino: state.ino } });
  };
  let total = 0, indexedBytes = 0, visited = 0, lastReport = 0;
  const report = (resource: string, force = false) => {
    o.signal?.throwIfAborted();
    const now = Date.now();
    if (force || !lastReport || now - lastReport >= 150) {
      lastReport = now;
      o.progress?.({ operationId: o.operationId ?? "", phase: "plan", completed: files.length, checked: files.length, total: 0, resource });
    }
    o.signal?.throwIfAborted();
  };
  const observe = (file: string, state: Stats | null, empty = false) => observed.push({ path: file, state, ...(empty ? { empty: true } : {}) });
  const catalogFile = path.join(agent, IDENTITY_FILE), catalogNamed = await inspect(catalogFile, o.signal);
  if (catalogNamed.linked || catalogNamed.state && !catalogNamed.state.isFile()) throw new Error("Unsafe identity catalog");
  const catalogRaw = catalogNamed.state ? await readSource(catalogFile, o.signal, true) : undefined;
  let catalog: IdentityCatalog, damaged = false;
  try {
    catalog = await readIdentityCatalog(agent);
  } catch (error) {
    if (!catalogRaw || !(error instanceof SyntaxError || /Invalid (?:identity|entity) catalog|Unsafe identity catalog/.test((error as Error).message))) throw error;
    catalog = { version: 1, items: [], entities: [] }; damaged = true;
  }
  // readIdentityCatalog must have parsed exactly the file whose raw fingerprint was captured.
  const catalogAfter = await inspect(catalogFile, o.signal);
  if (catalogAfter.linked || !!catalogRaw !== !!catalogAfter.state || catalogRaw && !unchanged(catalogRaw.state, catalogAfter.state!)) throw new Error("Identity catalog changed during read");
  if (!catalogRaw) observe(catalogFile, null);
  const originalItems = structuredClone(catalog.items);

  // Existing scopes and incoming scopes may share an ID without sharing a location.
  // Keep both physical boundaries; only the local catalog's logical ID is renamed.
  const importedRoots = new Map<string, BackupRoot>(), localRoots = new Map<string, BackupRoot>();
  const managedRoot = (id: string, kind: string, base: string): BackupRoot | undefined => {
    const actual = path.resolve(base);
    if (!["project", "external"].includes(kind) || !within(managed, actual) || actual === managed || !/^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/.test(id)) return;
    return { id, kind: kind as "project" | "external", label: "Imported tools", originalPath: actual };
  };
  const sameRoot = (a: BackupRoot, b: BackupRoot) => a.kind === b.kind && a.originalPath === b.originalPath;
  for (const item of catalog.items) if (item.rootId && item.rootPath) {
    const root = managedRoot(item.rootId, item.rootKind, item.rootPath);
    if (!root) continue;
    const key = fold(root.id), old = localRoots.get(key);
    if (old && (!sameRoot(old, root) || old.id !== root.id)) throw new Error("Conflicting managed restore state root");
    localRoots.set(key, root);
  }
  const incomingRoots = new Map<string, BackupRoot>();
  for (const root of o.manifest.roots) if (o.roots[root.id]) {
    const incoming = managedRoot(root.id, root.kind, o.roots[root.id]);
    if (!incoming || roots.some(fixed => fold(fixed.id) === fold(incoming.id))) continue;
    const key = fold(incoming.id), old = incomingRoots.get(key);
    if (old && (!sameRoot(old, incoming) || old.id !== incoming.id)) throw new Error("Conflicting managed restore state root");
    incomingRoots.set(key, incoming);
  }
  const reserved = new Set([BACKUP_UI_RESOURCE_ID, ...roots.map(r => r.id), ...o.manifest.roots.map(r => r.id), ...catalog.items.flatMap(i => i.rootId ? [i.rootId] : [])].map(fold));
  for (const [key, root] of localRoots) {
    const incoming = o.manifest.roots.find(candidate => fold(candidate.id) === key);
    const conflicts = incoming && (incoming.id !== root.id || incoming.kind !== root.kind || o.roots[incoming.id] && path.resolve(o.roots[incoming.id]) !== root.originalPath);
    if (conflicts || roots.some(fixed => fold(fixed.id) === key) || key === fold(BACKUP_UI_RESOURCE_ID)) {
      const oldId = root.id, base = "restore-local-" + digest(JSON.stringify([oldId, root.kind, root.originalPath])).slice(0, 24);
      let id = base, suffix = 0;
      while (reserved.has(fold(id))) id = base + "-" + ++suffix;
      reserved.add(fold(id)); root.id = id;
      for (const item of catalog.items) if (item.rootId === oldId && item.rootKind === root.kind && item.rootPath && path.resolve(item.rootPath) === root.originalPath) item.rootId = id;
      for (const entity of catalog.entities ?? []) if (entity.scope === oldId) entity.scope = id;
    }
    importedRoots.set(root.id, root);
  }
  for (const root of incomingRoots.values()) if (!importedRoots.has(root.id)) importedRoots.set(root.id, root);
  function permitted(root: BackupRoot, relative: string) {
    relativePath(relative);
    if (o.manifest.snapshot?.categories.includes("memory") && (root.kind === "agent" && relative.startsWith("agent-memory/") || ["home", "project"].includes(root.kind) && relative.startsWith(".pi/agent-memory/"))) return true;
    if (root.kind === "external") return within(managed, root.originalPath);
    if (root.kind === "project") return SNAPSHOT_FILES.some(file => relative === ".pi/" + file) || ["AGENTS.md", "AGENTS.override.md", "CLAUDE.md", "SYSTEM.md", "APPEND_SYSTEM.md", "skills-lock.json"].includes(relative) || [...SNAPSHOT_DIRS.map(kind => ".pi/" + kind), ...["skills", "agents", "workflows"].map(kind => ".agents/" + kind)].some(kind => relative.startsWith(kind + "/"));
    if (root.kind === "home") return ["AGENTS.md", "AGENTS.override.md", "CLAUDE.md", ".agents/.skill-lock.json"].includes(relative) || ["skills", "agents", "workflows"].some(kind => relative.startsWith(".agents/" + kind + "/"));
    return SNAPSHOT_FILES.includes(relative) || [...SNAPSHOT_DIRS, MANAGED_DIR, UNAVAILABLE_DIR].some(kind => relative.startsWith(kind + "/"));
  }
  function destination(file: string): { root: BackupRoot; relative: string } | undefined {
    // Exact catalog ownership wins over a nested incoming scope.
    const item = originalItems.find(item => path.resolve(item.path) === file);
    const owner = item?.rootId ? localRoots.get(fold(item.rootId)) : undefined;
    const candidates = [...importedRoots.values()].sort((a, b) => b.originalPath.length - a.originalPath.length);
    for (const root of [...(owner ? [owner] : []), ...candidates, agentRoot, homeRoot]) if (within(root.originalPath, file) && file !== root.originalPath) {
      const relative = path.relative(root.originalPath, file).split(path.sep).join("/");
      if (permitted(root, relative) && !(root.kind === "external" && resources.some(r => r.rootId === root.id && r.relativePath !== relative && !relative.startsWith(r.relativePath + "/")))) return { root, relative };
    }
  }
  function descriptor(root: BackupRoot, relative: string, file: string, state: Stats, kind = kindFor(relative), identityKind: string = catalog.items.find(item => path.resolve(item.path) === file)?.rootKind ?? root.kind) {
    const existing = resources.find(r => path.resolve(roots.find(root => root.id === r.rootId)!.originalPath, r.relativePath) === file);
    if (existing) return existing;
    const stableId = resourceIdentity(catalog, agent, identityKind, file, state, used);
    if (!roots.some(r => r.id === root.id)) {
      if (roots.length >= MAX_ENTRIES) throw new Error("Restore state root limit exceeded");
      roots.push(root);
    }
    const item = catalog.items.find(i => i.id === stableId)!;
    if (item.rootKind === root.kind) Object.assign(item, { rootId: root.id, rootPath: root.originalPath, relativePath: relative, kind });
    const resource: BackupResource = { id: "resource-" + stableId, stableId, rootId: root.id, relativePath: relative, label: path.posix.basename(relative), kind,
      executable: requiresExecutable(root, relative, kind), sensitive: true, availability: "offlineReady",
      ...(/(?:^|\/)(?:automode(?:\.(?:local|settings))?\.json|trust\.json)$/.test(relative) ? { securityPolicy: true } : {}) };
    resources.push(resource);
    return resource;
  }
  async function addFile(resource: BackupResource, file: string, relative: string, preserveOnly = false) {
    const root = roots.find(r => r.id === resource.rootId)!;
    if (!preserveOnly) relative = path.relative(root.originalPath, file).split(path.sep).join("/");
    if (!(relative === resource.relativePath || relative.startsWith(resource.relativePath + "/"))) throw new Error("Restore state source outside resource boundary");
    relativePath(root.id + "/" + relative);
    const key = fold(root.id + "/" + relative);
    if (seen.has(key)) return;
    if (files.length >= MAX_ENTRIES) throw new Error("Restore state entry limit exceeded");
    const config = relative.endsWith(".json") && ["settings", "models", "auth", "configuration"].includes(resource.kind);
    const named = await inspect(file, o.signal), state = named.state;
    if (named.linked || !state?.isFile() || state.size > MAX_FILE) throw new Error("Unsafe restore state source");
    if ((indexedBytes += state.size) > MAX_TOTAL) throw new Error("Restore state byte limit exceeded");
    rememberParents(named.parents);
    const { dev, ino, mtimeMs, ctimeMs } = state;
    const indexed: RestoreStateFile = { path: root.id + "/" + relative, rootId: root.id, resourceId: resource.id, relativePath: relative, kind: resource.kind,
      source: file, size: state.size, dev, ino, mtimeMs, ctimeMs, ...(preserveOnly ? { preserveOnly: true } : {}) };
    files.push(indexed); seen.add(key);
    const read = !o.indexOnly || config || preserveOnly ? await readSource(file, o.signal, config) : undefined;
    if (read) {
      if (!unchanged(state, read.state)) throw new Error("Restore state source changed during collection");
      total += read.size;
      entries.push({ ...indexed, sha256: read.sha256, ...(o.indexOnly && config && read.data ? { data: read.data } : {}) });
    }
    if (config && read) {
      try {
        if (!read.data) throw new Error("Oversized configuration");
        const value = JSON.parse(read.data.toString("utf8"));
        if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid configuration");
        if (executableConfig(value)) resource.executable = true;
        if (securityConfig(value)) resource.securityPolicy = true;
        indexConfigEntities(catalog, agent, { roots }, resource, value);
      } catch { resource.availability = "unresolved"; resource.executable = true; resource.securityPolicy = true; }
    }
    report(resource.label);
  }
  async function walk(resource: BackupResource, file: string, relative: string, deferred: { file: string; relative: string; depth: number }[], depth = 0, runtime = false): Promise<void> {
    o.signal?.throwIfAborted();
    if (++visited > MAX_ENTRIES || depth > 64) throw new Error("Restore state traversal limit exceeded");
    if (o.protectedExtensions?.some(base => within(base, file))) return;
    const checked = await inspect(file, o.signal), state = checked.state;
    if (checked.linked) return;
    if (!state) { observe(file, null); return; }
    if (state.isFile()) {
      const output = await generatedRedirectOutput(file, relative);
      if (output) {
        if (!unchanged(state, output)) throw new Error("Restore state source changed during collection");
        rememberParents(checked.parents);
        preserved.push({ path: file, relative, state: output, parents: checked.parents });
        warnings.push("Preserved generated command output: " + relative + " (known WHERE diagnostic)");
        return;
      }
      await addFile(resource, file, relative); return;
    }
    if (!state.isDirectory()) throw new Error("Unsupported restore state resource");
    relativePath(relative);
    rememberDirectory(file, state);
    rememberParents(checked.parents);
    const names = await readDirectory(file, runtime);
    if (!names.length) observe(file, state, true);
    for (const name of names) {
      const child = { file: path.join(file, name), relative: relative + "/" + name, depth: depth + 1 };
      if (!runtime && /^node_modules$/i.test(name)) { deferred.push(child); continue; }
      // Installed package names/assets may themselves be called cache, logs or sessions.
      // Preserve the selected runtime tree verbatim except Git metadata; never follow links.
      if (runtime ? /^\.git$/i.test(name) : snapshotExcluded(name)) continue;
      await walk(resource, child.file, child.relative, deferred, child.depth, runtime);
    }
    await verifyParents([...checked.parents, { path: file, state }], o.signal);
  }
  async function walkBoundary(resource: BackupResource, file: string, relative: string) {
    if (walkedResources.has(resource.id)) return;
    walkedResources.add(resource.id);
    const before = files.length, memberStart = members.length, deferred: { file: string; relative: string; depth: number }[] = [];
    await walk(resource, file, relative, deferred);
    if (files.length > before) {
      for (const member of members.slice(memberStart)) member.modules = true;
      for (const child of deferred) await walk(resource, child.file, child.relative, [], child.depth, true);
    }
  }
  async function capture(root: BackupRoot, relative: string, kind?: string, identityKind?: string) {
    if (!permitted(root, relative)) throw new Error("Restore state boundary refused");
    const file = path.join(root.originalPath, relative);
    if (o.protectedExtensions?.some(base => within(base, file))) return;
    const checked = await inspect(file, o.signal);
    if (checked.linked) return;
    if (!checked.state) { observe(file, null); return; }
    const singleton = root.kind === "agent" ? SNAPSHOT_FILES.includes(relative) : root.kind === "home" ? ["AGENTS.md", "AGENTS.override.md", "CLAUDE.md", ".agents/.skill-lock.json"].includes(relative) : root.kind === "project" && (relative.startsWith(".pi/") && SNAPSHOT_FILES.includes(relative.slice(4)) || !relative.includes("/"));
    if (singleton && !checked.state.isFile()) throw new Error("Restore state singleton is not a regular file");
    const resource = descriptor(root, relative, file, checked.state, kind, identityKind);
    await walkBoundary(resource, file, relative);
  }
  async function units(root: BackupRoot, relative: string, kind?: string) {
    if (kind === "extensions" && o.protectedExtensions) return;
    const file = path.join(root.originalPath, relative), checked = await inspect(file, o.signal);
    if (checked.linked) return;
    if (!checked.state) { observe(file, null); return; }
    if (!checked.state.isDirectory()) throw new Error("Invalid restore state tool directory");
    rememberDirectory(file, checked.state);
    rememberParents(checked.parents);
    const names = await readDirectory(file);
    if (!names.length) observe(file, checked.state, true);
    for (const name of names) if (!snapshotExcluded(name)) await capture(root, relative + "/" + name, kind);
  }

  if (damaged) {
    const id = randomUUID(), relative = UNAVAILABLE_DIR + "/" + id + "/identity-catalog.raw";
    const resource = descriptor(agentRoot, relative, catalogFile, catalogRaw!.state, "configuration");
    resource.availability = "unresolved";
    catalog.items.find(item => item.id === resource.stableId)!.unavailable = { reason: "Malformed identity catalog retained as raw bytes", originalTarget: catalogFile, originalRelativePath: IDENTITY_FILE, originalRootKind: "agent", originalKind: "configuration" };
    await addFile(resource, catalogFile, relative, true);
  }
  if (o.mode === "full") {
    for (const relative of SNAPSHOT_FILES) await capture(agentRoot, relative);
    for (const kind of SNAPSHOT_DIRS) await units(agentRoot, kind, kind === "desktop-agents" ? "agents" : kind);
    if (o.manifest.snapshot?.categories.includes("memory")) {
      await units(agentRoot, "agent-memory", "memory");
      await units(homeRoot, ".pi/agent-memory", "memory");
    }
    for (const relative of ["AGENTS.md", "AGENTS.override.md", "CLAUDE.md", ".agents/.skill-lock.json"]) await capture(homeRoot, relative);
    for (const kind of ["skills", "agents", "workflows"]) await units(homeRoot, ".agents/" + kind, kind);
    // Catalog paths are data, not authorization. Only items physically inside these fixed boundaries qualify.
    const localItems = originalItems.filter(item => [managed, path.join(agent, UNAVAILABLE_DIR)].some(base => within(base, item.path) && item.path !== base));
    const captureManaged = async (relative: string, depth = 0): Promise<void> => {
      if (depth > 64 || ++visited > MAX_ENTRIES) throw new Error("Managed restore state traversal limit exceeded");
      const file = path.join(agent, relative), exact = localItems.find(item => path.resolve(item.path) === file);
      if (exact) { const local = destination(file)!; await capture(local.root, local.relative, exact.kind ?? (relative.startsWith(UNAVAILABLE_DIR + "/") ? "configuration" : kindFor(relative)), exact.rootKind); return; }
      const nested = localItems.some(item => within(file, item.path)), parts = relative.split("/");
      const container = parts[0] === MANAGED_DIR && ["external", "project"].includes(parts[1]) && (parts.length <= 3 || parts[1] === "project" && [".pi", ".agents"].includes(parts[3]) && (parts.length === 4 || parts.length === 5 && SNAPSHOT_DIRS.includes(parts[4])));
      if (!nested && !container) { await capture(agentRoot, relative, relative.startsWith(UNAVAILABLE_DIR + "/") ? "configuration" : kindFor(relative)); return; }
      const checked = await inspect(file, o.signal);
      if (checked.linked || !checked.state) return;
      if (!checked.state.isDirectory()) {
        if (!nested) { await capture(agentRoot, relative); return; }
        throw new Error("Invalid managed restore state boundary");
      }
      rememberDirectory(file, checked.state);
      rememberParents(checked.parents);
      const names = await readDirectory(file);
      if (!names.length) observe(file, checked.state, true);
      for (const name of names) if (!snapshotExcluded(name)) await captureManaged(relative + "/" + name, depth + 1);
    };
    for (const relative of [MANAGED_DIR, UNAVAILABLE_DIR]) {
      const file = path.join(agent, relative), checked = await inspect(file, o.signal);
      if (checked.linked) continue;
      if (!checked.state) { observe(file, null); continue; }
      if (!checked.state.isDirectory()) throw new Error("Invalid managed restore state directory");
      rememberDirectory(file, checked.state);
      rememberParents(checked.parents);
      const names = await readDirectory(file);
      if (!names.length) observe(file, checked.state, true);
      for (const name of names) if (!snapshotExcluded(name)) await captureManaged(relative + "/" + name);
    }
  } else {
    for (const incoming of o.manifest.resources) {
      o.signal?.throwIfAborted();
      if (incoming.kind === "package" || incoming.relativePath === IDENTITY_FILE && o.manifest.roots.find(root => root.id === incoming.rootId)?.kind === "agent") continue;
      const mapped = o.roots[incoming.rootId];
      if (!mapped) continue;
      relativePath(incoming.relativePath);
      const proposed = path.resolve(mapped, incoming.relativePath), location = destination(proposed);
      if (!location) throw new Error("Merge restore state target outside managed boundaries");
      const checked = await inspect(proposed, o.signal);
      const config = ["settings", "models", "auth", "configuration"].includes(incoming.kind);
      if (config) { await capture(location.root, location.relative, incoming.kind); continue; }
      let same = incoming.stableId ? originalItems.find(item => item.id === incoming.stableId && within(path.resolve(mapped), item.path)) : undefined;
      const sameState = same ? await inspect(path.resolve(same.path), o.signal) : undefined;
      if (sameState?.linked) throw new Error("Linked same-identity restore state target refused");
      if (same && (!sameState?.state || sameState.state.isDirectory() && (same.dev !== sameState.state.dev || same.ino !== sameState.state.ino || same.birthtimeMs === undefined || same.birthtimeMs !== sameState.state.birthtimeMs))) same = undefined;
      // Same-name collisions need a descriptor only; never enumerate their original tree.
      if (checked.state) {
        const collision = descriptor(location.root, location.relative, proposed, checked.state, incoming.kind);
        // A process-local proposal is not proof of an identity recorded on disk.
        if (!same && collision.stableId === incoming.stableId) {
          const old = collision.stableId!, id = randomUUID();
          catalog.items.find(item => item.id === old)!.id = id;
          used.delete(old); used.add(id); collision.stableId = id; collision.id = "resource-" + id;
        }
        observe(proposed, checked.state);
      } else if (!checked.linked) observe(proposed, null);
      if (!same) continue;
      const actual = path.resolve(same.path), local = destination(actual);
      if (!local) throw new Error("Catalog restore state target outside managed boundaries");
      const actualState = await inspect(actual, o.signal);
      if (actualState.linked) throw new Error("Linked same-identity restore state target refused");
      if (!actualState.state) { observe(actual, null); continue; }
      const resource = descriptor(local.root, local.relative, actual, actualState.state, incoming.kind, same.rootKind);
      if (resource.stableId !== incoming.stableId) continue;
      await walkBoundary(resource, actual, local.relative);
    }
  }

  // A cache-only boundary may still have an explicitly overwritten dependency file.
  // Protect that named file without selecting the rest of its unvisited module tree.
  for (const incoming of o.manifest.entries) {
    if (!incoming.relativePath.split("/").some(part => part.toLowerCase() === "node_modules")) continue;
    const boundary = o.manifest.resources.find(r => r.id === incoming.resourceId), mapped = o.roots[incoming.rootId];
    if (!boundary || !mapped) continue;
    relativePath(incoming.relativePath); relativePath(boundary.relativePath);
    if (!incoming.relativePath.startsWith(boundary.relativePath + "/")) throw new Error("Invalid runtime restore state boundary");
    const same = o.mode === "merge" && boundary.stableId && resources.find(resource => resource.stableId === boundary.stableId && roots.some(root => root.id === resource.rootId && within(path.resolve(mapped), path.resolve(root.originalPath, resource.relativePath))));
    if (o.mode === "merge" && !same) continue;
    const base = same ? path.resolve(roots.find(root => root.id === same.rootId)!.originalPath, same.relativePath) : path.resolve(mapped, boundary.relativePath), suffix = incoming.relativePath.slice(boundary.relativePath.length + 1);
    const file = path.resolve(base, suffix), local = destination(file);
    if (!local || !within(path.resolve(base), file)) throw new Error("Runtime restore state target outside managed boundaries");
    const resource = resources.find(r => within(path.resolve(roots.find(root => root.id === r.rootId)!.originalPath, r.relativePath), file));
    if (!resource) continue;
    const state = await inspect(file, o.signal);
    if (state.linked) throw new Error("Linked runtime restore state target refused");
    if (!state.state) { observe(file, null); continue; }
    if (!state.state.isFile()) throw new Error("Invalid runtime restore state source");
    const resourceBase = path.resolve(roots.find(root => root.id === resource.rootId)!.originalPath, resource.relativePath);
    for (const parent of state.parents) if (within(resourceBase, parent.path)) rememberDirectory(parent.path, parent.state!);
    await addFile(resource, file, local.relative);
  }

  const data = Buffer.from(JSON.stringify(catalog));
  const identityResource: BackupResource = { id: "identity-catalog", rootId: agentRoot.id, relativePath: IDENTITY_FILE, label: "Resource identities", kind: "configuration", executable: false, sensitive: true, availability: "offlineReady" };
  const identityEntry: SourceEntry = { path: agentRoot.id + "/" + IDENTITY_FILE, rootId: agentRoot.id, resourceId: identityResource.id, relativePath: IDENTITY_FILE, kind: "configuration", size: data.length, sha256: digest(data), data,
    ...(catalogRaw ? { source: catalogFile, sourceFingerprint: { size: catalogRaw.size, sha256: catalogRaw.sha256 }, dev: catalogRaw.state.dev, ino: catalogRaw.state.ino, mtimeMs: catalogRaw.state.mtimeMs, ctimeMs: catalogRaw.state.ctimeMs } : {}) };
  resources.push(identityResource); entries.push(identityEntry); total += data.length;
  if (catalogRaw) {
    rememberParents(catalogRaw.parents);
    if (!files.some(file => file.source === catalogFile)) {
      const { dev, ino, mtimeMs, ctimeMs } = catalogRaw.state;
      files.push({ path: identityEntry.path, rootId: agentRoot.id, resourceId: identityResource.id, relativePath: IDENTITY_FILE, kind: "configuration", source: catalogFile,
        size: catalogRaw.size, dev, ino, mtimeMs, ctimeMs });
      indexedBytes += catalogRaw.size;
      report(identityResource.label);
    }
  }
  if (files.length + (!catalogRaw || damaged ? 1 : 0) > MAX_ENTRIES || entries.length > MAX_ENTRIES || Math.max(total, indexedBytes + data.length) > MAX_TOTAL) throw new Error("Restore state collection limit exceeded");
  const plain = entries.map((e): BackupEntry => ({ path: e.path, rootId: e.rootId, resourceId: e.resourceId, relativePath: e.relativePath, kind: e.kind, size: e.size, sha256: e.sha256 }));
  const uiState = portableBackupUiState(o.uiState ?? {});
  const manifest: BackupManifest = { formatVersion: o.indexOnly ? 2 : 3, archiveId: randomUUID(), appVersion: "unknown", sdkVersion: BACKUP_SDK_VERSION, createdAt: new Date().toISOString(),
    ...(!o.indexOnly ? { snapshot: { ruleVersion: 1 as const, complete: true as const, categories: o.mode === "full" ? [...SNAPSHOT_CATEGORIES] : [], platform: { os: process.platform, arch: process.arch } } } : {}),
    roots, resources, entries: plain, warnings, uiState };
  const kinds: Record<string, number> = {};
  for (const entry of entries) kinds[entry.kind] = (kinds[entry.kind] ?? 0) + 1;
  const collection: Collection = { manifest, entries, preview: { entries: entries.length, bytes: total, kinds, roots, resources, warnings, blockers, fingerprint: digest(JSON.stringify({ roots, resources, entries: plain, uiState })) } };
  protectedBoundaries.set(collection, o.protectedExtensions ?? []);
  witnesses.set(collection, observed);
  directorySnapshots.set(collection, [...directories.values()]);
  fileSnapshots.set(collection, files);
  sourceParents.set(collection, [...parents.values()]);
  memberSnapshots.set(collection, members);
  preservedOutputs.set(collection, preserved);
  const lastFile = files.at(-1);
  if (lastFile) report(resources.find(resource => resource.id === lastFile.resourceId)!.label, true);
  return collection;
}

/** Physical files selected during collection; metadata is never a content fingerprint. */
export function restoreStateFiles(collection: Collection): RestoreStateFile[] {
  return (fileSnapshots.get(collection) ?? []).map(item => ({ ...item }));
}

/** Named directory identities already visited during collection, without rediscovery. */
export function restoreStateDirectories(collection: Collection): DirectorySnapshot[] {
  return (directorySnapshots.get(collection) ?? []).map(item => ({ path: item.path, identity: { ...item.identity } }));
}

/** Ancestors of excluded diagnostics must never enter directory pruning or undo capture. */
export function restoreStatePreservedPaths(collection: Collection): string[] {
  return [...new Set([...(preservedOutputs.get(collection) ?? []).flatMap(item => item.parents.map(parent => parent.path)), ...(protectedBoundaries.get(collection) ?? []).flatMap(base => {const paths: string[] = []; for (let p=base;p!==path.dirname(p);p=path.dirname(p)) paths.push(p); return paths;})])];
}

/** Hash captured contents, check indexed metadata and recheck only previously visited directories. */
export async function verifyRestoreState(collection: Collection, signal?: AbortSignal): Promise<void> {
  signal?.throwIfAborted();
  await verifyParents(sourceParents.get(collection) ?? [], signal);
  for (const output of preservedOutputs.get(collection) ?? []) {
    const actual = await inspect(output.path, signal);
    if (actual.linked || !actual.state || !unchanged(output.state, actual.state)) throw new Error("Preserved command output changed");
    const fresh = await generatedRedirectOutput(output.path, output.relative);
    if (!fresh || !unchanged(output.state, fresh)) throw new Error("Preserved command output changed");
    await verifyParents(output.parents, signal);
  }
  for (const file of fileSnapshots.get(collection) ?? []) {
    const actual = await inspect(file.source, signal), state = actual.state;
    if (actual.linked || !state?.isFile() || state.dev !== file.dev || state.ino !== file.ino || state.size !== file.size || state.mtimeMs !== file.mtimeMs || state.ctimeMs !== file.ctimeMs) throw new Error("Restore state source changed");
  }
  for (const entry of collection.entries) {
    signal?.throwIfAborted();
    if (!entry.source) continue;
    const fresh = await readSource(entry.source, signal), expected = entry.sourceFingerprint ?? entry;
    if (fresh.size !== expected.size || fresh.sha256 !== expected.sha256 || fresh.state.dev !== entry.dev || fresh.state.ino !== entry.ino || fresh.state.mtimeMs !== entry.mtimeMs || fresh.state.ctimeMs !== entry.ctimeMs) throw new Error("Restore state source changed");
  }
  for (const directory of directorySnapshots.get(collection) ?? []) {
    signal?.throwIfAborted();
    const actual = await inspect(directory.path, signal);
    if (actual.linked || !actual.state?.isDirectory() || actual.state.dev !== directory.identity.dev || actual.state.ino !== directory.identity.ino) throw new Error("Restore state directory changed");
  }
  for (const member of memberSnapshots.get(collection) ?? []) {
    signal?.throwIfAborted();
    const named = await inspect(member.path, signal);
    if (named.linked || !named.state?.isDirectory()) throw new Error("Restore state directory changed");
    const names = await fs.readdir(member.path, { withFileTypes: true });
    if (JSON.stringify(memberNames(names, member.runtime, member.modules)) !== JSON.stringify(memberNames(member.names, member.runtime, member.modules))) throw new Error("Restore state directory members changed");
    await verifyParents([...named.parents, { path: member.path, state: named.state }], signal);
  }
  for (const witness of witnesses.get(collection) ?? []) {
    signal?.throwIfAborted();
    const actual = await inspect(witness.path, signal);
    if (actual.linked && !witness.state?.isSymbolicLink() || !!actual.state !== !!witness.state || actual.state && witness.state && !identity(actual.state, witness.state)) throw new Error("Restore state target changed");
    if (witness.empty && (await fs.readdir(witness.path)).length) throw new Error("Restore state empty directory changed");
  }
}
