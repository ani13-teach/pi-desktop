import { NextResponse } from "next/server";
import { existsSync, readFileSync, statSync } from "fs";
import { basename, dirname, extname, join, relative, resolve } from "path";
import { classifyPlugin, canonicalPluginPath, pathIsInside, managedNpmSource } from "@/lib/plugin-classification";
import { readOfficialPlugins, officialPluginInfo, matchesOfficialPlugin, setOfficialPluginEnabled, mutatePluginSettings, readPluginSettings, removedExtensionPaths, isRemovedExtension, migrateLegacyPluginDeclarations, type OfficialPluginOptions } from "@/lib/official-plugins";
import {
  DefaultPackageManager,
  getAgentDir,
  SettingsManager,
  type PackageSource,
  type ResolvedPaths,
  type ResolvedResource,
} from "@earendil-works/pi-coding-agent";
import { getAllowedFileRoots, isExistingFilePathAllowed } from "@/lib/file-access";
import { hasJsonContentType, isApiRequestAllowed } from "@/lib/request-security";
import { getProjectTrustStatus } from "@/lib/project-trust";
import { isPluginSourceCheckable } from "@/lib/plugin-updates";
import type {
  PluginDiagnostic,
  PluginPackageInfo,
  PluginResourceCounts,
  PluginResourceInfo,
  PluginResourceKind,
  PluginScope,
  PluginStandaloneExtensionInfo,
  PluginsResponse,
} from "@/lib/api-types";

export const dynamic = "force-dynamic";

type PluginAction = "install" | "remove" | "update" | "disable" | "enable" | "official-enable" | "official-disable" | "remove-extension" | "restore-extension" | "dismiss-migration";

function emptyCounts(): PluginResourceCounts {
  return { extensions: 0, skills: 0, prompts: 0, themes: 0 };
}

function toPluginScope(scope: string): PluginScope {
  return scope === "project" ? "project" : "global";
}

function keyFor(source: string, scope: PluginScope): string {
  return `${scope}\0${source}`;
}

function getPackageSource(entry: PackageSource): string {
  return typeof entry === "string" ? entry : entry.source;
}

function isDisabledPackage(entry: PackageSource): boolean {
  if (typeof entry === "string") return false;
  return (
    Array.isArray(entry.extensions) && entry.extensions.length === 0 &&
    Array.isArray(entry.skills) && entry.skills.length === 0 &&
    Array.isArray(entry.prompts) && entry.prompts.length === 0 &&
    Array.isArray(entry.themes) && entry.themes.length === 0
  );
}

function getDisabledPackages(settingsManager: SettingsManager): Map<string, boolean> {
  const disabled = new Map<string, boolean>();
  for (const entry of settingsManager.getGlobalSettings().packages ?? []) {
    disabled.set(keyFor(getPackageSource(entry), "global"), isDisabledPackage(entry));
  }
  for (const entry of settingsManager.getProjectSettings().packages ?? []) {
    disabled.set(keyFor(getPackageSource(entry), "project"), isDisabledPackage(entry));
  }
  return disabled;
}

function setPackageDisabled(
  settingsManager: SettingsManager,
  source: string,
  scope: PluginScope,
  disabled: boolean,
): boolean {
  const current = scope === "project"
    ? settingsManager.getProjectSettings().packages ?? []
    : settingsManager.getGlobalSettings().packages ?? [];
  let changed = false;
  const next = current.map((entry): PackageSource => {
    if (getPackageSource(entry) !== source) return entry;
    changed = true;
    if (disabled) {
      return {
        ...(typeof entry === "string" ? { source: entry } : entry),
        extensions: [],
        skills: [],
        prompts: [],
        themes: [],
      };
    }
    return getPackageSource(entry);
  });
  if (!changed) return false;
  if (scope === "project") settingsManager.setProjectPackages(next);
  else settingsManager.setPackages(next);
  return true;
}

function addCount(counts: PluginResourceCounts, kind: keyof PluginResourceCounts): void {
  counts[kind] += 1;
}

