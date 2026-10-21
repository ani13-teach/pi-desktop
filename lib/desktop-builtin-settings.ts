import { mkdir, readFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { DefaultPackageManager, getAgentDir, SettingsManager } from "@earendil-works/pi-coding-agent";

import { DESKTOP_BUILTIN_IDS, type DesktopBuiltinId } from "./desktop-builtin-ids";
import { parseConfig } from "../local-plugins/pi-shared-extensions/src/session-extensions/responses-instructions/config";
import { writePrivateFileAtomicSync } from "./atomic-file";
export { DESKTOP_BUILTIN_IDS, type DesktopBuiltinId } from "./desktop-builtin-ids";
export interface DesktopBuiltinSetting {
  id: DesktopBuiltinId;
  enabled: boolean;
  options?: { excludedProviders: string[] };
  error?: string;
}
export interface DesktopBuiltinUpdate {
  id: DesktopBuiltinId;
  enabled?: boolean;
  options?: { excludedProviders: string[] };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

export function parseDesktopBuiltinUpdate(value: unknown): DesktopBuiltinUpdate | null {
  if (!isRecord(value) || Object.keys(value).some((key) => !["id", "enabled", "options"].includes(key))) return null;
  if (!DESKTOP_BUILTIN_IDS.includes(value.id as DesktopBuiltinId)) return null;
  if ("enabled" in value && typeof value.enabled !== "boolean") return null;
  if ("options" in value) {
    if (value.id !== "responses-instructions" || !isRecord(value.options)
      || Object.keys(value.options).some((key) => key !== "excludedProviders")
      || !Array.isArray(value.options.excludedProviders)
      || value.options.excludedProviders.some((entry) => typeof entry !== "string" || !entry.trim())) return null;
  }
  if (!("enabled" in value) && !("options" in value)) return null;
  return value as unknown as DesktopBuiltinUpdate;
}

function legacyPath(agentDir: string): string {
  return join(agentDir, "extensions", "responses-instructions", "config.json");
}

async function readLegacy(agentDir: string): Promise<Record<string, unknown>> {
  try {
    const value: unknown = JSON.parse(await readFile(legacyPath(agentDir), "utf8"));
    if (!isRecord(value)) throw new Error("Invalid responses-instructions config: expected an object");
    parseConfig(value);
    return value;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw error;
  }
}

function settings(agentDir: string): SettingsManager {
  const manager = SettingsManager.create(agentDir, agentDir, { projectTrusted: false });
  const error = manager.drainErrors().find((entry) => entry.scope === "global");
  if (error) throw error.error;
  const extensions = manager.getGlobalSettings().extensions;
  if (extensions !== undefined && (!Array.isArray(extensions) || extensions.some((entry) => typeof entry !== "string"))) {
    throw new Error("Invalid extensions setting: expected an array of strings");
  }
  return manager;
}

export async function readDesktopBuiltinSettings(agentDir = getAgentDir()): Promise<DesktopBuiltinSetting[]> {
  const manager = settings(agentDir);
  // Let the SDK resolve override precedence (!, +, -), without resolving configured packages.
  const overrides = (manager.getGlobalSettings().extensions ?? []).filter((entry) => /^[!+-]/.test(entry));
  const resolver = new DefaultPackageManager({
    cwd: agentDir, agentDir,
    settingsManager: SettingsManager.inMemory({ extensions: overrides }),
    builtinExtensions: [...DESKTOP_BUILTIN_IDS],
  });
  const resolved = await resolver.resolve();
  let legacy: Record<string, unknown> = {};
  let legacyError: string | undefined;
  try { legacy = await readLegacy(agentDir); }
  catch (error) { legacyError = error instanceof Error ? error.message : String(error); }
  return DESKTOP_BUILTIN_IDS.map((id) => ({
    id,
    enabled: resolved.extensions.find((entry) => entry.path === `builtin:${id}`)?.enabled !== false
      && (id !== "responses-instructions" || !legacyError),
    ...(id === "responses-instructions" ? {
      options: { excludedProviders: parseConfig(legacy).excludedProviders },
      ...(legacyError ? { error: legacyError } : {}),
    } : {}),
  }));
}

let pending: Promise<unknown> = Promise.resolve();

export function writeDesktopBuiltinSettings(update: DesktopBuiltinUpdate, agentDir = getAgentDir()): Promise<DesktopBuiltinSetting[]> {
  const operation = pending.catch(() => undefined).then(async () => {
    const manager = settings(agentDir);
    let legacy: Record<string, unknown> | null = null;
    if (update.id === "responses-instructions") {
      try { legacy = await readLegacy(agentDir); }
      catch (error) {
        // Disabling must remain possible without overwriting an invalid legacy config.
        if (update.enabled !== false || update.options) throw error;
      }
    }
    if (update.enabled !== undefined) {
      const target = `builtin:${update.id}`;
      const current = manager.getGlobalSettings().extensions ?? [];
      const next = current.filter((entry) => ![target, `+${target}`, `-${target}`, `!${target}`].includes(entry));
      next.push(`${update.enabled ? "+" : "-"}${target}`);
      manager.setExtensionPaths(next);
      await manager.flush();
      const error = manager.drainErrors()[0];
      if (error) throw error.error;
    }
    if (legacy && update.options) {
      legacy.excludedProviders = update.options.excludedProviders;
      const path = legacyPath(agentDir);
      await mkdir(dirname(path), { recursive: true });
      writePrivateFileAtomicSync(path, JSON.stringify(legacy, null, 2) + "\n");
    }
    return readDesktopBuiltinSettings(agentDir);
  });
  pending = operation;
  return operation;
}
