import { extensionNodeModules, installableExtension, remoteExtension, extensionDeclaration, replaceExtensionSource, type BackupExtension } from "../../shared/backup-extension-rules.ts";
import { installedExtensions, localExtensionNeedsReinstall } from "./extensions.ts";
import { createHash, randomUUID } from "node:crypto";
import { constants, promises as fs } from "node:fs";
import path from "node:path";
import os from "node:os";
import type { BackupResource, BackupRoot, Collection, ScanOptions, SourceEntry } from "./types.ts";
import { BACKUP_SDK_VERSION } from "./runtime.ts";
import { portableBackupUiState } from "../../shared/backup-preferences.ts";
import { relativePath, within } from "./platform.ts";
import { executableConfig, securityConfig, requiresExecutable } from "./resource-safety.ts";
import { normalizeSourcePath } from "./paths.ts";
import { generatedRedirectOutput } from "./generated-output.ts";
import { IDENTITY_FILE, MANAGED_DIR, SNAPSHOT_CATEGORIES, SNAPSHOT_FILES, UNAVAILABLE_DIR, isMixedConfig, portableConfig } from "./snapshot-rules.ts";
import {commandAvailable, invalidMcpServer, invalidProvider} from "./config-shapes.ts";
import { indexConfigEntities } from "./entities.ts";
import { readIdentityCatalog, resourceIdentity } from "./identities.ts";
import { RuntimeDependencyIndex, runtimeDependencies, validDependencyName } from "./runtime-dependencies.ts";

