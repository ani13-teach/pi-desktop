import { existsSync, readFileSync, readdirSync, realpathSync, statSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { DefaultPackageManager, SettingsManager, type PackageSource, type ResolvedPaths } from "@earendil-works/pi-coding-agent";
import { getProjectTrustStatus } from "./project-trust";
import type { LocalPluginEntryDeclaration, LocalPluginInfo, LocalPluginOrigin, LocalPluginsResponse } from "./local-plugin-types";

type Settings = ReturnType<SettingsManager["getGlobalSettings"]>;
const kinds = ["extensions", "skills", "prompts", "themes"] as const;
const emptyFilter = { extensions: [], skills: [], prompts: [], themes: [] };
const MAX_PACKAGES = 128, MAX_FILES = 20000, MAX_DEPTH = 40;
export interface LocalPluginCatalogOptions {
  cwd: string;
  agentDir: string;
  programRoot?: string;
  moduleUrl?: string | URL;
}
interface PackageRecord {
  info: LocalPluginInfo;
  entries: LocalPluginEntryDeclaration[];
  executor: boolean;
}
export interface LocalPluginCatalog extends LocalPluginsResponse {
  resolved: ResolvedPaths;
  settingsManager: SettingsManager;
  records: PackageRecord[];
  isSafePath(path: string): boolean;
}
export function within(root: string, path: string): boolean {
  const rel = relative(root, path);
  return rel === "" || (!rel.startsWith(`..${process.platform === "win32" ? "\\" : "/"}`) && rel !== ".." && !isAbsolute(rel));
}
function real(path: string): string { return realpathSync(path); }
function record(value: unknown): value is Record<string, unknown> { return value !== null && typeof value === "object" && !Array.isArray(value); }
function source(pkg: PackageSource): string { return typeof pkg === "string" ? pkg : pkg.source; }
function localSource(pkg: PackageSource, base: string): string | undefined {
  const value = source(pkg);
  if (/^(?:npm:|git:|https?:|ssh:)/.test(value)) return undefined;
  const path = resolve(base, value.startsWith("~/") || value.startsWith("~\\") ? join(process.env.USERPROFILE ?? process.env.HOME ?? "", value.slice(2)) : value);
  try { return real(path); } catch { return path; }
}
function programRoot(options: LocalPluginCatalogOptions): string {
  if (options.programRoot) return resolve(options.programRoot);
  const dir = dirname(fileURLToPath(options.moduleUrl ?? import.meta.url));
  return existsSync(join(dir, "local-plugins")) ? dir : resolve(dir, "..");
}
function validateTree(root: string): void {
  let count = 0;
  const active = new Set<string>();
  const walk = (path: string, depth: number) => {
    if (++count > MAX_FILES || depth > MAX_DEPTH) throw new Error("Local plugin resource limit exceeded");
    const canonical = real(path);
    if (!within(root, canonical)) throw new Error(`Resource escapes package: ${path}`);
    const stat = statSync(path);
    if (!stat.isDirectory()) return;
    if (active.has(canonical)) throw new Error(`Recursive resource link: ${path}`);
    active.add(canonical);
    for (const item of readdirSync(path)) walk(join(path, item), depth + 1);
    active.delete(canonical);
  };
  walk(root, 0);
}
function declarations(manifest: Record<string, unknown>, path: string): LocalPluginEntryDeclaration[] {
  if (manifest.pi !== undefined && !record(manifest.pi)) throw new Error("Invalid pi manifest");
  const pi = manifest.pi as Record<string, unknown> | undefined;
  for (const kind of kinds) {
    const entries = pi?.[kind];
    if (entries === undefined) continue;
    if (!Array.isArray(entries) || entries.some(item => typeof item !== "string" || !item.trim())) throw new Error(`Invalid pi.${kind}`);
    for (const item of entries as string[]) {
      const clean = item.replace(/^[!+-]/, "");
      if (!within(path, resolve(path, clean))) throw new Error(`Declaration escapes package: ${item}`);
      const fixed = clean.split(/[?*[{]/, 1)[0];
      const target = resolve(path, fixed);
      if (existsSync(target) && !within(path, real(target))) throw new Error(`Declaration escapes package: ${item}`);
      if (!/[?*[{]/.test(clean) && !/^[!+-]/.test(item) && !existsSync(resolve(path, clean))) throw new Error(`Missing declared resource: ${item}`);
    }
  }
  if (pi?.desktop !== undefined && !record(pi.desktop)) throw new Error("Invalid pi.desktop");
  const desktop = pi?.desktop as Record<string, unknown> | undefined;
  const entries = desktop?.entries;
  if (entries === undefined) return [];
  if (!Array.isArray(entries)) throw new Error("Invalid pi.desktop.entries");
  const ids = new Set<string>(), paths = new Set<string>();
  return entries.map(value => {
    if (!record(value) || typeof value.path !== "string" || typeof value.id !== "string" || !value.id.trim()
      || !Array.isArray(pi?.extensions) || !pi.extensions.includes(value.path)
      || ["settingsPage"].some(key => value[key] !== undefined && typeof value[key] !== "string")
      || (value.defaultEnabled !== undefined && typeof value.defaultEnabled !== "boolean")) throw new Error("Invalid desktop entry declaration");
    if (ids.has(value.id) || paths.has(resolve(path, value.path))) throw new Error(`Duplicate desktop entry: ${value.id}`);
    ids.add(value.id); paths.add(resolve(path, value.path));
    return value as unknown as LocalPluginEntryDeclaration;
  });
}
function memory(global: Settings, project: Settings, trusted: boolean): SettingsManager {
  return SettingsManager.fromStorage({ withLock(scope, fn) { fn(JSON.stringify(scope === "global" ? global : project)); } }, { projectTrusted: trusted });
}

/** Inspect bounded local directories, then let the SDK interpret package/resource filters. Never imports or installs. */
export async function readLocalPluginCatalog(options: LocalPluginCatalogOptions, manager: SettingsManager): Promise<LocalPluginCatalog> {
  const { cwd, agentDir } = options;
  const trusted = getProjectTrustStatus(cwd, agentDir).trusted;
  const diagnostics: LocalPluginsResponse["diagnostics"] = [], records: PackageRecord[] = [];
  const roots: Array<{ anchor: string; path: string; origin: LocalPluginOrigin }> = [
    { anchor: agentDir, path: join(agentDir, "local-plugins"), origin: "user" },
    ...(trusted ? [{ anchor: cwd, path: join(cwd, ".pi", "local-plugins"), origin: "project" as const }] : []),
  ];
  const seen = new Set<string>();
  for (const root of roots) {
    if (!existsSync(root.path)) continue;
    try {
      if (!within(real(root.anchor), real(root.path))) throw new Error("Local plugin root escapes its owner");
      const children = readdirSync(root.path).sort();
      if (children.length > MAX_PACKAGES) throw new Error("Local plugin package limit exceeded");
      for (const child of children) {
        const path = join(root.path, child);
        const info: LocalPluginInfo = { id: path, name: child, path, origin: root.origin, enabled: false, configured: false, extensions: [], resources: [], errors: [] };
        const item: PackageRecord = { info, entries: [], executor: false };
        try {
          if (!statSync(path).isDirectory()) continue;
          const canonical = real(path);
          if (!within(real(root.path), canonical) || canonical === real(root.path)) throw new Error("Plugin package escapes controlled root");
          if (seen.has(canonical)) { diagnostics.push({ path, message: "Duplicate local package path" }); continue; }
          seen.add(canonical);
          info.path = canonical; info.id = canonical;
          validateTree(canonical);
          const manifestPath = join(canonical, "package.json");
          if (statSync(manifestPath).size > 1024 * 1024) throw new Error("Plugin manifest is too large");
          const manifest: unknown = JSON.parse(readFileSync(manifestPath, "utf8"));
          if (!record(manifest) || typeof manifest.name !== "string" || !manifest.name.trim()) throw new Error("Invalid package manifest name");
          info.name = manifest.name;
          if (typeof manifest.version === "string") info.version = manifest.version;
          if (typeof manifest.description === "string" && manifest.description.trim()) info.description = manifest.description.trim();
          item.entries = declarations(manifest, canonical);
          const desktop = (manifest.pi as { desktop?: { subagents?: { role?: string }; settingsPage?: string } } | undefined)?.desktop;
          item.executor = desktop?.subagents?.role === "executor";
          info.settingsPage = item.entries.find(entry => entry.settingsPage)?.settingsPage;
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          info.errors.push(message); diagnostics.push({ path, message });
        }
        records.push(item);
      }
    } catch (error) { diagnostics.push({ path: root.path, message: error instanceof Error ? error.message : String(error) }); }
  }
  const projectNames = new Set(records.filter(item => item.info.origin === "project" && !item.info.errors.length).map(item => item.info.name));
  for (let index = records.length - 1; index >= 0; index--) {
    if (records[index].info.origin === "user" && projectNames.has(records[index].info.name)) records.splice(index, 1);
  }
  const ids = new Map<string, PackageRecord[]>();
  for (const item of records.filter(item => !item.info.errors.length)) for (const entry of item.entries) ids.set(entry.id, [...(ids.get(entry.id) ?? []), item]);
  for (const [id, owners] of ids) if (owners.length > 1) for (const item of owners) {
    const message = `Duplicate desktop entry ID: ${id}`; item.info.errors.push(message); diagnostics.push({ path: item.info.path, message });
  }
  const isSafePath = (path: string) => {
    if (path.startsWith("builtin:") || path.startsWith("<")) return true;
    const absolute = resolve(path);
    if (within(join(programRoot(options), "local-plugins"), absolute)) return false;
    if (!roots.some(root => within(resolve(root.path), absolute))) return true;
    return records.some(item => !item.info.errors.length && within(item.info.path, absolute) && existsSync(absolute) && within(item.info.path, real(absolute)));
  };
  const global = manager.getGlobalSettings(), project = trusted ? manager.getProjectSettings() : {};
  const globalPackages = [...(global.packages ?? [])], projectPackages = [...(project.packages ?? [])];
  for (const item of records) {
    const path = item.info.path;
    const matches = (pkg: PackageSource, base: string) => localSource(pkg, base) === path;
    item.info.configured = globalPackages.some(pkg => matches(pkg, agentDir)) || projectPackages.some(pkg => matches(pkg, join(cwd, ".pi")));
    if (item.info.errors.length) continue;
    if (!item.info.configured) {
      const pkg: PackageSource = { source: path, ...emptyFilter };
      (item.info.origin === "project" ? projectPackages : globalPackages).push(pkg);
    }
  }
  const sanitize = (settings: Settings, packages: PackageSource[], base: string): Settings => ({
    ...settings,
    packages: packages.filter(pkg => {
      const canonical = localSource(pkg, base);
      return !canonical || (isSafePath(resolve(base, source(pkg))) && isSafePath(canonical));
    }),
    ...Object.fromEntries(kinds.map(kind => [kind, (settings[kind] ?? []).filter(path => /^[!+-]/.test(path) || isSafePath(resolve(base, path)))])),
  });
  const settingsManager = memory(sanitize(global, globalPackages, agentDir), sanitize(project, projectPackages, join(cwd, ".pi")), trusted);
  const sdk = new DefaultPackageManager({ cwd, agentDir, settingsManager });
  const resolved = await sdk.resolve(async () => "skip");
  // The SDK applies top-level path overrides only to its top-level accumulator.
  // Probe catalog resources there as well, without changing package filter/delta
  // decisions. An explicit negative path must beat an auto-discovered default.
  const probeGlobal: Settings = { packages: [] }, probeProject: Settings = { packages: [] };
  for (const kind of kinds) {
    const paths = resolved[kind].map(entry => entry.path);
    probeGlobal[kind] = [...paths, ...(global[kind] ?? []).filter(path => /^[!+-]/.test(path))];
    probeProject[kind] = (project[kind] ?? []).filter(path => /^[!+-]/.test(path));
  }
  const pathOverrides = await new DefaultPackageManager({ cwd, agentDir, settingsManager: memory(probeGlobal, probeProject, trusted) }).resolve(async () => "skip");
  for (const kind of kinds) {
    const disabled = new Set(pathOverrides[kind].filter(entry => !entry.enabled).map(entry => entry.path));
    resolved[kind] = resolved[kind].filter(entry => isSafePath(entry.path)).map(entry => ({ ...entry, enabled: entry.enabled && !disabled.has(entry.path) }));
  }
  for (const item of records) {
    if (item.info.errors.length) continue;
    for (const kind of kinds) for (const resource of resolved[kind].filter(entry => within(item.info.path, entry.path))) {
      if (kind !== "extensions") { item.info.resources!.push({ kind, path: resource.path, enabled: resource.enabled }); continue; }
      const declaration = item.entries.find(entry => resolve(item.info.path, entry.path) === resolve(resource.path));
      const enabled = resource.enabled;
      item.info.extensions.push({ name: declaration?.id ?? basename(resource.path).replace(/\.[^.]+$/, ""), path: resource.path, enabled,
        ...(declaration ? { id: declaration.id } : {}), ...(declaration?.settingsPage ? { settingsPage: declaration.settingsPage } : {}) });
    }
    item.info.enabled = item.info.extensions.some(entry => entry.enabled) || item.info.resources!.some(entry => entry.enabled);
  }
  return { plugins: records.map(item => item.info), diagnostics, resolved, settingsManager, records, isSafePath };
}

let pending: Promise<unknown> = Promise.resolve();
export function setLocalPluginEnabled(options: LocalPluginCatalogOptions, manager: SettingsManager, path: string, enabled: boolean, entryPath?: string): Promise<LocalPluginCatalog> {
  const operation = pending.catch(() => undefined).then(async () => {
    await manager.reload();
    const settingsError = manager.drainErrors()[0];
    if (settingsError) throw settingsError.error;
    const catalog = await readLocalPluginCatalog(options, manager);
    const item = catalog.records.find(item => item.info.path === path);
    if (!item || item.info.errors.length) throw new Error("Path is not a valid discovered local plugin");
    const entry = entryPath === undefined ? undefined : item.info.extensions.find(entry => entry.path === entryPath);
    if (entryPath !== undefined && !entry) throw new Error("Unknown local extension entry");
    {
      const local = item.info.origin === "project";
      if (local && !getProjectTrustStatus(options.cwd, options.agentDir).trusted) throw new Error("Project is not trusted");
      const settings = local ? manager.getProjectSettings() : manager.getGlobalSettings();
      const base = local ? join(options.cwd, ".pi") : options.agentDir;
      const current = settings.packages ?? [];
      const existing = current.find(pkg => localSource(pkg, base) === item.info.path);
      let replacement: PackageSource;
      if (entry) {
        const declaration = item.entries.find(value => resolve(item.info.path, value.path) === entry.path);
        const entryRelative = `./${relative(item.info.path, entry.path).replaceAll("\\", "/")}`;
        const filter = typeof existing === "object" ? existing : { source: existing ?? item.info.path };
        const patterns = (filter.extensions ?? (existing ? ["**/*"] : [])).filter(pattern => ![`+${entryRelative}`, `-${entryRelative}`].includes(pattern));
        patterns.push(`${enabled ? "+" : "-"}${declaration?.path ?? entryRelative}`);
        replacement = { ...filter, extensions: patterns };
      } else replacement = enabled ? (typeof existing === "object" && existing.autoload === false ? { source: existing.source, autoload: false, ...Object.fromEntries(kinds.map(kind => [kind, ["**/*"]])) } : source(existing ?? item.info.path)) : { ...(typeof existing === "object" ? existing : { source: existing ?? item.info.path }), ...emptyFilter };
      const next = current.filter(pkg => localSource(pkg, base) !== item.info.path); next.push(replacement);
      if (local) manager.setProjectPackages(next); else manager.setPackages(next);
      await manager.flush();
      const error = manager.drainErrors()[0]; if (error) throw error.error;
    }
    await manager.reload();
    return readLocalPluginCatalog(options, manager);
  });
  pending = operation;
  return operation;
}