function getResourceName(path: string, kind: PluginResourceKind): string {
  const file = basename(path);
  const ext = extname(file);
  if (kind === "skill" && file.toLowerCase() === "skill.md") return basename(dirname(path));
  if ((kind === "extension" || kind === "theme" || kind === "prompt") && ext) {
    if (kind === "extension" && /^index\.(ts|js)$/.test(file)) return basename(dirname(path));
    return file.slice(0, -ext.length);
  }
  return file;
}

function getRelativePath(resource: ResolvedResource): string {
  const baseDir = resource.metadata.baseDir;
  if (!baseDir) return resource.path;
  const rel = relative(baseDir, resource.path);
  return rel && !rel.startsWith("..") ? rel : resource.path;
}

function toResourceInfo(resource: ResolvedResource, kind: PluginResourceKind): PluginResourceInfo {
  return {
    kind,
    name: getResourceName(resource.path, kind),
    path: resource.path,
    relativePath: getRelativePath(resource),
  };
}

function getConfiguredVersion(source: string): string | undefined {
  const npmSpec = source.startsWith("npm:") ? source.slice(4) : undefined;
  if (npmSpec) {
    const lastAt = npmSpec.lastIndexOf("@");
    const packageNameEnd = npmSpec.startsWith("@") ? npmSpec.indexOf("/", 1) : 0;
    if (lastAt > packageNameEnd) return npmSpec.slice(lastAt + 1) || undefined;
    return undefined;
  }

  if (source.startsWith("git:") || /^[a-z]+:\/\//.test(source)) {
    const lastAt = source.lastIndexOf("@");
    const lastSlash = source.lastIndexOf("/");
    const lastColon = source.lastIndexOf(":");
    if (lastAt > Math.max(lastSlash, lastColon)) return source.slice(lastAt + 1) || undefined;
  }
  return undefined;
}

function readPackageMetadata(installedPath?: string): { packageName?: string; version?: string } {
  if (!installedPath) return {};
  try {
    const stats = statSync(installedPath);
    const packageJsonPath = stats.isDirectory()
      ? join(installedPath, "package.json")
      : join(dirname(installedPath), "package.json");
    if (!existsSync(packageJsonPath)) return {};
    const parsed = JSON.parse(readFileSync(packageJsonPath, "utf8")) as {
      name?: unknown;
      version?: unknown;
    };
    return {
      packageName: typeof parsed.name === "string" ? parsed.name : undefined,
      version: typeof parsed.version === "string" ? parsed.version : undefined,
    };
  } catch {
    return {};
  }
}

function collectResource(
  resource: ResolvedResource,
  kind: keyof PluginResourceCounts,
  countsByPackage: Map<string, PluginResourceCounts>,
  resourcesByPackage: Map<string, PluginResourceInfo[]>,
  totals: PluginResourceCounts,
): void {
  if (!resource.enabled || resource.metadata.origin !== "package") return;
  const source = resource.metadata.source;
  const scope = toPluginScope(resource.metadata.scope);
  const key = keyFor(source, scope);
  const counts = countsByPackage.get(key) ?? emptyCounts();
  addCount(counts, kind);
  addCount(totals, kind);
  countsByPackage.set(key, counts);
  const resources = resourcesByPackage.get(key) ?? [];
  const resourceKind = kind === "extensions"
    ? "extension"
    : kind === "skills"
      ? "skill"
      : kind === "prompts"
        ? "prompt"
        : "theme";
  resources.push(toResourceInfo(resource, resourceKind));
  resourcesByPackage.set(key, resources);
}

