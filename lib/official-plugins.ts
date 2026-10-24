import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import lockfile from "proper-lockfile";
import type { PluginPackageInfo, PluginResourceCounts } from "./api-types";
import { canonicalPluginPath, normalizedPluginName, pathIsInside, pluginIdentityNames } from "./plugin-classification";

export interface OfficialPlugin {
  id: string; name: string; packageName?: string; version: string;
  entry: string; extensions: string[]; installedPath: string;
  resources: PluginResourceCounts; defaultEnabled: boolean; aliases: string[];
}
export interface OfficialPluginOptions { manifestPath?: string; moduleUrl?: string | URL }
const object = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const safeId = (v: unknown): v is string => typeof v === "string" && /^[a-z0-9][a-z0-9._-]*$/.test(v)
  && !["__proto__", "constructor", "prototype"].includes(v);

export function officialManifestPath(options: OfficialPluginOptions = {}): string {
  if (options.manifestPath) return resolve(options.manifestPath);
  const moduleDir = dirname(fileURLToPath(options.moduleUrl ?? import.meta.url));
  const main = /[/\\]lib$/.test(moduleDir) ? resolve(moduleDir, "../dist/main") : moduleDir;
  return join(main.replace(/([/\\])app\.asar([/\\]|$)/, "$1app.asar.unpacked$2"), "builtin", "builtin-plugins.json");
}
export function readOfficialPlugins(options: OfficialPluginOptions = {}): OfficialPlugin[] {
  const manifest = officialManifestPath(options);
  if (!existsSync(manifest)) return [];
  const root = dirname(dirname(manifest));
  const value: unknown = JSON.parse(readFileSync(manifest, "utf8"));
  if (!object(value) || value.schema !== 1 || !Array.isArray(value.plugins)) throw new Error("Invalid official plugin manifest");
  const ids = new Set<string>(), entries = new Set<string>(), names = new Map<string, string>();
  return value.plugins.map((item: unknown) => {
    if (!object(item) || !safeId(item.id) || ids.has(item.id) || typeof item.name !== "string" || !item.name.trim()
      || typeof item.version !== "string" || typeof item.defaultEnabled !== "boolean"
      || !object(item.resources) || !["extensions", "skills", "prompts", "themes"].every(k => Number.isSafeInteger((item.resources as Record<string, unknown>)[k]) && ((item.resources as Record<string, unknown>)[k] as number) >= 0)
      || (item.packageName !== undefined && (typeof item.packageName !== "string" || !item.packageName.trim()))
      || (item.aliases !== undefined && (!Array.isArray(item.aliases) || item.aliases.some(a => typeof a !== "string" || !a.trim())))) throw new Error("Invalid or duplicate official plugin");
    const id = item.id;
    const installedPath = resolve(root, "builtin", id);
    const checkedPath = (v: unknown): string => {
      if (typeof v !== "string" || !v || isAbsolute(v) || v.includes("\\") || v.split("/").some(p => p === ".." || p === "." || !p) || !v.startsWith(`builtin/${id}/`)) throw new Error("Unsafe official plugin path");
      const path = resolve(root, v);
      if (!pathIsInside(installedPath, path) || !pathIsInside(canonicalPluginPath(installedPath), canonicalPluginPath(path))
        || !pathIsInside(canonicalPluginPath(root), canonicalPluginPath(path))) throw new Error("Official plugin path escapes package");
      const key = canonicalPluginPath(path);
      if (entries.has(key)) throw new Error("Duplicate official plugin entry");
      entries.add(key);
      return path;
    };
    const extensionValues = item.extensions === undefined ? [item.entry] : item.extensions;
    if (!Array.isArray(extensionValues) || !extensionValues.length || !extensionValues.includes(item.entry)) throw new Error("Invalid official extensions");
    const extensions = extensionValues.map(checkedPath);
    ids.add(id);
    const aliases = item.aliases as string[] | undefined ?? [];
    for (const identity of [id, item.packageName, ...aliases].filter((v): v is string => typeof v === "string").map(normalizedPluginName)) {
      if (names.has(identity) && names.get(identity) !== id) throw new Error("Duplicate official plugin identity");
      names.set(identity, id);
    }
    return { id, name: item.name, packageName: item.packageName as string | undefined, version: item.version,
      entry: extensions[extensionValues.indexOf(item.entry)], extensions, installedPath, resources: item.resources as unknown as PluginResourceCounts,
      defaultEnabled: item.defaultEnabled, aliases };
  });
}
export function matchesOfficialPlugin(plugins: OfficialPlugin[], path: string, packageName?: string): boolean {
  const reserved = new Set(plugins.flatMap(p => [p.id, p.packageName, ...p.aliases].filter((v): v is string => !!v).map(normalizedPluginName)));
  return pluginIdentityNames(path, packageName).some(name => reserved.has(name));
}
export function readPluginSettings(path: string): Record<string, unknown> {
  if (!existsSync(path)) return {};
  const data: unknown = JSON.parse(readFileSync(path, "utf8").replace(/^\uFEFF/, ""));
  if (!object(data)) throw new Error("Invalid plugin settings");
  return data;
}
/** Use the SDK's settings.json lock, preserving fields not owned by plugins. */
export function mutatePluginSettings(path: string, update: (settings: Record<string, unknown>) => void): void {
  mkdirSync(dirname(path), { recursive: true });
  try { writeFileSync(path, "{}", { flag: "wx", mode: 0o600 }); }
  catch (e) { if ((e as NodeJS.ErrnoException).code !== "EEXIST") throw e; }
  const release = lockfile.lockSync(path, { realpath: false });
  try {
    const settings = readPluginSettings(path);
    update(settings);
    writeFileSync(path, JSON.stringify(settings, null, 2) + "\n", { mode: 0o600 });
  } finally { release(); }
}
export function officialPluginEnabled(plugin: OfficialPlugin, agentDir: string): boolean {
  const settings = readPluginSettings(join(agentDir, "settings.json"));
  const switches = settings.officialPlugins;
  if (switches !== undefined && !object(switches)) throw new Error("Invalid official plugin switches");
  const value = (switches as Record<string, unknown> | undefined)?.[plugin.id];
  if (value !== undefined && typeof value !== "boolean") throw new Error("Invalid official plugin switch");
  return typeof value === "boolean" ? value : plugin.defaultEnabled;
}
export function setOfficialPluginEnabled(agentDir: string, id: string, enabled: boolean, options: OfficialPluginOptions = {}): void {
  if (!readOfficialPlugins(options).some(plugin => plugin.id === id)) throw new Error("Official plugin not found");
  mutatePluginSettings(join(agentDir, "settings.json"), settings => {
    if (settings.officialPlugins !== undefined && !object(settings.officialPlugins)) throw new Error("Invalid official plugin switches");
    settings.officialPlugins = { ...(settings.officialPlugins as object ?? {}), [id]: enabled };
  });
}
export function officialPluginInfo(plugin: OfficialPlugin, agentDir: string): PluginPackageInfo {
  const disabled = !officialPluginEnabled(plugin, agentDir);
  const installed = plugin.extensions.every(path => existsSync(path) && statSync(path).isFile());
  return { kind: "official", officialId: plugin.id, displayName: plugin.name, source: `builtin:${plugin.id}`, scope: "global",
    canCheckForUpdates: false, filtered: false, disabled, installedPath: plugin.installedPath, packageName: plugin.packageName, version: plugin.version,
    counts: plugin.resources, resources: plugin.extensions.map(path => ({ kind: "extension", name: plugin.name, path, relativePath: path.slice(plugin.installedPath.length + 1) })),
    status: disabled ? "disabled" : installed ? "loaded" : "missing" };
}
export function removedExtensionPaths(cwd: string, agentDir: string, trusted: boolean, scope?: "global" | "project"): string[] {
  return [...(scope !== "project" ? [join(agentDir, "settings.json")] : []), ...(trusted && scope !== "global" ? [join(cwd, ".pi/settings.json")] : [])].flatMap(path => {
    const removed = readPluginSettings(path).removedLocalExtensions;
    if (removed === undefined) return [];
    if (!Array.isArray(removed) || removed.some(v => typeof v !== "string")) throw new Error("Invalid removed extension paths");
    return removed as string[];
  });
}
export function isRemovedExtension(path: string, removed: string[]): boolean {
  return removed.some(root => pathIsInside(resolve(root), resolve(path)) || pathIsInside(canonicalPluginPath(root), canonicalPluginPath(path)));
}
/** Only retire program-owned copies, never packages selected by name alone. */
export function migrateLegacyPluginDeclarations(cwd: string, agentDir: string, trusted: boolean, options: OfficialPluginOptions = {}): void {
  const main = dirname(dirname(officialManifestPath(options)));
  const ownedRoots = [join(main, "local-plugins"), resolve(main, "../../local-plugins")];
  let managed: Record<string, unknown> = {};
  try { const state = JSON.parse(readFileSync(join(agentDir, ".local-plugin-installation.json"), "utf8")); if (state.version === 1 && object(state.installed)) managed = state.installed; } catch { /* No old installer ownership record. */ }
  for (const [scope, base] of [["global", agentDir], ...(trusted ? [["project", join(cwd, ".pi")]] : [])]) {
    const path = join(base, "settings.json");
    if (!existsSync(path)) continue;
    const obsolete = (entry: unknown) => {
      const source = typeof entry === "string" ? entry : object(entry) ? entry.source : undefined;
      if (typeof source !== "string" || /^(npm:|git:|https?:|ssh:|builtin:)/.test(source)) return false;
      const target = resolve(base, source);
      return ["pi-shared-extensions", "pi-subagents"].some(name =>
        ownedRoots.some(root => target === join(root, name)) || (Object.hasOwn(managed, name) && target === join(agentDir, "local-plugins", name)));
    };
    const before = readPluginSettings(path);
    if (!Array.isArray(before.packages) || !before.packages.some(obsolete)) continue;
    mutatePluginSettings(path, settings => {
      if (Array.isArray(settings.packages)) settings.packages = settings.packages.filter(entry => !obsolete(entry));
      if (scope === "global") settings.pluginMigrationNotice = true;
    });
    if (scope === "project") mutatePluginSettings(join(agentDir, "settings.json"), settings => { settings.pluginMigrationNotice = true; });
  }
}
