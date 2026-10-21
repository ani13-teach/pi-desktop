import { existsSync, readFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { DefaultPackageManager, SettingsManager } from "@earendil-works/pi-coding-agent";
import type { DefaultResourceLoaderOptions } from "./subagent-core/desktop-host";
import { getProjectTrustStatus } from "./project-trust";
import { isBuiltInSubagentsEnabled } from "./subagent-settings";
import { readSubagentPluginManifest, SUBAGENT_PLUGIN_SELECT_EVENT } from "./subagent-plugin-manifest";
import { defaultSubagentPluginPath, type SubagentPluginPathOptions } from "./subagent-plugin-path";
import { isLegacySessionExtension } from "./session-extensions-builtin";
import { BUILTIN_AUTOMODE_NAME, isLegacyAutomodeExtension } from "./automode-builtin";
import { isOwnedSharedExtension } from "./shared-extension-package";

/** Exclude another installation BEFORE its extension factory can execute. */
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

/** Resolve without importing, then load only approved files and registered built-ins.
 * Keep the caller's noExtensions policy distinct from the SDK mode used to
 * prevent a second, unfiltered discovery pass.
 */
export async function filteredSubagentLoaderOptions(
  options: DefaultResourceLoaderOptions,
  settingsManager: SettingsManager,
  pluginOptions: SubagentPluginPathOptions = {},
): Promise<DefaultResourceLoaderOptions> {
  const trusted = getProjectTrustStatus(options.cwd, options.agentDir).trusted;
  // Resolve settings under the same trust decision as the SDK. In particular,
  // untrusted project settings must not enable/disable built-ins or packages.
  settingsManager.setProjectTrusted(trusted);
  await settingsManager.reload();
  const builtinExtensions = (options.extensionFactories ?? []).flatMap((extension) =>
    typeof extension !== "function" && extension.builtin === true ? [extension.name] : []);
  const hostNames = new Set((options.extensionFactories ?? []).flatMap(extension => typeof extension === "function" ? [] : [extension.name]));
  const ownsAutomode = (options.extensionFactories ?? []).some(extension => 
    typeof extension !== "function" && extension.name === BUILTIN_AUTOMODE_NAME);
  const ownsSubagents = (options.extensionFactories ?? []).some(extension =>
    typeof extension !== "function" && extension.name === "pi-subagents");
  // Keep the legacy SDK builtin switch as an execution-policy alias, not a factory.
  if (ownsSubagents && !builtinExtensions.includes("pi-subagents")) builtinExtensions.push("pi-subagents");
  const manager = new DefaultPackageManager({
    cwd: options.cwd, agentDir: options.agentDir, settingsManager, builtinExtensions,
  });
  const disabledBuiltins = new Set(options.disabledBuiltinExtensions ?? []);
  const isBuiltinPath = (path: string) => path.startsWith("builtin:");
  const resolved = options.noExtensions && !ownsSubagents
    ? [] : (await manager.resolve(async () => "skip")).extensions;
  const discovered = options.noExtensions
    ? resolved.filter(entry => ownsSubagents && readSubagentPluginManifest(entry.path))
    : resolved;
  const explicit = options.additionalExtensionPaths?.length
    ? (await manager.resolveExtensionSources(options.additionalExtensionPaths, { temporary: true })).extensions
    : [];
  const insideProject = (path: string) => {
    const local = relative(options.cwd, resolve(path));
    return local === "" || (!local.startsWith("..") && !isAbsolute(local));
  };
  // Built-in IDs are not filesystem paths. Explicit file paths are labelled
  // "temporary" by the SDK, so inspect their original source when gating trust.
  const safeExplicit = trusted ? explicit : explicit.filter((entry) =>
    isBuiltinPath(entry.path) ||
    ![entry.path, entry.metadata.source, entry.metadata.baseDir].some((path) => path && insideProject(path)));
  const candidates = [...safeExplicit, ...discovered].filter((entry) => entry.enabled
    && (!options.noExtensions || safeExplicit.includes(entry) || Boolean(readSubagentPluginManifest(entry.path)))
    && (isBuiltinPath(entry.path) || entry.metadata.scope !== "project" || trusted));
  // Todo historically activates only for configured users. A selected shared entry
  // provides the same factory directly; do not run a second inline copy or discard both.
  const sharedTodo = candidates.some(entry => isOwnedSharedExtension(entry.path, new Set(["pi-desktop-rpiv-todo"])));
  const extensionFactories = sharedTodo ? options.extensionFactories?.filter(extension =>
    typeof extension === "function" || extension.name !== "pi-desktop-rpiv-todo") : options.extensionFactories;
  if (sharedTodo) hostNames.delete("pi-desktop-rpiv-todo");
  const approved = candidates.filter((entry) => entry.enabled
    && !(ownsAutomode && isLegacyAutomodeExtension(entry.path))
    && !isLegacySessionExtension(entry.path, builtinExtensions)
    && !isOwnedSharedExtension(entry.path, hostNames)
    && (!options.noExtensions || safeExplicit.includes(entry) || Boolean(readSubagentPluginManifest(entry.path)))
    && (isBuiltinPath(entry.path)
      ? !disabledBuiltins.has(entry.path.slice("builtin:".length))
      : (entry.metadata.scope !== "project" || trusted)));
  const providers = [...new Map(approved.filter(entry => readSubagentPluginManifest(entry.path))
    .map(entry => [resolve(entry.path), entry])).values()];
  const executionEnabled = ownsSubagents && isBuiltInSubagentsEnabled()
    && !disabledBuiltins.has("pi-subagents")
    && !resolved.some(entry => entry.path === "builtin:pi-subagents" && !entry.enabled);
  const selected = executionEnabled ? providers : [];
  if (selected.length > 1) throw new Error("Only one subagent execution plugin may be enabled");
  const defaultEntry = executionEnabled && selected.length === 0 ? defaultSubagentPluginPath(pluginOptions) : undefined;
  if (defaultEntry && !resolved.some(entry => resolve(entry.path) === defaultEntry && !entry.enabled)) {
    // Ask the SDK to apply its own !glob / +exact / -exact file semantics.
    // Package-filter exclusions are already retained in `resolved`, including
    // extensions: [] and autoload:false project deltas. No settings are saved.
    const global = settingsManager.getGlobalSettings();
    const project = settingsManager.getProjectSettings();
    const probeSettings = SettingsManager.inMemory({ ...global, extensions: [defaultEntry, ...(global.extensions ?? [])] });
    const probe = new DefaultPackageManager({ cwd: options.cwd, agentDir: options.agentDir, settingsManager: probeSettings });
    const candidate = (await probe.resolve(async () => "skip")).extensions.find(entry => entry.path === defaultEntry);
    let projectEnabled = true;
    if (trusted && project.extensions?.length) {
      const projectProbeSettings = SettingsManager.inMemory({ extensions: [defaultEntry, ...project.extensions] });
      const projectProbe = new DefaultPackageManager({ cwd: options.cwd, agentDir: join(options.cwd, ".pi"), settingsManager: projectProbeSettings });
      projectEnabled = (await projectProbe.resolve(async () => "skip")).extensions.find(entry => entry.path === defaultEntry)?.enabled ?? true;
    }
    if (candidate?.enabled && projectEnabled) {
      approved.push(candidate);
      selected.push(candidate);
    }
  }
  if (selected.some(entry => readSubagentPluginManifest(entry.path)?.protocolVersion !== 1)) {
    throw new Error("Unsupported subagent plugin protocol version");
  }
  options.eventBus?.emit(SUBAGENT_PLUGIN_SELECT_EVENT, { path: selected[0]?.path });
  const paths = approved.filter(entry => {
    const provider = readSubagentPluginManifest(entry.path);
    return provider ? selected.some(candidate => candidate.path === entry.path)
      : entry.path !== "builtin:pi-subagents" && !isSubagentsSource(entry.path, entry.metadata.source);
  });
  return { ...options, extensionFactories, noExtensions: true, additionalExtensionPaths: [...new Set(paths.map((entry) => entry.path))] };
}
