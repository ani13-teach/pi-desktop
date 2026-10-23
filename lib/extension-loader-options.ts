import { existsSync, readFileSync, realpathSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { createEventBus, DefaultPackageManager, SettingsManager, type EventBus } from "@earendil-works/pi-coding-agent";
import type { DefaultResourceLoaderOptions } from "./subagent-core/desktop-host";
import { getProjectTrustStatus } from "./project-trust";
import { readLocalPluginCatalog } from "./local-plugin-catalog";
import { ensureLocalPluginInstallation } from "./local-plugin-installation";
import { readSubagentPluginManifest, SUBAGENT_PLUGIN_SELECT_EVENT } from "./subagent-plugin-manifest";
import type { SubagentPluginPathOptions } from "./subagent-plugin-path";
import { BUILTIN_AUTOMODE_NAME, isLegacyAutomodeExtension } from "./automode-builtin";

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
  pluginOptions: SubagentPluginPathOptions = {},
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
  settingsManager.setProjectTrusted(trusted);
  await ensureLocalPluginInstallation({ agentDir: options.agentDir, programRoot: pluginOptions.programRoot, moduleUrl: pluginOptions.moduleUrl });
  await settingsManager.reload();
  const catalog = await readLocalPluginCatalog({
    cwd: options.cwd, agentDir: options.agentDir,
    moduleUrl: pluginOptions.moduleUrl, programRoot: pluginOptions.programRoot,
  }, settingsManager);
  const manager = new DefaultPackageManager({
    cwd: options.cwd, agentDir: options.agentDir, settingsManager: catalog.settingsManager,
  });
  const explicit = options.additionalExtensionPaths?.length
    ? (await manager.resolveExtensionSources(options.additionalExtensionPaths.filter(path => catalog.isSafePath(path)), { temporary: true })).extensions
    : [];
  const insideProject = (path: string) => {
    const local = relative(options.cwd, resolve(path));
    return local === "" || (!local.startsWith("..") && !isAbsolute(local));
  };
  const safeExplicit = trusted ? explicit : explicit.filter(entry =>
    ![entry.path, entry.metadata.source, entry.metadata.baseDir].some(path => path && insideProject(path)));
  const ownsAutomode = (options.extensionFactories ?? []).some(extension =>
    typeof extension !== "function" && extension.name === BUILTIN_AUTOMODE_NAME);
  const approved = [...safeExplicit, ...(options.noExtensions ? [] : catalog.resolved.extensions)]
    .filter(entry => entry.enabled && !entry.path.startsWith("builtin:")
      && catalog.isSafePath(entry.path)
      && !(ownsAutomode && isLegacyAutomodeExtension(entry.path))
      && (entry.metadata.scope !== "project" || trusted));
  const canonical = (path: string) => { try { return realpathSync(path); } catch { return resolve(path); } };
  const unique = [...new Map(approved.map(entry => [canonical(entry.path), entry])).values()];
  const selected = unique.filter(entry => readSubagentPluginManifest(entry.path));
  if (selected.length > 1) throw new Error("Only one subagent execution plugin may be enabled");
  if (selected.some(entry => readSubagentPluginManifest(entry.path)?.protocolVersion !== 1)) {
    throw new Error("Unsupported subagent plugin protocol version");
  }
  eventBus.emit(SUBAGENT_PLUGIN_SELECT_EVENT, { path: selected[0]?.path });
  const paths = unique;
  const resources = (kind: "skills" | "prompts" | "themes") => catalog.resolved[kind]
    .filter(entry => entry.enabled && catalog.isSafePath(entry.path) && (entry.metadata.scope !== "project" || trusted))
    .map(entry => entry.path);
  const explicitResources = (paths: string[]) => paths.filter(path =>
    catalog.isSafePath(resolve(options.cwd, path)) && (trusted || !insideProject(path)));
  const additionalExtensionPaths = paths.map(entry => entry.path);
  const additional = {
    skills: [...new Set([...explicitResources(options.additionalSkillPaths ?? []), ...(options.noSkills ? [] : resources("skills"))])],
    prompts: [...new Set([...explicitResources(options.additionalPromptTemplatePaths ?? []), ...(options.noPromptTemplates ? [] : resources("prompts"))])],
    themes: [...new Set([...explicitResources(options.additionalThemePaths ?? []), ...(options.noThemes ? [] : resources("themes"))])],
  };
  resourcePathsByExtensions.set(additionalExtensionPaths, additional);
  return { ...options, eventBus, noExtensions: true, noSkills: true, noPromptTemplates: true, noThemes: true, additionalExtensionPaths,
    additionalSkillPaths: additional.skills, additionalPromptTemplatePaths: additional.prompts, additionalThemePaths: additional.themes,
  };
}