function collectResources(paths: ResolvedPaths): {
  countsByPackage: Map<string, PluginResourceCounts>;
  resourcesByPackage: Map<string, PluginResourceInfo[]>;
  standaloneExtensions: PluginStandaloneExtensionInfo[];
  totals: PluginResourceCounts;
} {
  const countsByPackage = new Map<string, PluginResourceCounts>();
  const resourcesByPackage = new Map<string, PluginResourceInfo[]>();
  const totals = emptyCounts();
  for (const resource of paths.extensions) collectResource(resource, "extensions", countsByPackage, resourcesByPackage, totals);
  for (const resource of paths.skills) collectResource(resource, "skills", countsByPackage, resourcesByPackage, totals);
  for (const resource of paths.prompts) collectResource(resource, "prompts", countsByPackage, resourcesByPackage, totals);
  for (const resource of paths.themes) collectResource(resource, "themes", countsByPackage, resourcesByPackage, totals);
  const standaloneExtensions = paths.extensions
    .filter((resource) => resource.metadata.origin === "top-level")
    .map((resource): PluginStandaloneExtensionInfo => ({
      ...toResourceInfo(resource, "extension"),
      kind: "extension",
      scope: toPluginScope(resource.metadata.scope),
      enabled: resource.enabled,
    }));
  totals.extensions += standaloneExtensions.filter((extension) => extension.enabled).length;
  return { countsByPackage, resourcesByPackage, standaloneExtensions, totals };
}

export async function readPlugins(cwd: string, officialOptions: OfficialPluginOptions = {}): Promise<PluginsResponse> {
  const agentDir = getAgentDir();
  const projectTrust = getProjectTrustStatus(cwd, agentDir);
  const official = readOfficialPlugins(officialOptions);
  const diagnostics: PluginDiagnostic[] = [];
  const attempt = <T,>(fn: () => T, fallback: T): T => {
    try { return fn(); } catch (error) { diagnostics.push({ type: "error", message: error instanceof Error ? error.message : String(error) }); return fallback; }
  };
  attempt(() => migrateLegacyPluginDeclarations(cwd, agentDir, projectTrust.trusted, officialOptions), undefined);
  const removedByScope = { global: attempt(() => removedExtensionPaths(cwd, agentDir, projectTrust.trusted, "global"), []), project: attempt(() => removedExtensionPaths(cwd, agentDir, projectTrust.trusted, "project"), []) };
  const settingsManager = SettingsManager.create(cwd, agentDir, {
    projectTrusted: projectTrust.trusted,
  });
  const packageManager = new DefaultPackageManager({
    cwd,
    agentDir,
    settingsManager,
  });

  let countsByPackage = new Map<string, PluginResourceCounts>();
  let resourcesByPackage = new Map<string, PluginResourceInfo[]>();
  let standaloneExtensions: PluginStandaloneExtensionInfo[] = [];
  let totals = emptyCounts();
  const disabledByPackage = getDisabledPackages(settingsManager);

  try {
    const resolved = await packageManager.resolve(async (source) => {
      diagnostics.push({
        type: "warning",
        source,
        message: "Package is configured but not installed yet.",
      });
      return "skip";
    });
    for (const kind of ["extensions", "skills", "prompts", "themes"] as const) {
      resolved[kind] = resolved[kind].filter(resource => {
        const shadowed = matchesOfficialPlugin(official, resource.metadata.baseDir ?? resource.path) || matchesOfficialPlugin(official, resource.path);
        if (shadowed && resource.metadata.origin === "top-level") diagnostics.push({ type: "warning", path: resource.path, message: "User copy is shadowed by an official plugin." });
        return !shadowed && !isRemovedExtension(resource.path, removedByScope[toPluginScope(resource.metadata.scope)]);
      });
    }
    ({ countsByPackage, resourcesByPackage, standaloneExtensions, totals } = collectResources(resolved));
  } catch (error) {
    diagnostics.push({
      type: "error",
      message: error instanceof Error ? error.message : String(error),
    });
  }

  const npmRoots = [join(agentDir, "npm"), ...(projectTrust.trusted ? [join(cwd, ".pi", "npm")] : [])];
  const packages: PluginPackageInfo[] = packageManager.listConfiguredPackages().filter(pkg => {
    if (!pkg.installedPath || !matchesOfficialPlugin(official, pkg.installedPath)) return true;
    diagnostics.push({ type: "warning", source: pkg.source, path: pkg.installedPath, message: "User copy is shadowed by an official plugin." });
    return false;
  }).map((pkg) => {
    const scope = toPluginScope(pkg.scope);
    const key = keyFor(pkg.source, scope);
    const disabled = disabledByPackage.get(key) ?? false;
    const counts = countsByPackage.get(key) ?? emptyCounts();
    const resources = resourcesByPackage.get(key) ?? [];
    const resourceCount = counts.extensions + counts.skills + counts.prompts + counts.themes;
    const packageMetadata = readPackageMetadata(pkg.installedPath);
    if (!pkg.installedPath) {
      diagnostics.push({
        type: "warning",
        source: pkg.source,
        message: "Configured package path was not found.",
      });
    }
    const npmRoot = scope === "global" ? join(agentDir, "npm") : join(cwd, ".pi", "npm");
    const kind = classifyPlugin(pkg.installedPath, [npmRoot]);
    const npmSource = managedNpmSource(pkg.installedPath, npmRoot, pkg.source);
    return {
      kind,
      source: pkg.source,
      scope,
      canCheckForUpdates: !!npmSource && isPluginSourceCheckable(pkg.source, kind, npmSource),
      filtered: pkg.filtered,
      disabled,
      installedPath: pkg.installedPath,
      packageName: packageMetadata.packageName,
      version: packageMetadata.version,
      configuredVersion: getConfiguredVersion(pkg.source),
      counts,
      resources,
      status: disabled ? "disabled" : resourceCount > 0 ? "loaded" : pkg.installedPath ? "installed" : "missing",
    } satisfies PluginPackageInfo;
  });

  const officialPackages = attempt(() => official.map(plugin => officialPluginInfo(plugin, agentDir)), []);
  for (const pkg of officialPackages.filter(pkg => pkg.status === "loaded")) {
    for (const kind of ["extensions", "skills", "prompts", "themes"] as const) totals[kind] += pkg.counts[kind];
  }
  return {
    ...(attempt(() => readPluginSettings(join(agentDir, "settings.json")), {}).pluginMigrationNotice === true
      ? { migrationNotice: "Obsolete desktop plugin declarations were removed. Files were preserved." } : {}),
    npmRoots,
    packages: [...officialPackages, ...packages],
    standaloneExtensions,
    totals,
    diagnostics,
    projectResourcesLoaded: projectTrust.trusted,
  };
}

