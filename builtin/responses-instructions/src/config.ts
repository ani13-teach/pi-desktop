/**
 * Extension configuration loader.
 *
 * Missing file -> built-in defaults. Any malformed shape throws; callers must
 * treat that as "do not process anything", so a typo cannot silently widen
 * coverage past an intended provider exclusion.
 */
import { readFileSync } from "node:fs";

export interface Config {
  enabled: boolean;
  excludedProviders: string[];
}

export const DEFAULT_CONFIG: Config = { enabled: true, excludedProviders: [] };

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function loadConfig(path: string): Config {
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch (error) {
    if ((error as { code?: string }).code === "ENOENT") return { ...DEFAULT_CONFIG };
    const message = error instanceof Error ? error.message : String(error);
    throw new Error(`无法读取 config.json：${message}`);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error("config.json 不是合法 JSON");
  }
  return parseConfig(parsed);
}

export function parseConfig(parsed: unknown): Config {
  if (!isPlainObject(parsed)) throw new Error("config.json 必须是对象");

  const enabled = parsed.enabled;
  if (enabled !== undefined && typeof enabled !== "boolean") {
    throw new Error("config.json 的 enabled 必须是布尔值");
  }

  const excluded = parsed.excludedProviders;
  if (excluded !== undefined) {
    const valid =
      Array.isArray(excluded) &&
      excluded.every((id) => typeof id === "string" && id.trim() !== "");
    if (!valid) {
      throw new Error("config.json 的 excludedProviders 必须是非空字符串数组（provider ID）");
    }
  }

  return {
    enabled: enabled === undefined ? DEFAULT_CONFIG.enabled : enabled,
    excludedProviders: excluded === undefined ? [] : (excluded as string[]),
  };
}