const MAX_TOTAL = 16 * 1024 ** 3, MAX_FILE = 8 * 1024 ** 3, MAX_ENTRIES = 100000;
// New exports contain tool dependencies and settings, never conversation history.
const dirs = ["skills", "extensions", "prompts", "themes", "agents", "desktop-agents", "workflows"];
const projectInstructionFiles = new Set(["AGENTS.md", "AGENTS.override.md", "CLAUDE.md", "SYSTEM.md", "APPEND_SYSTEM.md", "agent-tool-description.md"]);
const files = SNAPSHOT_FILES;
const excluded = /^(?:\.git|node_modules|\.cache|__pycache__|\.pytest_cache|\.mypy_cache|\.ruff_cache|\.turbo|coverage|cache|caches|logs?|tmp|temp|backup-imports|\.backup-history|\.backup-transactions|\.backup-restore-.+|\.pi-backup-.+)$/i;
const assetPath = (rel: string) => rel.split("/").some(part=>/^(assets|references|fixtures|examples)$/i.test(part));
const historyDirectory = /^(?:sessions?|session-history|chat-history|agent-memory(?:-local)?)$/i;
const excludeEntry = (name: string, rel: string) => historyDirectory.test(name) || excluded.test(name) && (!assetPath(rel) || /^(?:\.git|node_modules|backup-imports|\.backup-history|\.backup-transactions|\.backup-restore-.+|\.pi-backup-.+)$/i.test(name));
const digest = (s: string) => createHash("sha256").update(s).digest("hex");
const kindFor = (rel: string) => {
  const name = path.posix.basename(rel);
  if (/^(?:auth|mcp-auth|provider-credentials|web-push)\.json$/.test(name)) return "auth";
  if (name === "models.json") return "models";
  if (/^(?:settings|subagents|skills-lock|mcp|keybindings|automode(?:\.(?:local|settings))?)\.json$/.test(name)) return "settings";
  const parts = rel.split("/");
  if (parts.includes("skills")) return "skills";
  if (parts.includes("extensions")) return "extensions";
  if (parts.includes("workflows")) return "workflows";
  if (parts.includes("agents") || parts.includes("desktop-agents")) return "agents";
  if (parts.includes("themes")) return "themes";
  if (parts.includes("prompts")) return "prompts";
  return "instructions";
};
async function config(p: string): Promise<Record<string, unknown>> {
  const s = await fs.lstat(p);
  if (!s.isFile() || s.isSymbolicLink() || s.size > 16 * 1024 ** 2) throw new Error("Unsafe/oversized configuration");
  let value: unknown;
  try { value = JSON.parse(await fs.readFile(p, "utf8")); } catch { throw new Error("Invalid resource configuration JSON"); }
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid configuration");
  return value as Record<string, unknown>;
}
async function exists(p: string) { try { return await fs.lstat(p); } catch (e) { if ((e as NodeJS.ErrnoException).code === "ENOENT") return null; throw e; } }
/** Reads declarations and cached metadata only. Never imports an extension or resolves a package. */
export async function collectBackup(o: ScanOptions): Promise<Collection> {
  const home = path.resolve(o.homeDir ?? os.homedir()), agent = path.resolve(o.agentDir);
  let catalog: Awaited<ReturnType<typeof readIdentityCatalog>>, damagedCatalog=false;
  try { catalog = await readIdentityCatalog(agent); } catch (error) {
    const named = o.captureUnavailable ? await exists(path.join(agent,IDENTITY_FILE)) : null;
    const rawSafe = named?.isFile() && !named.isSymbolicLink() && named.size <= MAX_FILE;
    if (!o.captureUnavailable || !rawSafe || !(error instanceof SyntaxError || /Invalid (?:identity|entity) catalog|Unsafe identity catalog/.test((error as Error).message))) throw error;
    catalog={version:1,items:[],entities:[]}; damagedCatalog=true;
  }
  const assignedIds=new Set<string>();
  const roots: BackupRoot[] = [], resources: BackupResource[] = [], entries: SourceEntry[] = [], warnings: string[] = [], blockers: string[] = [];
  const seen = new Set<string>(), realSeen = new Set<string>(); let total = 0;
  const authorized = [agent, path.join(home, ".agents"), ...(o.projectDirs ?? []).map(p => path.resolve(p)), ...(o.externalRoots ?? []).map(p => path.resolve(p))];
  // Exclude known history roots even when a tool declaration or link points into them.
  const historyRoots = new Set<string>();
  async function excludeHistory(p: string) {
    historyRoots.add(path.resolve(p));
    const real = await fs.realpath(p).catch(() => null);
    if (real) historyRoots.add(real);
  }
  for (const p of [path.join(agent, "sessions"), path.join(agent, "agent-memory"),
    path.join(home, ".pi", "agent-memory"), ...(o.sessionDirs ?? []),
    ...(o.projectDirs ?? []).flatMap(p => ["sessions", "agent-memory", "agent-memory-local"].map(d => path.join(p, ".pi", d)))])
    await excludeHistory(p);
  if (home === path.resolve(os.homedir()) && process.env.PI_CODING_AGENT_SESSION_DIR)
    await excludeHistory(process.env.PI_CODING_AGENT_SESSION_DIR);
  for (const base of [agent, ...(o.projectDirs ?? []).map(p => path.join(p, ".pi"))]) {
    try {
      const c = await config(path.join(base, "settings.json"));
      if (typeof c.sessionDir === "string" && c.sessionDir) {
        const value = c.sessionDir;
        await excludeHistory(value.startsWith("~/") || value.startsWith("~\\") ? path.join(home, value.slice(2)) : path.resolve(base, value));
      }
    } catch { /* Standard configuration inspection reports invalid settings later. */ }
  }
  // Discover agent-specific history roots before traversing any tool tree.
  const inspectedAgents = new Set<string>();
  async function inspectAgentSessions(p: string, base: string, depth = 0): Promise<void> {
    if (depth > 64) return;
    const s = await exists(p); if (!s) return;
    const real = await fs.realpath(p);
    if (inspectedAgents.has(real)) return;
    inspectedAgents.add(real);
    const stat = await fs.stat(real);
    if (stat.isDirectory()) {
      if ([home, agent, ...(o.projectDirs ?? []), ...(o.applicationDir ? [o.applicationDir] : [])].some(root => path.resolve(root) === real) || real === path.parse(real).root) return;
      for (const name of await fs.readdir(real))
        if (!excludeEntry(name, name)) await inspectAgentSessions(path.join(real, name), base, depth + 1);
    } else if (stat.isFile() && real.endsWith(".md") && stat.size < 256 * 1024) {
      const content = await fs.readFile(real, "utf8");
      const frontmatter = /^---\r?\n([\s\S]*?)\r?\n---/.exec(content)?.[1] ?? "";
      const declared = /^session_dir:\s*["']?([^\r\n"']+)["']?\s*$/m.exec(frontmatter)?.[1]?.trim();
      if (declared) await excludeHistory(declared.startsWith("~/") || declared.startsWith("~\\") ?
        path.join(home, declared.slice(2)) : path.resolve(base, declared));
    }
  }
  for (const p of [path.join(agent, "agents"), path.join(agent, "desktop-agents"), path.join(home, ".agents", "agents")])
    await inspectAgentSessions(p, agent);
  for (const p of o.projectDirs ?? [])
    for (const folder of [".pi/agents", ".agents/agents"]) await inspectAgentSessions(path.join(p, folder), p);
  for (const r of o.resourceSnapshot ?? []) if (r.kind === "agents") await inspectAgentSessions(r.path, agent);
  const isHistory = (p: string) => [...historyRoots].some(root => within(root, p));
  const wholeRoots = [home, agent, ...(o.projectDirs ?? []), ...(o.applicationDir ? [o.applicationDir] : [])];
  const canonicalWholeRoots = new Set<string>();
  for (const p of wholeRoots) {
    canonicalWholeRoots.add(path.resolve(p));
    const real = await fs.realpath(p).catch(() => null); if (real) canonicalWholeRoots.add(real);
  }
  const isWholeRoot = (p: string) => canonicalWholeRoots.has(p) || p === path.parse(p).root;
  // Direct declarations/links can target a child of a history folder, not only its root.
  const isHistoryName = (p: string) => p.split(/[\\/]/).some(part => historyDirectory.test(part));
  const rootMap = new Map<string, BackupRoot>(), rootIds = new Map<string, BackupRoot>();
  function addRoot(kind: BackupRoot["kind"], originalPath: string, label: string, existingId?: string, externalRelativePath?: string) {
    // External roots own one tool boundary; display labels are not its identity.
    const identity = kind + ":" + originalPath + (kind === "external" ? ":" + (originalPath ? externalRelativePath : label) : "");
    const old = rootMap.get(identity);
    const id = existingId ?? old?.id ?? kind + "-" + digest(identity).slice(0, 16);
    const sameId = rootIds.get(id.toLowerCase());
    if (sameId && sameId !== old) throw new Error("Conflicting backup root ID: " + id);
    if (old) return old;
    const r: BackupRoot = { id, kind, label, originalPath };
    rootMap.set(identity, r); rootIds.set(id.toLowerCase(), r); roots.push(r); return r;
  }
  const agentRoot = addRoot("agent", agent, "Global Pi environment");
  const homeRoot = addRoot("home", home, "Shared user tools");
  const safeTarget = async (p: string) => {
    const actual = await fs.realpath(p);
    if (isHistory(actual)) return actual;
    if (!authorized.some(r => within(r, actual))) throw new Error("External link target requires explicit authorization: " + p);
    return actual;
  };
  const remoteOwned = (await Promise.all([ {base: agent, scope: "agent"}, ...(o.projectDirs ?? []).map(base => ({base: path.join(base, ".pi"), scope: "project-" + digest("project:" + path.resolve(base)).slice(0,16)})) ].map(async ({base,scope}) => installedExtensions(base,scope)))).flat();
  const remoteTree = (actual: string) => !o.captureUnavailable && remoteOwned.some(item => within(item.path, actual));
  const dependencyIndexes = new Map<string, RuntimeDependencyIndex>();
  const walkedDependencies = new Map<string, Map<string, string>>();
  async function addFile(r: BackupRoot, res: BackupResource, p: string, rel: string) {
    o.signal?.throwIfAborted();
    rel = normalizeSourcePath(rel, process.platform === "win32");
    relativePath(r.id + "/" + rel);
    const key = r.id + "/" + rel.normalize("NFC").toLowerCase();
    if (seen.has(key)) throw new Error("Duplicate/case-colliding resource: " + rel);
    const h = await fs.open(p, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
    try {
      const before = await h.stat(), named = await fs.lstat(p);
      if (!before.isFile() || named.isSymbolicLink() || before.dev !== named.dev || before.ino !== named.ino) throw new Error("Resource changed before scan");
      if (before.size > MAX_FILE || total + before.size > MAX_TOTAL || entries.length >= MAX_ENTRIES) throw new Error("Backup resource limit exceeded");
      const hash = createHash("sha256"); for await (const b of h.createReadStream({ autoClose: false })) { o.signal?.throwIfAborted(); hash.update(b); }
      if (["settings", "models", "auth"].includes(res.kind) && rel.endsWith(".json")) {
        try { const value = await config(p); if (executableConfig(value)) res.executable = true; if (securityConfig(value)) res.securityPolicy = true; }
        catch { if (!o.captureUnavailable && !within(path.join(agent, UNAVAILABLE_DIR), p)) throw new Error("Invalid configuration content"); res.availability = "unresolved"; res.executable = true; res.securityPolicy = true; }
      }
      const after = await h.stat(), finalName = await fs.lstat(p);
      if (before.size !== after.size || before.mtimeMs !== after.mtimeMs || before.ctimeMs !== after.ctimeMs || after.dev !== finalName.dev || after.ino !== finalName.ino) throw new Error("Resource changed during scan");
      const e: SourceEntry = { path: r.id + "/" + rel, rootId: r.id, resourceId: res.id, relativePath: rel, size: before.size, sha256: hash.digest("hex"), kind: res.kind, source: p, dev: before.dev, ino: before.ino, mtimeMs: before.mtimeMs, ctimeMs: before.ctimeMs };
      seen.add(key); entries.push(e); total += before.size;
      dependencyIndexes.get(res.id)?.markFile(rel);
      if (res.kind === "session" && before.size) {
        const prefix = Buffer.alloc(Math.min(before.size,65536)); await h.read(prefix,0,prefix.length,0);
        try { const header = JSON.parse(prefix.toString("utf8").split("\n")[0]); if (header.type === "session" && typeof header.cwd === "string" && path.isAbsolute(header.cwd)) { const root=addRoot("project",path.resolve(header.cwd),"Session workspace (paths only): " + header.cwd); res.requiredRootIds=[...new Set([...(res.requiredRootIds??[]),root.id])]; } else throw new Error("Invalid session header"); }
        catch { warnings.push("Session header could not provide a structured workspace mapping: " + rel); }
      }
      o.progress?.({ operationId: o.operationId ?? "", phase: "scan", completed: entries.length, total: 0 });
    } finally { await h.close(); }
  }
  async function walk(r: BackupRoot, res: BackupResource, p: string, rel: string, visiting = new Set<string>(), depth = 0, runtime = false, dependencyAlias = false, fullTree = Boolean(o.captureUnavailable)) {
    o.signal?.throwIfAborted(); if (depth > 64) throw new Error("Resource nesting limit exceeded");
    if (!o.captureUnavailable && res.kind === "extensions" && extensionNodeModules(rel)) return;
    const s = await exists(p); if (!s) return;
    const actual = s.isSymbolicLink() ? await safeTarget(p) : await fs.realpath(p);
    if (isHistory(actual) || isHistoryName(actual) && !(runtime && actual.split(path.sep).includes("node_modules"))) return;
    if (isWholeRoot(actual)) throw new Error("Tool boundary cannot be an entire environment/project");
    if (visiting.has(actual)) {
      // A retained shared node_modules tree can contain the tool itself as a regular directory.
      // Materialize known packages as dependency aliases, just like linked packages.
      if (runtime && (s.isSymbolicLink() || dependencyIndexes.get(res.id)?.packages.some(pkg => pkg.actual === actual))) {
        dependencyAlias = true; visiting = new Set<string>();
      } else throw new Error("Resource link cycle: " + rel);
    }
    const st = await fs.lstat(actual);
    if (st.isFile()) {
      if (res.kind === "session" && !rel.endsWith(".jsonl")) return;
      if (!s.isSymbolicLink() && /^nul$/i.test(path.basename(p)) && await generatedRedirectOutput(actual, rel)) {
        warnings.push("Excluded generated command output: " + rel); return;
      }
      if (!runtime && !assetPath(rel) && /\.(?:tmp|log|cache)$/i.test(path.basename(rel))) { warnings.push("Excluded transient file: " + rel); return; }
      await addFile(r, res, actual, rel); return;
    }
    if (!st.isDirectory()) throw new Error("Unsupported resource: " + rel);
    relativePath(r.id + "/" + rel);
    const next = new Set(visiting); next.add(actual);
    const index = dependencyIndexes.get(res.id)!;
    const walked = walkedDependencies.get(res.id)!;
    if (walked.has(rel)) {
      if (walked.get(rel) !== actual) throw new Error("Conflicting runtime dependency directory");
      return;
    }
    walked.set(rel, actual);
    const dependencies: {actual: string; relative: string}[] = [];
    let pkg: Record<string, unknown> | undefined;
    const packageFile = path.join(actual, "package.json");
    if (await exists(packageFile) && res.kind === "extensions" && !o.captureUnavailable) {
      const localPackage = await config(packageFile);
      if (localExtensionNeedsReinstall(localPackage)) {
        res.availability = "requiresReinstall";
        warnings.push("Local extension source retained; runtime dependencies require installation: " + res.label);
      }
    }
    if (await exists(packageFile) && (res.kind !== "extensions" || o.captureUnavailable)) {
      try { pkg = await config(packageFile); runtimeDependencies(pkg); }
      catch {
        if (!o.captureUnavailable && !within(path.join(agent, UNAVAILABLE_DIR), actual)) throw new Error("Invalid package configuration");
        pkg = undefined; res.availability = "unresolved"; fullTree = true;
      }
      if (pkg) {
        index.register(actual, rel, pkg);
        if (!fullTree && await index.fullTree(actual)) {
          fullTree = true; warnings.push("Dependency layout retained in full: " + rel);
        }
        for (const dependency of runtimeDependencies(pkg)) {
          if (!validDependencyName(dependency.name)) { res.availability = "unresolved"; continue; }
          const target = await index.dependency(actual, rel, dependency.name);
          if (target) dependencies.push(target);
          else if (!dependency.optional) { res.availability = "requiresReinstall"; warnings.push("Required runtime dependency unavailable: " + res.label); }
        }
      }
    }
    const names = (await fs.readdir(actual)).sort();
    if (!pkg && names.includes("node_modules")) {
      if (dependencyAlias) throw new Error("Cannot preserve cyclic dependency tree without package configuration");
      fullTree = true;
    }
    if (new Set(names.map(n => n.normalize("NFC").toLowerCase())).size !== names.length) throw new Error("Case-colliding resource directory: " + rel);
    for (const name of names) {
      if (name === "node_modules" && (dependencyAlias || !fullTree) || excludeEntry(name,rel + "/" + name) && !(name === "node_modules" && fullTree) && !(runtime && !/^(?:\.git|\.backup-history|\.backup-unavailable|\.backup-transactions|\.backup-restore-.+|\.pi-backup-.+)$/i.test(name))) { warnings.push("Excluded generated directory: " + rel + "/" + name); continue; }
      await walk(r, res, path.join(actual, name), rel ? rel + "/" + name : name, next, depth + 1, name === "node_modules" || runtime, dependencyAlias, fullTree);
    }
    for (const tree of index.pendingTrees()) {
      warnings.push("Hoisted dependency layout retained in full: " + tree.relative);
      await walk(r, res, tree.actual, tree.relative, next, depth + 1, true, false, true);
    }
    for (const dependency of dependencies) {
      if (walked.has(dependency.relative)) continue;
      await walk(r, res, dependency.actual, dependency.relative, next.has(dependency.actual) ? new Set<string>() : next, depth + 1, true, next.has(dependency.actual), fullTree);
    }
  }
  async function addResource(r: BackupRoot, rel: string, p: string, explicitKind?: string) {
    const originalState = await exists(p); if (!originalState) return;
    try { rel = normalizeSourcePath(rel, process.platform === "win32"); }
    catch (e) { blockers.push("Cannot archive " + JSON.stringify(p) + ": " + (e as Error).message); return; }
    const canonical = await fs.realpath(p);
    if ((explicitKind === "extensions" || kindFor(rel) === "extensions") && remoteTree(canonical)) return;
    if (isHistory(canonical) || isHistoryName(canonical) || historyDirectory.test(path.basename(rel))) return;
    if (isWholeRoot(canonical)) { blockers.push("Tool boundary cannot be an entire environment/project: " + rel); return; }
    if (originalState.isSymbolicLink() && !authorized.some(root => within(root, canonical))) {
      if ([home, agent, ...(o.projectDirs ?? []), path.parse(canonical).root, ...(o.applicationDir ? [path.resolve(o.applicationDir)] : [])].some(root => path.resolve(root) === canonical)) { blockers.push("Link points at an entire environment/project: " + rel); return; }
      authorized.push(canonical); warnings.push("Linked tool contents included; confirm target ownership: " + canonical);
    }
    if (realSeen.has(canonical)) return;
    realSeen.add(canonical);
    const canonicalState = await fs.stat(canonical);
    const fileKind = canonicalState.isFile() ? kindFor(rel) : undefined;
    const kind = fileKind && ["settings", "models", "auth"].includes(fileKind) ? fileKind : explicitKind ?? kindFor(rel), securityPolicy = /automode|auto-mode|trust\.json/.test(rel);
    const stableId = resourceIdentity(catalog, agent, r.kind, canonical, canonicalState, assignedIds);
    const identity = catalog.items.find(item => item.id === stableId)!;
    Object.assign(identity, {rootId: r.id, rootPath: r.originalPath, relativePath: rel, kind});
    const res: BackupResource = { id: "resource-" + stableId, stableId, rootId: r.id, relativePath: rel, label: rel || path.basename(p), kind, executable: requiresExecutable(r, rel, kind), sensitive: ["auth", "settings", "models", "session", "memory"].includes(kind), securityPolicy, availability: "offlineReady" };
    if (/\.(?:json)$/.test(rel) && ["settings", "models", "auth"].includes(kind)) {
      try { const c = await config(p), credentialFile = ["auth.json","mcp-auth.json","provider-credentials.json"].includes(path.basename(rel)); if (!credentialFile && securityConfig(c)) res.securityPolicy=true; if (!credentialFile && executableConfig(c)) res.executable = true;
        if (path.basename(rel) === "models.json" && c.providers !== undefined && (!c.providers || typeof c.providers !== "object" || Array.isArray(c.providers) || Object.values(c.providers).some(invalidProvider))) res.availability="unresolved";
        if (!credentialFile && c.mcpServers !== undefined && (!c.mcpServers || typeof c.mcpServers !== "object" || Array.isArray(c.mcpServers) || Object.values(c.mcpServers).some(invalidMcpServer))) res.availability="unresolved";
        if (!credentialFile && c.mcpServers && typeof c.mcpServers === "object") for (const server of Object.values(c.mcpServers)) {
          if (!server || typeof server !== "object" || (server as Record<string,unknown>).enabled === false) continue;
          const value=server as Record<string,unknown>;if(value.command!==undefined&&!await commandAvailable(value.command,typeof value.cwd==="string"?value.cwd:path.dirname(p)))res.availability="unresolved";for (const item of [value.command,value.cwd,...(Array.isArray(value.args)?value.args:[])]) if (typeof item === "string" && path.isAbsolute(item) && !await exists(item)) res.availability="unresolved";
        }
      }
      catch (e) { if (!o.captureUnavailable && !within(path.join(agent, UNAVAILABLE_DIR), canonical)) { blockers.push("Cannot inspect configuration " + rel + ": " + (e as Error).message); return; } res.availability = "unresolved"; warnings.push("Raw unavailable configuration retained: " + rel); }
    }
    resources.push(res);
    const dependencyIndex = new RuntimeDependencyIndex(canonical, rel, async resolved => {
      if (isWholeRoot(resolved) || isHistory(resolved) || isHistoryName(resolved) && !resolved.split(path.sep).includes("node_modules")) throw new Error("Unsafe runtime dependency boundary");
      if (!(await fs.stat(resolved)).isDirectory()) throw new Error("Invalid runtime dependency directory");
      if (!authorized.some(root => within(root, resolved))) authorized.push(resolved);
    }, !o.captureUnavailable);
    dependencyIndexes.set(res.id, dependencyIndex); walkedDependencies.set(res.id, new Map());
    try {
      await walk(r, res, p, rel);
      if (res.kind === "extensions" && !o.captureUnavailable) return;
      for (const bin of await dependencyIndex.pendingBins()) {
        if (seen.has(r.id + "/" + bin.relative.normalize("NFC").toLowerCase())) continue;
        const actual = await fs.realpath(bin.actual);
        if (path.resolve(actual) !== path.resolve(bin.actual)) throw new Error("Runtime binary path changed during scan");
        if (!isHistory(actual)) await addFile(r, res, bin.actual, bin.relative);
      }
      for (const entry of dependencyIndex.packages) {
        if (runtimeDependencies(entry.pkg).some(dependency => !dependency.optional && !dependencyIndex.hasDependency(entry.relative, dependency.name))) { res.availability = "requiresReinstall"; warnings.push("Required runtime dependency content is unavailable: " + res.label); }
      }
    } catch (e) { o.signal?.throwIfAborted(); blockers.push("Cannot archive resource " + JSON.stringify(p) + ": " + (e as Error).message); }
  }
  async function standard(r: BackupRoot, base: string, project = false) {
    for (const f of files.filter(f => !project || !projectInstructionFiles.has(f))) await addResource(r, project ? ".pi/" + f : f, path.join(base, project ? ".pi" : "", f));
    for (const d of dirs.filter(d => !project || d !== "desktop-agents")) {
      const prefix = project ? ".pi/" : "";
      const folder = path.join(base, project ? ".pi" : "", d);
      // Independently selectable tool units; project source is never traversed.
      if (["skills", "extensions", "agents", "desktop-agents", "workflows", "prompts", "themes"].includes(d)) {
        const st = await exists(folder); if (!st) continue;
        if (st.isSymbolicLink()) { await addResource(r, prefix + d, folder); continue; }
        for (const item of (await fs.readdir(folder)).sort()) if (!excludeEntry(item, prefix + d + "/" + item)) await addResource(r, prefix + d + "/" + item, path.join(folder, item));
      } else await addResource(r, prefix + d, folder);
    }
    if (project) {
      await addResource(r, "skills-lock.json", path.join(base, "skills-lock.json"), "settings");
      for (const d of ["skills", "agents", "workflows"]) {
        const folder = path.join(base, ".agents", d), st = await exists(folder); if (!st) continue;
        for (const name of (await fs.readdir(folder)).sort()) await addResource(r, ".agents/" + d + "/" + name, path.join(folder, name), d);
      }
    }
    await declarations(r, path.join(base, project ? ".pi" : "", "settings.json"), path.join(base, project ? ".pi" : ""));
  }
  async function external(p: string, kind: string) {
    if (!["skills", "extensions", "prompts", "themes", "agents", "instructions", "settings"].includes(kind)) return;
    const s = await exists(p); if (!s) { if (kind === "session" || o.captureUnavailable) warnings.push("Declared resource unavailable: " + p); else blockers.push("Declared resource unavailable: " + p); return; }
    const actual = await fs.realpath(p);
    if (isHistory(actual) || isHistoryName(actual) || isHistoryName(p) || kind === "extensions" && remoteTree(actual)) return;
    if (o.applicationDir && [path.resolve(o.applicationDir),path.resolve(o.applicationDir.replace("app.asar","app.asar.unpacked"))].some(root=>within(root,actual))) { warnings.push("Program-provided resource is not archived: " + path.basename(actual)); return; }
    if (kind === "extensions" && s.isFile()) {
      const normalized=actual.split(path.sep).join("/"), marker="/node_modules/", index=normalized.lastIndexOf(marker);
      if (index>=0) {
        const rest=normalized.slice(index+marker.length).split("/"), count=rest[0]?.startsWith("@")?2:1;
        const packageRoot=path.resolve(normalized.slice(0,index+marker.length)+rest.slice(0,count).join("/"));
        if (await exists(path.join(packageRoot,"package.json"))) { await external(packageRoot,kind); return; }
      }
    }
    if ([...realSeen].some(existing => existing === actual || within(existing, actual))) return;
    // A configured path is not authorization to archive a project/HOME/disk root.
    if ([home, agent, ...(o.projectDirs ?? []), path.parse(actual).root].some(r => path.resolve(r) === actual) && s.isDirectory()) { blockers.push("Tool boundary cannot be an entire environment/project: " + actual); return; }
    // The scan identifies an exact declared/loaded tool boundary. Export requires
    // confirmation of this visible root; restore still needs a new native mapping.
    if (!authorized.some(r => within(r, actual))) { authorized.push(actual); warnings.push("External resource contents included: " + actual); }
    if (realSeen.has(actual)) return;
    const r = addRoot("external", path.dirname(actual), "External " + kind + ": " + path.basename(actual), undefined, path.basename(actual));
    await addResource(r, path.basename(actual), actual, kind);

  }
  async function declarations(r: BackupRoot, settingsPath: string, base: string) {
    if (!(await exists(settingsPath))) return;
    let c: Record<string, unknown>; try { c = await config(settingsPath); } catch { return; }
    for (const kind of ["skills", "extensions", "prompts", "themes"]) {
      const values = c[kind]; if (!Array.isArray(values)) continue;
      for (const raw of values) {
        if (typeof raw !== "string") { (o.captureUnavailable ? warnings : blockers).push("Unsupported resource declaration in " + settingsPath); continue; }
        const value = raw.replace(/^[!+-]/, "");
        if (/[*?\[\]{}]/.test(value)) { (o.captureUnavailable ? warnings : blockers).push("Pattern resource requires an explicitly resolved snapshot: " + kind + " in " + settingsPath); continue; }
        if (/^(?:https?:|npm:|git:)/.test(value)) { (o.captureUnavailable ? warnings : blockers).push("Declared remote resource has no captured local content: " + kind); continue; }
        const p = path.resolve(base, value.startsWith("~/") || value.startsWith("~\\") ? path.join(home, value.slice(2)) : value);
        await external(p, kind);
      }
    }
    if (Array.isArray(c.packages)) for (const entry of c.packages) {
      const source = typeof entry === "string" ? entry : entry && typeof entry === "object" ? (entry as { source?: unknown }).source : undefined;
      if (typeof source !== "string") { (o.captureUnavailable ? warnings : blockers).push("Unsupported package declaration"); continue; }
      if (!/^(?:npm:|git:|https?:|github:|git@)/.test(source)) { await external(path.resolve(base, source), "extensions"); continue; }
      if (!o.captureUnavailable) {
        const scope = r.kind === "agent" ? "agent" : r.id;
        const owned = remoteOwned.find(item => item.base === base && (item.declaration === entry || JSON.stringify(item.declaration) === JSON.stringify(entry)));
        const extension = owned?.extension ?? remoteExtension(source, undefined, scope);
        const root = addRoot("external", "", "Package dependency: " + digest(source).slice(0,12) + " (" + r.id + ")");
        resources.push({id: "package-" + digest(r.id + ":" + source).slice(0,20), rootId:root.id, relativePath:"package-" + digest(source).slice(0,16), label:extension?.name ?? "Unresolved extension", kind:"package", executable:true, sensitive:false, availability:"requiresReinstall", source:extension?.source ?? source, ...(extension?.version ? {version:extension.version} : {}), ...(extension ? {extension} : {})});
        continue;
      }
      const parsedNpm = /^npm:((?:@[^/]+\/)?[^@]+)(?:@(.+))?$/.exec(source);
      const npmMatch=parsedNpm && /^(?:@[a-z0-9_.-]+\/)?[a-z0-9_.-]+$/i.test(parsedNpm[1]) ? parsedNpm : null;
      const sourceLabel = npmMatch ? "Npm package: " + npmMatch[1] : "Remote package " + digest(source).slice(0,12);
      let installed = npmMatch ? path.join(base, "npm", "node_modules", npmMatch[1]) : undefined;
      if (!installed && !source.startsWith("npm:")) {
        let gitUrl=source.replace(/^git:/,"");
        if (gitUrl.startsWith("github:")) gitUrl="https://github.com/"+gitUrl.slice(7);
        if (/^git@[^:]+:/.test(gitUrl)) gitUrl=gitUrl.replace(/^git@([^:]+):/,"https://$1/");
        if (!gitUrl.includes("://")) gitUrl="https://"+gitUrl;
        try { const u=new URL(gitUrl); const rel=u.pathname.replace(/^\/+|\/+$/g,"").replace(/\.git$/,""); relativePath(rel); installed=path.join(base,"git",u.hostname,rel); } catch { /* unknown source is metadata-only */ }
      }
      let captured: BackupResource | undefined;
      if (installed && await exists(installed)) {
        await external(installed,"extensions");
        captured = resources.find(r => roots.find(root => root.id === r.rootId)?.originalPath === path.dirname(installed!) && r.relativePath === path.basename(installed!));
        if (captured) {
          captured.source=source;
          const pkgPath=path.join(installed,"package.json"); let pkg: Record<string, unknown> = {}; try { pkg = await exists(pkgPath) ? await config(pkgPath) : {}; } catch { if (!o.captureUnavailable) throw new Error("Invalid package configuration"); }
          captured.version=typeof pkg.version === "string" ? pkg.version : undefined;
          if (!npmMatch) {
            try { let head=(await fs.readFile(path.join(installed,".git","HEAD"),"utf8")).trim(); if (head.startsWith("ref: ")) { const rel=head.slice(5);relativePath(rel);head=(await fs.readFile(path.join(installed,".git",rel),"utf8")).trim(); } if (/^[a-f0-9]{40,64}$/.test(head)) captured.version="git:"+head; } catch { warnings.push("Git commit metadata unavailable: " + sourceLabel); }
          }
          if (npmMatch && !(await exists(pkgPath))) captured.availability = "requiresReinstall";
        }
      }
      const res: BackupResource = { id: "package-" + digest(r.id + ":" + source).slice(0, 20), rootId: r.id, relativePath: "packages/" + digest(source).slice(0, 16), label: sourceLabel, kind: "package", executable: true, sensitive: false, availability: captured?.availability ?? "requiresReinstall", source, ...(captured?.version ? {version:captured.version}:{}) };
      // Metadata-only resources never map to a program installation folder.
      const root = addRoot("external", "", "Package dependency: " + sourceLabel + " (" + r.id + ")"); res.rootId = root.id; res.relativePath = "package-" + digest(source).slice(0, 16); resources.push(res);
      warnings.push(captured?.availability === "offlineReady" ? "Managed package source included; confirm mapping and activation: " + sourceLabel : "Package dependency requires review/reinstallation; managed source content is included when found: " + sourceLabel + ". No install command runs during backup or restore.");
    }
    // sessionDir is configuration only; its history is intentionally not collected.
  }
  const st = await exists(agent); if (!st?.isDirectory() || st.isSymbolicLink()) throw new Error("Invalid agent directory");
  if (damagedCatalog) {
    const rawCatalog=path.join(agent,IDENTITY_FILE),rawState=await fs.lstat(rawCatalog);
    const rawId=resourceIdentity(catalog,agent,"agent",rawCatalog,rawState);
    const relative=UNAVAILABLE_DIR+"/"+rawId+"/identity-catalog.raw";
    await addResource(agentRoot,relative,path.join(agent,IDENTITY_FILE),"configuration");
    const resource=resources.find(r=>r.relativePath===relative)!;resource.availability="unresolved";
    const identity=catalog.items.find(item=>item.id===resource.stableId)!;
    identity.unavailable={reason:"Malformed identity catalog retained as raw bytes",originalTarget:path.join(agent,IDENTITY_FILE),originalRelativePath:IDENTITY_FILE,originalRootKind:"agent",originalKind:"configuration"};
    for(const entry of entries)if(entry.resourceId===resource.id)entry.preserveOnly=true;
  }
  await standard(agentRoot, agent);
  for (const name of ["AGENTS.md","AGENTS.override.md","CLAUDE.md"]) await addResource(homeRoot,name,path.join(home,name),"instructions");
  for (const d of ["skills", "agents", "workflows"]) {
    const folder = path.join(home, ".agents", d); if (!(await exists(folder))) continue;
    for (const name of (await fs.readdir(folder)).sort()) await addResource(homeRoot, ".agents/" + d + "/" + name, path.join(folder, name), d);
  }

  await addResource(homeRoot, ".agents/.skill-lock.json", path.join(home, ".agents", ".skill-lock.json"), "settings");

  for (const project of o.projectDirs ?? []) {
    const p = path.resolve(project); const s = await exists(p); if (!s?.isDirectory() || s.isSymbolicLink()) throw new Error("Invalid selected project");
    await standard(addRoot("project", p, path.basename(p)), p, true);
    let boundary: string | undefined;
    for (let probe=p,depth=0;depth<32;depth++,probe=path.dirname(probe)) {
      if (await exists(path.join(probe,".git"))) { boundary=probe; break; }
      if (probe === path.dirname(probe) || probe === home) break;
    }
    // Never discover ancestor tools all the way to HOME/disk when no Git
    // ownership boundary exists. The owning project can be selected explicitly.
    if (!boundary) warnings.push("No Git boundary: only explicitly selected project tools are included; select an ancestor project if it owns additional tools.");
    if (boundary && boundary !== p) for (let current=path.dirname(p),depth=0; within(boundary,current) && depth<32;depth++,current=path.dirname(current)) {

      const skills = path.join(current,".agents","skills");
      if (await exists(skills)) for (const name of (await fs.readdir(skills)).sort()) await external(path.join(skills,name),"skills");
      if (current === boundary) break;
    }
  }
  for (const resource of o.resourceSnapshot ?? []) await external(resource.kind === "skills" && resource.baseDir ? resource.baseDir : resource.path, resource.kind);
  // sessionDirs from the running backend are not backup dependencies.
  warnings.push(...(o.resourceWarnings ?? []));
  if (!o.captureUnavailable) blockers.push(...(o.resourceWarnings ?? []));

  if (home === path.resolve(os.homedir()) && process.env.XDG_STATE_HOME) {
    const lock=path.join(process.env.XDG_STATE_HOME,"skills",".skill-lock.json"); if(await exists(lock)) await external(lock,"settings");
  }
  const managed = path.join(agent, MANAGED_DIR);
  const managedRoots = new Set<string>();
  for (const item of catalog.items) {
    if (!["project", "external"].includes(item.rootKind) || !item.rootPath || !item.rootId || !item.relativePath || !within(managed, item.rootPath) || path.resolve(item.rootPath, item.relativePath) !== item.path) continue;
    relativePath(item.rootId); relativePath(item.relativePath);
    if (!(await exists(item.path)) && item.ino !== undefined) {
      const parent = path.dirname(item.path);
      for (const name of await fs.readdir(parent).catch(e => {if (e.code === "ENOENT") return []; throw e;})) {
        const candidate = path.join(parent, name), state = await fs.lstat(candidate);
        if (!state.isSymbolicLink() && state.dev === item.dev && state.ino === item.ino) { item.path = candidate; item.relativePath = path.relative(item.rootPath, candidate).split(path.sep).join("/"); break; }
      }
    }
    if (!(await exists(item.path))) continue;
    const r = addRoot(item.rootKind as "project" | "external", item.rootPath, "Imported tools", item.rootId, item.relativePath);
    managedRoots.add(path.resolve(item.rootPath));
    await addResource(r, item.relativePath, item.path, item.kind);
  }
  for (const r of [...roots].filter(root => within(managed, root.originalPath))) {
    if (r.kind === "project") await standard(r, r.originalPath, true);
    else if (r.kind === "external") for (const name of (await fs.readdir(r.originalPath)).sort()) {
      if (!excludeEntry(name, name)) await external(path.join(r.originalPath, name), "extensions");
    }
  }
  if (await exists(managed)) for (const kind of ["external", "project"]) {
    const folder = path.join(managed, kind); if (!(await exists(folder))) continue;
    for (const name of (await fs.readdir(folder)).sort()) {
      const imported = path.join(folder, name);
      if (!managedRoots.has(path.resolve(imported))) await external(imported, "extensions");
    }
  }
  for (const item of catalog.items.filter(item => item.unavailable && within(path.join(agent, UNAVAILABLE_DIR), item.path))) {
    if (!await exists(item.path)) continue;
    await addResource(agentRoot, path.relative(agent, item.path).split(path.sep).join("/"), item.path, item.kind ?? item.unavailable!.originalKind);
    const res = resources.find(r => r.stableId === item.id); if (res) res.availability = "unresolved";
  }
  const quarantineRoot=path.join(agent,UNAVAILABLE_DIR);
  const captureQuarantine=async(p:string,rel:string):Promise<void>=>{
    if(resources.some(r=>r.rootId===agentRoot.id&&(r.relativePath===rel||rel.startsWith(r.relativePath+"/"))))return;
    const nested=resources.some(r=>r.rootId===agentRoot.id&&r.relativePath.startsWith(rel+"/"));
    const state=await exists(p);if(!state)return;
    if(nested&&state.isDirectory()&&!state.isSymbolicLink()){for(const name of (await fs.readdir(p)).sort())await captureQuarantine(path.join(p,name),rel+"/"+name);return;}
    await addResource(agentRoot,rel,p,"configuration");const resource=resources.find(r=>r.rootId===agentRoot.id&&r.relativePath===rel);if(!resource)return;
    resource.availability="unresolved";resource.sensitive=true;const item=catalog.items.find(i=>i.id===resource.stableId)!;
    item.unavailable??={reason:"Unindexed isolated content retained",originalTarget:p,originalRelativePath:rel,originalRootKind:"agent",originalKind:"configuration"};
  };
  if(await exists(quarantineRoot))for(const name of (await fs.readdir(quarantineRoot)).sort())await captureQuarantine(path.join(quarantineRoot,name),UNAVAILABLE_DIR+"/"+name);
  if (!o.captureUnavailable) for (const item of remoteOwned) {
    if (resources.some(r=>r.extension && r.extension.source===item.extension.source && r.extension.scope===item.extension.scope)) continue;
    const root=addRoot("external","","Package dependency: "+item.extension.name+" ("+item.extension.scope+")");
    const key=digest(item.extension.scope+":"+item.extension.source).slice(0,20);
    resources.push({id:"package-"+key,rootId:root.id,relativePath:"package-"+key,label:item.extension.name,kind:"package",executable:true,sensitive:false,availability:"requiresReinstall",source:item.extension.source,version:item.extension.version,extension:item.extension});
  }
  const logicalCounts: Record<string, number> = {};
  const addCount = (kind: string, count = 1) => { if (count > 0) logicalCounts[kind] = (logicalCounts[kind] ?? 0) + count; };
  for (const resource of resources) {
    if (resource.kind === "package" || resource.relativePath.startsWith(UNAVAILABLE_DIR + "/")) continue;
    const filename = path.posix.basename(resource.relativePath);
    if (["models.json", "mcp.json", "mcp-auth.json", "auth.json", "provider-credentials.json"].includes(filename)) continue;
    addCount(["configuration", "keybindings", "security"].includes(resource.kind) ? "settings" : resource.kind);
  }
  for (const entry of entries) if (isMixedConfig(entry.relativePath) && entry.source && !entry.relativePath.startsWith(UNAVAILABLE_DIR + "/")) {
    let parsed: Record<string, unknown>; try { parsed = await config(entry.source); } catch { if (o.captureUnavailable) continue; throw new Error("Invalid resource configuration JSON"); }
    const resource = resources.find(r => r.id === entry.resourceId)!;
    if (path.basename(entry.relativePath) === "settings.json") for (const kind of ["skills","extensions","prompts","themes","packages"]) if (Array.isArray(parsed[kind])) for (const item of parsed[kind] as unknown[]) {
      const raw=typeof item === "string"?item:item&&typeof item === "object"?(item as Record<string,unknown>).source:undefined;
      if(typeof raw!=="string"){resource.availability="unresolved";continue;}
      const value=raw.replace(/^[!+-]/,"");const candidate=path.resolve(path.dirname(entry.source),value.startsWith("~/")?path.join(home,value.slice(2)):value);
      const matching=resources.filter(r=>{const root=roots.find(root=>root.id===r.rootId)!;return r.id!==resource.id&&(r.source===value||root.originalPath&&within(path.resolve(root.originalPath,r.relativePath),candidate));});
      if(!matching.length||matching.some(r=>r.availability!=="offlineReady"))resource.availability="unresolved";
    }
    const filename = path.posix.basename(entry.relativePath);
    if (filename === "models.json" && parsed.providers && typeof parsed.providers === "object" && !Array.isArray(parsed.providers))
      for (const provider of Object.values(parsed.providers)) {
        if (provider && typeof provider === "object" && Array.isArray((provider as Record<string, unknown>).models)) addCount("models", ((provider as Record<string, unknown>).models as unknown[]).length);
      }
    if (parsed.mcpServers && typeof parsed.mcpServers === "object" && !Array.isArray(parsed.mcpServers) && filename !== "mcp-auth.json") addCount("mcp", Object.keys(parsed.mcpServers).length);
    if (["auth.json", "provider-credentials.json", "mcp-auth.json"].includes(filename)) addCount("auth", Object.keys(parsed).length);
    indexConfigEntities(catalog, agent, {roots}, resource, parsed);
    if (o.captureUnavailable) continue;
    if (filename==="settings.json" && Array.isArray(parsed.packages)) parsed.packages=parsed.packages.map(raw=>{
      const declaration=extensionDeclaration(raw),owned=remoteOwned.find(item=>item.base===path.dirname(entry.source!) && JSON.stringify(item.declaration)===JSON.stringify(raw));
      if(!declaration || !owned || !installableExtension(owned.extension))return raw;
      return replaceExtensionSource(declaration,owned.extension.source+(owned.extension.kind==="npm"?"@":"#")+owned.extension.version);
    });
    const data = Buffer.from(JSON.stringify(portableConfig(parsed), null, 2) + "\n");
    total += data.length - entry.size; entry.sourceFingerprint = {size: entry.size, sha256: entry.sha256}; entry.data = data; entry.size = data.length; entry.sha256 = digest(data.toString());
  }
  if (!o.captureUnavailable) for (const resource of resources) if (resource.kind === "package" && (!resource.extension || !installableExtension(resource.extension))) blockers.push("Extension has no fixed recoverable source/version: " + resource.label);
  const uiState = portableBackupUiState(o.uiState ?? {});
  addCount("ui", Object.keys(uiState).length);
  const identityResource: BackupResource = { id: "identity-catalog", rootId: agentRoot.id, relativePath: IDENTITY_FILE, label: "Resource identities", kind: "configuration", executable: false, sensitive: false, availability: "offlineReady" };
  const catalogData = Buffer.from(JSON.stringify(catalog));
  const identityEntry: SourceEntry = { path: agentRoot.id + "/" + IDENTITY_FILE, rootId: agentRoot.id, resourceId: identityResource.id, relativePath: IDENTITY_FILE, kind: identityResource.kind, size: catalogData.length, sha256: digest(catalogData.toString()), data: catalogData };
  resources.push(identityResource); entries.push(identityEntry); total += catalogData.length;
  const manifest = { formatVersion: 3 as const, snapshot: { ruleVersion: (o.captureUnavailable ? 1 : 2) as 1 | 2, complete: true as const, categories: [...SNAPSHOT_CATEGORIES], counts: logicalCounts, platform: {os: process.platform, arch: process.arch} },  archiveId: randomUUID(), appVersion: o.appVersion ?? "unknown", sdkVersion: o.sdkVersion ?? BACKUP_SDK_VERSION, createdAt: new Date().toISOString(), roots, resources, entries: entries.map(({ source: _s, preserveOnly: _po, sourceFingerprint: _sf, data: _d, dev: _dev, ino: _ino, mtimeMs: _m, ctimeMs: _c, ...e }) => e), warnings, ...(uiState ? { uiState } : {}) };
  const kinds: Record<string, number> = {}; for (const entry of entries) kinds[entry.kind] = (kinds[entry.kind] ?? 0) + 1;
  const fingerprint = digest(JSON.stringify({ roots, resources, entries: manifest.entries, uiState, warnings, blockers }));
  return { manifest, entries, preview: { entries: entries.length, bytes: total, kinds, roots, resources:resources.map(({source:_source,...resource})=>resource), warnings, blockers, fingerprint } };
}
export async function scanBackup(o: ScanOptions) { return (await collectBackup(o)).preview; }
