import { createRequire as createMcpRuntimeRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { getAgentDir, type SettingsManager } from "@earendil-works/pi-coding-agent";
export interface CoreConfigApi {
  loadMcpConfig(options: { agentDir: string; cwd: string; projectTrusted: boolean }): {
    servers: Array<{ name: string; source: string; scope?: "global" | "project" | "extension"; config: Record<string, unknown> }>;
    errors: string[];
    autoEnableCodemode?: boolean;
    projectConfig?: string;
  };
  validateMcpServerConfig(name: string, value: unknown): Record<string, unknown> | string;
}
import type { McpRuntimeSnapshot } from "./mcp-types";

export interface DesktopMcpRuntimeController {
  readonly generation: number;
  readonly configRevision: string | null;
  snapshot(): McpRuntimeSnapshot;
  check(timeoutMs?: number): Promise<McpRuntimeSnapshot>;
  retry(name: string): Promise<void>;
  dispose(): Promise<void>;
}

function coreDist(): string {
  try { return dirname(createMcpRuntimeRequire(import.meta.url).resolve("@earendil-works/pi-coding-agent")); }
  catch { return dirname(fileURLToPath(import.meta.resolve("@earendil-works/pi-coding-agent"))); }
}

let configApi: Promise<CoreConfigApi> | undefined;
export function loadMcpCoreConfigApi(): Promise<CoreConfigApi> {
  return configApi ??= (async () => {
    const dist = coreDist();
    const [config, servers] = await Promise.all([
      import(pathToFileURL(join(dist, "extensions/mcp/config.js")).href),
      import(pathToFileURL(join(dist, "core/mcp-servers.js")).href),
    ]);
    return { loadMcpConfig: config.loadMcpConfig, validateMcpServerConfig: servers.validateMcpServerConfig } as CoreConfigApi;
  })().catch((error: unknown) => { configApi = undefined; throw error; });
}

// Root and collectible subagent bundles must observe the same live session registry.
declare global {
  var __piDesktopMcpRuntimes: Map<string, DesktopMcpRuntimeController> | undefined;
  var __piDesktopMcpGeneration: number | undefined;
}
const runtimes = globalThis.__piDesktopMcpRuntimes ??= new Map<string, DesktopMcpRuntimeController>();
export function getDesktopMcpRuntime(sessionId: string): DesktopMcpRuntimeController | undefined {
  return runtimes.get(sessionId);
}

/** SettingsManager owns the settings root; ctx.cwd only controls server processes. */
export function getMcpSettingsRoots(cwd: string, settingsManager: SettingsManager) {
  const paths = (settingsManager as unknown as { settingsPaths?: { global?: string; project?: string } }).settingsPaths;
  return {
    agentDir: paths?.global ? dirname(paths.global) : getAgentDir(),
    cwd: paths?.project ? dirname(dirname(paths.project)) : cwd,
    projectTrusted: settingsManager.isProjectTrusted(),
  };
}

export function mcpMayEnableCodemode(settingsManager: SettingsManager): boolean {
  const tools = settingsManager.getSettings().defaultTools;
  if (!Array.isArray(tools)) return true;
  if (tools.length === 0 || tools.includes("-codemode")) return false;
  // Mirror core's modifier-list versus explicit allowlist distinction.
  return tools.every((entry) => entry.startsWith("+") || entry.startsWith("-")) || tools.includes("codemode");
}
