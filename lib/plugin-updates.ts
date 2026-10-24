import { execFile } from "child_process";
import { existsSync, readFileSync } from "fs";
import { join } from "path";
import { promisify } from "util";
import {
  DefaultPackageManager,
  getAgentDir,
  SettingsManager,
} from "@earendil-works/pi-coding-agent";
import { gt, maxSatisfying, rcompare, valid, validRange } from "semver";
import type { PluginPackageInfo, PluginScope, PluginUpdateResult } from "@/lib/api-types";
import { classifyPlugin, managedNpmSource } from "./plugin-classification";
import { readOfficialPlugins, matchesOfficialPlugin } from "./official-plugins";
import { resolvePackageManagerCommand } from "./npx";
import { getProjectTrustStatus } from "./project-trust";

const execFileAsync = promisify(execFile);

type ConfiguredPackage = {
  source: string;
  scope: "user" | "project";
  installedPath?: string;
  npmSource?: string;
};

type CommandRunner = (
  command: string,
  args: string[],
  options: { cwd: string; env?: NodeJS.ProcessEnv },
) => Promise<string>;

type CheckOptions = {
  agentDir?: string;
  packages?: ConfiguredPackage[];
  npmCommand?: string[];
  runCommand?: CommandRunner;
};

type ParsedNpmSource = {
  name: string;
  spec: string;
  version?: string;
};

function toPluginScope(scope: ConfiguredPackage["scope"]): PluginScope {
  return scope === "project" ? "project" : "global";
}

function parseNpmSource(source: string): ParsedNpmSource | undefined {
  if (!source.startsWith("npm:")) return undefined;
  const spec = source.slice(4).trim();
  const match = spec.match(/^(@?[^@]+(?:\/[^@]+)?)(?:@(.+))?$/);
  return {
    name: match?.[1] ?? spec,
    spec,
    version: match?.[2],
  };
}

export function isPluginSourceCheckable(source: string, kind: PluginPackageInfo["kind"], npmSource?: string): boolean {
  if (kind !== "npm") return false;
  const npm = parseNpmSource(npmSource ?? source);
  return !!npm && valid(npm.version ?? "") === null;
}

function result(
  pkg: ConfiguredPackage,
  state: PluginUpdateResult["state"],
  message?: string,
): PluginUpdateResult {
  const npm = parseNpmSource(pkg.npmSource ?? pkg.source);
  return {
    source: pkg.source,
    scope: toPluginScope(pkg.scope),
    displayName: npm?.name ?? pkg.source,
    type: npm ? "npm" : "git",
    state,
    message,
  };
}

async function runCommand(
  command: string,
  args: string[],
  options: { cwd: string; env?: NodeJS.ProcessEnv },
): Promise<string> {
  // A bare `npm` has to be routed through the CLI entry point: the `npm.cmd`
  // shim on Windows cannot be spawned without a shell (see lib/npx.ts).
  const { command: executable, args: executableArgs } = resolvePackageManagerCommand(command, args);
  const { stdout } = await execFileAsync(executable, executableArgs, {
    cwd: options.cwd,
    env: options.env ? { ...process.env, ...options.env } : process.env,
    encoding: "utf8",
    timeout: 10_000,
  });
  return stdout;
}

function readInstalledVersion(installedPath: string): string {
  const parsed = JSON.parse(readFileSync(join(installedPath, "package.json"), "utf8")) as {
    version?: unknown;
  };
  if (typeof parsed.version !== "string" || !valid(parsed.version)) {
    throw new Error("Installed package version is unavailable.");
  }
  return parsed.version;
}

function readLatestVersion(stdout: string, range?: string): string {
  const parsed = JSON.parse(stdout.trim()) as unknown;
  if (typeof parsed === "string" && valid(parsed)) return parsed;
  if (Array.isArray(parsed)) {
    const versions = parsed.filter((value): value is string => typeof value === "string" && valid(value) !== null);
    const latest = range ? maxSatisfying(versions, range) : versions.sort(rcompare)[0];
    if (latest) return latest;
  }
  throw new Error("Unexpected response from npm view.");
}

async function checkNpmPackage(
  pkg: ConfiguredPackage,
  cwd: string,
  npmCommand: string[] | undefined,
  runner: CommandRunner,
): Promise<PluginUpdateResult> {
  if (!pkg.installedPath || !existsSync(pkg.installedPath)) {
    return result(pkg, "error", "Package is not installed.");
  }
  const npm = parseNpmSource(pkg.npmSource ?? pkg.source);
  if (!npm) return result(pkg, "unsupported");
  const [command = "npm", ...commandArgs] = npmCommand ?? [];
  if (!command) return result(pkg, "error", "Invalid npmCommand.");
  const current = readInstalledVersion(pkg.installedPath);
  const stdout = await runner(
    command,
    [...commandArgs, "view", npm.spec, "version", "--json"],
    { cwd },
  );
  const range = npm.version ? validRange(npm.version) ?? undefined : undefined;
  const latest = readLatestVersion(stdout, range);
  return result(pkg, gt(latest, current) ? "update-available" : "up-to-date");
}

function isOffline(): boolean {
  return /^(1|true|yes)$/i.test(process.env.PI_OFFLINE ?? "");
}

export async function checkPluginUpdates(
  cwd: string,
  filter?: { source?: string; scope?: PluginScope },
  options: CheckOptions = {},
): Promise<PluginUpdateResult[]> {
  const agentDir = options.agentDir ?? getAgentDir();
  let packages = options.packages;
  let npmCommand = options.npmCommand;
  if (!packages) {
    const projectTrust = getProjectTrustStatus(cwd, agentDir);
    const settingsManager = SettingsManager.create(cwd, agentDir, {
      projectTrusted: projectTrust.trusted,
    });
    packages = new DefaultPackageManager({ cwd, agentDir, settingsManager }).listConfiguredPackages();
    npmCommand ??= settingsManager.getNpmCommand();
  }

  const official = readOfficialPlugins();
  const selected = packages.filter((pkg) => {
    if (pkg.installedPath && matchesOfficialPlugin(official, pkg.installedPath)) return false;
    if (!filter?.source) return classifyPlugin(pkg.installedPath, [pkg.scope === "project" ? join(cwd, ".pi", "npm") : join(agentDir, "npm")]) === "npm";
    return pkg.source === filter.source && toPluginScope(pkg.scope) === filter.scope;
  });
  const runner = options.runCommand ?? runCommand;

  return Promise.all(selected.map(async (pkg) => {
    const npmRoot = pkg.scope === "project" ? join(cwd, ".pi", "npm") : join(agentDir, "npm");
    const kind = classifyPlugin(pkg.installedPath, [npmRoot]);
    const npmSource = managedNpmSource(pkg.installedPath, npmRoot, pkg.source);
    const effectivePackage = { ...pkg, npmSource };
    if (!npmSource || !isPluginSourceCheckable(pkg.source, kind, npmSource)) {
      return result(effectivePackage, "unsupported", "Pinned or local packages cannot be checked automatically.");
    }
    if (isOffline()) {
      return result(effectivePackage, "error", "Update checks are disabled while PI_OFFLINE=1.");
    }
    try {
      return await checkNpmPackage(effectivePackage, cwd, npmCommand, runner);
    } catch (error) {
      return result(effectivePackage, "error", error instanceof Error ? error.message : String(error));
    }
  }));
}
