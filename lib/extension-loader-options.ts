import { existsSync, readFileSync, realpathSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { createEventBus, DefaultPackageManager, SettingsManager, type EventBus } from "@earendil-works/pi-coding-agent";
import type { DefaultResourceLoaderOptions } from "./subagent-core/desktop-host";
import { getProjectTrustStatus } from "./project-trust";
import { desktopResourceHome, isDesktopResourcePath } from "./desktop-resource-paths";
import { canonicalPluginPath, pathIsInside } from "./plugin-classification";
import { readSubagentPluginManifest, SUBAGENT_PLUGIN_SELECT_EVENT } from "./subagent-plugin-manifest";
import { readOfficialPlugins, officialPluginEnabled, matchesOfficialPlugin, removedExtensionPaths, isRemovedExtension, migrateLegacyPluginDeclarations, type OfficialPluginOptions } from "./official-plugins";

type AdditionalResources = { skills: string[]; prompts: string[]; themes: string[] };
const resourcePathsByExtensions = new WeakMap<string[], AdditionalResources>();
export function filteredAdditionalResources(paths: string[]): AdditionalResources | undefined { return resourcePathsByExtensions.get(paths); }

const sessionContextHandlers = new WeakMap<EventBus, () => void>();

/** Recognize obsolete, undeclared subagent packages before importing them. */
export function isSubagentsSource(path: string, source = ""): boolean {
  if (/(?:^|[/\\])pi-subagents(?:[/\\]|$)/i.test(path) || /(?:^|[/@])pi-subagents(?:@|$)/i.test(source.replace(/^npm:/, ""))) return true;
  let dir = dirname(path);
  while (dir !== dirname(dir)) {
    const manifest = join(dir, "package.json");
    if (existsSync(manifest)) {
      try {
        const pkg = JSON.parse(readFileSync(manifest, "utf8"));
        return typeof pkg.name === "string" && pkg.name.split("/").at(-1) === "pi-subagents";
      } catch { return false; }
    }
    dir = dirname(dir);
  }
  return false;
}

/** Resolve package and extension filters before importing any ordinary plugin. */
export async function filteredSubagentLoaderOptions(
  options: DefaultResourceLoaderOptions,
  settingsManager: SettingsManager,
  officialOptions: OfficialPluginOptions = {},
): Promise<DefaultResourceLoaderOptions> {
  const eventBus = options.eventBus ?? createEventBus();
  sessionContextHandlers.get(eventBus)?.();
  sessionContextHandlers.set(eventBus, eventBus.on("pi-desktop:session-context", data => {
    const query = data as { cwd?: string; agentDir?: string; desktop?: boolean; settingsManager?: SettingsManager };
    if (query && typeof query === "object") {
      query.cwd ??= options.cwd;
      query.agentDir = options.agentDir;
      query.settingsManager = settingsManager;
      query.desktop = true;
    }
  }));
  const trusted = getProjectTrustStatus(options.cwd, options.agentDir).trusted;
  const official = readOfficialPlugins(officialOptions);
  migrateLegacyPluginDeclarations(options.cwd, options.agentDir, trusted, officialOptions);
  const removedByScope = { global: removedExtensionPaths(options.cwd, options.agentDir, trusted, "global"), project: removedExtensionPaths(options.cwd, options.agentDir, trusted, "project") };
  settingsManager.setProjectTrusted(trusted);
  await settingsManager.reload();
  const manager = new DefaultPackageManager({ cwd: options.cwd, agentDir: options.agentDir, settingsManager });
  const resolved = await manager.resolve(async () => "skip");
  for (const kind of ["extensions", "skills", "prompts", "themes"] as const) {
    resolved[kind] = resolved[kind].filter(entry => isDesktopResourcePath(entry.path));
  }
  const shadowedRoots = manager.listConfiguredPackages().flatMap(pkg =>
    pkg.installedPath && matchesOfficialPlugin(official, pkg.installedPath) ? [canonicalPluginPath(pkg.installedPath)] : []);
  const shadowed = (path: string, baseDir?: string) => matchesOfficialPlugin(official, path)
    || (!!baseDir && matchesOfficialPlugin(official, baseDir))
    || shadowedRoots.some(root => pathIsInside(root, canonicalPluginPath(path)));
  const global = settingsManager.getGlobalSettings();
  const project = trusted ? settingsManager.getProjectSettings() : {};
  const probeGlobal: ReturnType<SettingsManager["getGlobalSettings"]> = { packages: [] };
  const probeProject: ReturnType<SettingsManager["getProjectSettings"]> = { packages: [] };
  for (const kind of ["extensions", "skills", "prompts", "themes"] as const) {
    probeGlobal[kind] = [...resolved[kind].map(entry => entry.path), ...(global[kind] ?? []).filter(path => /^[!+-]/.test(path))];
    probeProject[kind] = (project[kind] ?? []).filter(path => /^[!+-]/.test(path));
  }
  // Apply top-level exclusions to package resources without widening package filters.
  const overrides = await new DefaultPackageManager({
    cwd: options.cwd, agentDir: options.agentDir,
    settingsManager: SettingsManager.fromStorage({ withLock(scope, fn) {
      fn(JSON.stringify(scope === "global" ? probeGlobal : probeProject));
    } }, { projectTrusted: trusted }),
  }).resolve(async () => "skip");
  for (const kind of ["extensions", "skills", "prompts", "themes"] as const) {
    const disabled = new Set(overrides[kind].filter(entry => !entry.enabled).map(entry => entry.path));
    resolved[kind] = resolved[kind].map(entry => ({ ...entry, enabled: entry.enabled && !disabled.has(entry.path) }));
  }
  const explicit = options.additionalExtensionPaths?.length
    ? (await manager.resolveExtensionSources(options.additionalExtensionPaths, { temporary: true })).extensions
    : [];
  const insideProject = (path: string) => {
    const local = relative(options.cwd, resolve(path));
    return local === "" || (!local.startsWith("..") && !isAbsolute(local));
  };
  const safeExplicit = trusted ? explicit : explicit.filter(entry =>
    ![entry.path, entry.metadata.source, entry.metadata.baseDir].some(path => path && insideProject(path)));
  const officialEntries = official.filter(plugin => officialPluginEnabled(plugin, options.agentDir))
    .flatMap(plugin => plugin.extensions.filter(path => !options.noExtensions || safeExplicit.some(entry => entry.path === path))
      .map(path => ({ path, enabled: true, metadata: { source: `builtin:${plugin.id}`, scope: "user", origin: "package", baseDir: plugin.installedPath } })));
  const approved = [...officialEntries, ...[...safeExplicit, ...(options.noExtensions ? [] : resolved.extensions)]
    .filter(entry => entry.enabled && !entry.path.startsWith("builtin:")
      && !shadowed(entry.path, entry.metadata.baseDir) && !isRemovedExtension(entry.path, removedByScope[entry.metadata.scope === "project" ? "project" : "global"])
      && (entry.metadata.scope !== "project" || trusted))];
  const canonical = (path: string) => { try { return realpathSync(path); } catch { return resolve(path); } };
  let unique = [...new Map(approved.map(entry => [canonical(entry.path), entry])).values()];
  // Desktop/subagent overrides select by path. Project that policy over inert
  // declarations too, so excluded factories never execute during SDK loading.
  if (options.extensionsOverride) {
    type Projection = Parameters<NonNullable<typeof options.extensionsOverride>>[0];
    const projection = { extensions: unique.map(entry => ({ path: entry.path, resolvedPath: entry.path,
      sourceInfo: entry.metadata, handlers: new Map(), tools: new Map(), commands: new Map(), flags: new Map(), shortcuts: new Map(), messageRenderers: new Map(),
    })), errors: [] } as unknown as Projection;
    const allowed = new Set(options.extensionsOverride(projection).extensions.map(entry => canonical(entry.path)));
    unique = unique.filter(entry => allowed.has(canonical(entry.path)));
  }
  const selected = unique.filter(entry => readSubagentPluginManifest(entry.path));
  if (selected.length > 1) throw new Error("Only one subagent execution plugin may be enabled");
  if (selected.some(entry => readSubagentPluginManifest(entry.path)?.protocolVersion !== 1)) {
    throw new Error("Unsupported subagent plugin protocol version");
  }
  eventBus.emit(SUBAGENT_PLUGIN_SELECT_EVENT, { path: selected[0]?.path });
  const paths = unique;
  const resources = (kind: "skills" | "prompts" | "themes") => resolved[kind]
    .filter(entry => entry.enabled && !shadowed(entry.path, entry.metadata.baseDir) && (entry.metadata.scope !== "project" || trusted))
    .map(entry => entry.path);
  const explicitResources = (paths: string[]) => paths.filter(path =>
    !shadowed(path) && (trusted || !insideProject(path)));
  const additionalExtensionPaths = paths.map(entry => entry.path);
  const additional = {
    skills: [...new Set([...explicitResources(options.additionalSkillPaths ?? []), ...(options.noSkills ? [] : [...resources("skills"), ...(process.env.PI_DESKTOP_DATA_ROOT && existsSync(join(desktopResourceHome(), ".agents", "skills")) ? [join(desktopResourceHome(), ".agents", "skills")] : [])])])],
    prompts: [...new Set([...explicitResources(options.additionalPromptTemplatePaths ?? []), ...(options.noPromptTemplates ? [] : resources("prompts"))])],
    themes: [...new Set([...explicitResources(options.additionalThemePaths ?? []), ...(options.noThemes ? [] : resources("themes"))])],
  };
  resourcePathsByExtensions.set(additionalExtensionPaths, additional);
  return { ...options, eventBus, noExtensions: true, noSkills: true, noPromptTemplates: true, noThemes: true, additionalExtensionPaths,
    additionalSkillPaths: additional.skills, additionalPromptTemplatePaths: additional.prompts, additionalThemePaths: additional.themes,
  };
}