function readScope(scope: unknown): PluginScope {
  return scope === "project" ? "project" : "global";
}

export async function GET(req: Request) {
  const { searchParams } = new URL(req.url);
  const cwd = searchParams.get("cwd");
  if (!cwd) return NextResponse.json({ error: "cwd required" }, { status: 400 });

  try {
    const allowedRoots = await getAllowedFileRoots();
    if (!isExistingFilePathAllowed(cwd, allowedRoots)) {
      return NextResponse.json({ error: "Access denied" }, { status: 403 });
    }
    return NextResponse.json(await readPlugins(cwd));
  } catch (error) {
    return NextResponse.json({ error: String(error) }, { status: 500 });
  }
}

// POST /api/plugins body: { action, source?, scope?, cwd }
export async function POST(req: Request) { return mutatePlugins(req); }

export async function mutatePlugins(req: Request, officialOptions: OfficialPluginOptions = {}) {
  if (!isApiRequestAllowed(req)) {
    return NextResponse.json({ error: "Untrusted API request" }, { status: 403 });
  }
  if (!hasJsonContentType(req)) {
    return NextResponse.json({ error: "Content-Type must be application/json" }, { status: 415 });
  }

  try {
    const body = await req.json() as {
      action?: PluginAction;
      source?: string;
      scope?: PluginScope;
      cwd?: string;
    };
    if (!body.cwd) return NextResponse.json({ error: "cwd required" }, { status: 400 });
    if (!body.action) return NextResponse.json({ error: "action required" }, { status: 400 });
    const allowedRoots = await getAllowedFileRoots();
    if (!isExistingFilePathAllowed(body.cwd, allowedRoots)) {
      return NextResponse.json({ error: "Access denied" }, { status: 403 });
    }

    const agentDir = getAgentDir();
    const projectTrust = getProjectTrustStatus(body.cwd, agentDir);
    const settingsManager = SettingsManager.create(body.cwd, agentDir, {
      projectTrusted: projectTrust.trusted,
    });
    const scope = readScope(body.scope);
    if (scope === "project" && !projectTrust.trusted) {
      return NextResponse.json(
        { error: "Project resources must be trusted before modifying project plugins" },
        { status: 403 },
      );
    }
    const packageManager = new DefaultPackageManager({
      cwd: body.cwd,
      agentDir,
      settingsManager,
    });
    const source = body.source?.trim();
    if (source && /^[!+-]builtin:/.test(source)) return NextResponse.json({ error: "Unsupported plugin source" }, { status: 400 });
    const local = scope === "project";
    const official = readOfficialPlugins(officialOptions);
    const refresh = () => readPlugins(body.cwd!, officialOptions);
    if (body.action === "dismiss-migration") {
      mutatePluginSettings(join(agentDir, "settings.json"), settings => { delete settings.pluginMigrationNotice; });
      return NextResponse.json(await refresh());
    }
    if (source?.startsWith("builtin:") || body.action === "official-enable" || body.action === "official-disable") {
      const id = source?.replace(/^builtin:/, "");
      if (!id || !official.some(plugin => plugin.id === id) || scope !== "global") return NextResponse.json({ error: "Official plugin not found" }, { status: 400 });
      if (!["enable", "disable", "official-enable", "official-disable"].includes(body.action)) return NextResponse.json({ error: "Official plugins cannot be removed or updated" }, { status: 400 });
      setOfficialPluginEnabled(agentDir, id, body.action === "enable" || body.action === "official-enable", officialOptions);
      return NextResponse.json(await refresh());
    }
    const configured = packageManager.listConfiguredPackages().find(pkg => pkg.source === source && toPluginScope(pkg.scope) === scope);
    if (configured?.installedPath && matchesOfficialPlugin(official, configured.installedPath)) return NextResponse.json({ error: "User copy is shadowed by an official plugin" }, { status: 400 });
    const npmRoot = local ? join(body.cwd, ".pi", "npm") : join(agentDir, "npm");
    const kind = classifyPlugin(configured?.installedPath, [npmRoot]);
    const npmSource = configured && managedNpmSource(configured.installedPath, npmRoot, configured.source);
    if (body.action === "remove-extension" || body.action === "restore-extension" || (body.action === "remove" && !configured)) {
      if (!source) return NextResponse.json({ error: "source required" }, { status: 400 });
      const loadError = settingsManager.drainErrors().find(error => error.scope === scope);
      if (loadError) throw loadError.error;
      const path = resolve(source);
      const settingsPath = local ? join(body.cwd, ".pi", "settings.json") : join(agentDir, "settings.json");
      if (body.action === "restore-extension") {
        mutatePluginSettings(settingsPath, settings => {
          const removed = settings.removedLocalExtensions;
          if (Array.isArray(removed)) settings.removedLocalExtensions = removed.filter(value => value !== path && value !== canonicalPluginPath(path));
        });
      } else {
        const resolved = await packageManager.resolve(async () => "skip");
        const extensionRoot = local ? join(body.cwd, ".pi", "extensions") : join(agentDir, "extensions");
        const found = resolved.extensions.some(entry => entry.metadata.origin === "top-level" && toPluginScope(entry.metadata.scope) === scope
          && (entry.path === path || (dirname(path) === extensionRoot && pathIsInside(path, entry.path))));
        if (!found || matchesOfficialPlugin(official, path)) return NextResponse.json({ error: "Standalone extension not found" }, { status: 404 });
        mutatePluginSettings(settingsPath, settings => {
          const removed = settings.removedLocalExtensions;
          if (removed !== undefined && !Array.isArray(removed)) throw new Error("Invalid removed extension paths");
          settings.removedLocalExtensions = [...new Set([...(removed as string[] ?? []), path, canonicalPluginPath(path)])];
        });
      }
      return NextResponse.json(await refresh());
    }

    if (body.action === "install") {
      if (!source) return NextResponse.json({ error: "source required" }, { status: 400 });
      await packageManager.installAndPersist(source, { local });
    } else if (body.action === "remove") {
      if (!source) return NextResponse.json({ error: "source required" }, { status: 400 });
      // Do not uninstall when this scope's settings could not be read.
      // Loading errors in the other scope must not turn a successful save
      // into a failure after the declaration has already been removed.
      const loadError = settingsManager.drainErrors().find((error) => error.scope === scope);
      if (loadError) throw loadError.error;
      // The UI sends a configured source, not a CLI path relative to cwd.
      // Match the declaration in its own scope so missing local paths can
      // still be removed, without touching a same-named package elsewhere.
      const current = local
        ? settingsManager.getProjectSettings().packages ?? []
        : settingsManager.getGlobalSettings().packages ?? [];
      const next = current.filter((entry) => getPackageSource(entry) !== source);
      if (next.length === current.length) {
        return NextResponse.json({ error: "Configured package not found in this scope" }, { status: 404 });
      }
      // Only managed npm packages are uninstalled. Local/git files remain intact.
      if (kind === "npm") {
        if (!npmSource) return NextResponse.json({ error: "Cannot resolve a managed npm package identity" }, { status: 400 });
        await packageManager.remove(npmSource, { local });
      }
      if (kind === "local" && configured?.installedPath) {
        const extensionRoot = local ? join(body.cwd, ".pi", "extensions") : join(agentDir, "extensions");
        if (pathIsInside(extensionRoot, configured.installedPath)) mutatePluginSettings(local ? join(body.cwd, ".pi", "settings.json") : join(agentDir, "settings.json"), settings => {
          const removed = settings.removedLocalExtensions;
          if (removed !== undefined && !Array.isArray(removed)) throw new Error("Invalid removed extension paths");
          settings.removedLocalExtensions = [...new Set([...(removed as string[] ?? []), configured.installedPath!, canonicalPluginPath(configured.installedPath!)])];
        });
      }
      if (local) settingsManager.setProjectPackages(next);
      else settingsManager.setPackages(next);
      await settingsManager.flush();
      const settingsError = settingsManager.drainErrors()[0];
      if (settingsError) throw settingsError.error;
    } else if (body.action === "update") {
      if (source && (!configured || !npmSource)) return NextResponse.json({ error: "Only installed npm plugins can be updated" }, { status: 400 });
      const npmSources = new Map(packageManager.listConfiguredPackages().flatMap(pkg => {
        if (toPluginScope(pkg.scope) !== scope || !pkg.installedPath || matchesOfficialPlugin(official, pkg.installedPath)) return [];
        const effective = managedNpmSource(pkg.installedPath, npmRoot, pkg.source);
        return effective ? [[pkg.source, effective] as const] : [];
      }));
      const npmPackages = (packages: PackageSource[]) => packages.flatMap(entry => {
        const effective = npmSources.get(getPackageSource(entry));
        return effective ? [typeof entry === "string" ? effective : { ...entry, source: effective }] : [];
      });
      const global = settingsManager.getGlobalSettings();
      const project = settingsManager.getProjectSettings();
      const scopedSettings = SettingsManager.fromStorage({
        withLock(target, update) {
          update(JSON.stringify(target === "global"
            ? { ...global, packages: local ? [] : npmPackages(global.packages ?? []) }
            : { ...project, packages: local ? npmPackages(project.packages ?? []) : [] }));
        },
      }, { projectTrusted: projectTrust.trusted });
      await new DefaultPackageManager({ cwd: body.cwd, agentDir, settingsManager: scopedSettings }).update(source ? npmSources.get(source) : undefined);
    } else if (body.action === "disable") {
      if (!source) return NextResponse.json({ error: "source required" }, { status: 400 });
      setPackageDisabled(settingsManager, source, scope, true);
      await settingsManager.flush();
    } else if (body.action === "enable") {
      if (!source) return NextResponse.json({ error: "source required" }, { status: 400 });
      setPackageDisabled(settingsManager, source, scope, false);
      await settingsManager.flush();
    } else {
      return NextResponse.json({ error: `Unsupported action: ${body.action}` }, { status: 400 });
    }

    return NextResponse.json(await refresh());
  } catch (error) {
    return NextResponse.json({ error: error instanceof Error ? error.message : String(error) }, { status: 500 });
  }
}
