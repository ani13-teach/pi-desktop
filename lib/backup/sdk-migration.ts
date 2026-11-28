import fs from "node:fs/promises";
import path from "node:path";
import type { BackupManifest } from "./types.ts";
import { assertBackupSdkVersion, BACKUP_SDK_VERSION } from "./runtime.ts";
import { abort, digest } from "./platform.ts";

/** Runs only on authenticated staging files; the encrypted source archive stays unchanged. */
export async function migrateStagedBackup(manifest: BackupManifest, stage: string, signal?: AbortSignal): Promise<BackupManifest> {
  assertBackupSdkVersion(manifest.sdkVersion);
  if (BACKUP_SDK_VERSION !== "1.7.0" || manifest.checkpoint) return manifest;
  if (manifest.sdkVersion === "1.6.1") {
    abort(signal);
    return { ...manifest, sdkVersion: BACKUP_SDK_VERSION };
  }
  if (manifest.sdkVersion !== "1.5.2") return manifest;
  const result = structuredClone(manifest);
  for (const [index, entry] of result.entries.entries()) {
    abort(signal);
    const root = result.roots.find(root => root.id === entry.rootId);
    const settings = root?.kind === "agent" && entry.relativePath === "settings.json" ||
      root?.kind === "project" && entry.relativePath === ".pi/settings.json";
    if (!settings || entry.size > 32 * 1024 ** 2) continue;
    const file = path.join(stage, String(index)), bytes = await fs.readFile(file);
    if (bytes.length !== entry.size || digest(bytes) !== entry.sha256) throw new Error("Staged backup changed before SDK migration");
    let value: unknown;
    try { value = JSON.parse(bytes.toString("utf8")); } catch { continue; }
    if (!value || typeof value !== "object" || Array.isArray(value) || !Object.hasOwn(value, "showCacheMissNotices")) continue;
    const settingsValue = value as Record<string, unknown>;
    if (typeof settingsValue.showCacheMissNotices === "boolean") {
      const shown = settingsValue.showCacheMissNotices;
      const notices = settingsValue.notices && typeof settingsValue.notices === "object" ? settingsValue.notices : {};
      settingsValue.notices = { cacheMisses: shown, cacheWarming: shown, compactionCosts: shown, reasoningDrops: shown, ...notices };
    }
    delete settingsValue.showCacheMissNotices;
    const next = Buffer.from(JSON.stringify(settingsValue));
    abort(signal);
    const handle = await fs.open(file, "r+");
    try { await handle.truncate(0); await handle.writeFile(next); await handle.sync(); } finally { await handle.close(); }
    entry.size = next.length; entry.sha256 = digest(next);
  }
  abort(signal);
  result.sdkVersion = BACKUP_SDK_VERSION;
  return result;
}
