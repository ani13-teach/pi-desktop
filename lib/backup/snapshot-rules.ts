import path from "node:path";
import type { BackupManifest, BackupRoot } from "./types.ts";

export const SNAPSHOT_CATEGORIES = ["settings", "models", "auth", "mcp", "keybindings", "instructions", "skills", "extensions", "prompts", "themes", "agents", "workflows", "ui", "identities"] as const;
export const IDENTITY_FILE = ".backup-identities.json";
export const MANAGED_DIR = "backup-managed";
export const UNAVAILABLE_DIR = ".backup-unavailable";
export const SNAPSHOT_FILES = ["settings.json", "models.json", "auth.json", "provider-credentials.json", "skills-lock.json", "web-push.json", "mcp.json", "mcp-auth.json", "keybindings.json", "keybindings", "subagents.json", "agent-tool-description.md", "AGENTS.md", "AGENTS.override.md", "CLAUDE.md", "SYSTEM.md", "APPEND_SYSTEM.md", "automode.json", "automode.local.json", "automode.settings.json"];
export const SNAPSHOT_DIRS = ["skills", "extensions", "prompts", "themes", "agents", "desktop-agents", "workflows"];
export function completeSnapshot(m: BackupManifest): boolean {
  return m.formatVersion === 3 && [1,2].includes(m.snapshot?.ruleVersion ?? 0) && m.snapshot?.complete === true && SNAPSHOT_CATEGORIES.every(c => m.snapshot!.categories.includes(c)) && ["agent", "home"].every(kind => m.roots.some(root => root.kind === kind)) && m.uiState !== undefined && m.entries.some(entry => entry.relativePath === IDENTITY_FILE && m.roots.find(root => root.id === entry.rootId)?.kind === "agent");
}
export function automaticRoot(root: BackupRoot, agentDir: string, homeDir: string): string {
  if (root.kind === "agent") return path.resolve(agentDir);
  if (root.kind === "home") return path.resolve(homeDir);
  return path.join(path.resolve(agentDir), MANAGED_DIR, root.kind, root.id);
}
export function generatedSkillDataPath(relative: string): boolean {
  return /(?:^|\/)quarkclouddrive\/codex\/search(?:\/|$)/i.test(relative.replace(/\\/g, "/"));
}
export function portableEnvironmentPath(relative: string): boolean {
  return relative.split("/").some(part => /^(?:node_modules|venv|\.venv|__pycache__|\.git|logs?|caches?|\.cache|tmp|temp)$/i.test(part)) || /\.(?:exe|dll|node|so(?:\.\d+)*|dylib|pyc)$/i.test(relative);
}
export function snapshotExcluded(name: string): boolean {
  return /^(?:node_modules|\.git|\.cache|__pycache__|\.pytest_cache|\.mypy_cache|\.ruff_cache|\.turbo|coverage|cache|caches|logs?|tmp|temp|sessions?|session-history|chat-history|agent-memory(?:-local)?|backup-imports|\.backup-history|\.backup-transactions|\.backup-restore-.+|\.pi-backup-.+)$/i.test(name);
}
const machineFields = new Set(["backupExtensionSources", "sessionDir", "trustedPaths", "trustedProjects", "projectTrust", "trust", "keychain", "keychainService", "keychainAccount", "systemKeychain", "installationId", "deviceId", "machineId", "lastUpdateCheck", "updateCache"]);
export function portableConfig(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(portableConfig);
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).filter(([key]) => !machineFields.has(key) && !["__proto__", "constructor", "prototype"].includes(key)).map(([key, item]) => [key, portableConfig(item)]));
  return value;
}
export function combineConfig(local: unknown, incoming: unknown, merge: boolean): unknown {
  if (Array.isArray(incoming)) {
    if (!merge || !Array.isArray(local)) return incoming;
    const result = [...local];
    for (const item of incoming) {
      const id = item && typeof item === "object" && !Array.isArray(item) ? item.stableId ?? item.id : undefined;
      const index = result.findIndex(old => id !== undefined && old && typeof old === "object" && (old.stableId ?? old.id) === id || JSON.stringify(old) === JSON.stringify(item));
      if (index >= 0) result[index] = id !== undefined ? combineConfig(result[index], item, true) : item;
      else result.push(item);
    }
    return result;
  }
  if (!incoming || typeof incoming !== "object") return incoming;
  const old = local && typeof local === "object" && !Array.isArray(local) ? local as Record<string, unknown> : {};
  const result: Record<string, unknown> = Object.create(null);
  for (const [key, value] of Object.entries(old)) {
    if (["__proto__", "constructor", "prototype"].includes(key)) continue;
    if (merge || machineFields.has(key)) result[key] = value;
    else if (value && typeof value === "object" && !Array.isArray(value)) {
      const nested = combineConfig(value, {}, false) as Record<string, unknown>;
      if (Object.keys(nested).length) result[key] = nested;
    }
  }
  for (const [key, value] of Object.entries(incoming)) {
    if (["__proto__", "constructor", "prototype"].includes(key) || machineFields.has(key)) continue;
    result[key] = combineConfig(old[key], value, merge);
  }
  return result;
}
export function isMixedConfig(rel: string): boolean { return /(?:^|\/)(?:settings|subagents|automode(?:\.(?:local|settings))?|mcp|mcp-auth|models|auth|provider-credentials|web-push)\.json$/.test(rel); }
