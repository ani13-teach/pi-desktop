import path from "node:path";
import os from "node:os";
import { createHash } from "node:crypto";
import { BACKUP_UI_RESOURCE_ID } from "../../shared/backup-preferences.ts";
import { BACKUP_SDK_VERSION } from "./runtime.ts";
import { validateRestoreManifest } from "./restore-plan.ts";
import { automaticRoot, completeSnapshot } from "./snapshot-rules.ts";
import type { BackupManifest, BackupRestorePreview } from "./types.ts";

export type InspectRestorePlanOptions = { manifest: BackupManifest; agentDir: string; homeDir?: string; mappings?: Record<string, string> };

/** Archive-only preview. Destination contents are checked by the restore transaction. */
export function inspectRestorePlan(options: InspectRestorePlanOptions): BackupRestorePreview {
  const { manifest } = options;
  validateRestoreManifest(manifest);
  if (manifest.sdkVersion !== "historical" && manifest.sdkVersion !== BACKUP_SDK_VERSION)
    throw new Error("Backup SDK version is incompatible with this app; use a matching app version before restore");
  const roots: Record<string, string> = Object.create(null);
  for (const descriptor of manifest.roots) {
    if (descriptor.kind === "ui") continue;
    const selected = Object.hasOwn(options.mappings ?? {}, descriptor.id) ? options.mappings![descriptor.id]
      : automaticRoot(descriptor, options.agentDir, options.homeDir ?? os.homedir());
    if (!path.isAbsolute(selected)) throw new Error("Mapping must be an authorized absolute directory");
    roots[descriptor.id] = path.resolve(selected);
  }
  const descriptors = new Map(manifest.roots.map(root => [root.id, root]));
  const counts = new Map<string, number>();
  for (const entry of manifest.entries) counts.set(entry.resourceId, (counts.get(entry.resourceId) ?? 0) + 1);
  const resources: BackupRestorePreview["resources"] = manifest.resources.map(resource => {
    const descriptor = descriptors.get(resource.rootId)!;
    const dependenciesMapped = (resource.requiredRootIds ?? []).every(id => Boolean(roots[id]));
    const mapped = (descriptor.kind === "ui" || resource.kind === "package" || Boolean(roots[resource.rootId])) && dependenciesMapped;
    const warnings: string[] = [];
    if (!dependenciesMapped) warnings.push("Session workspace mapping required before this resource can be restored.");
    if (!mapped) warnings.push("Unmapped root: select a destination; original absolute paths are never restored automatically.");
    if (resource.availability !== "offlineReady") warnings.push(`Resource ${resource.availability}; no installation is performed.`);
    return { ...resource, source: undefined, entries: counts.get(resource.id) ?? 0, existing: 0, extraFiles: [], mapped, blocked: false, warnings };
  });
  if (manifest.uiState && (Object.keys(manifest.uiState).length || manifest.formatVersion === 3)) {
    resources.push({ id: BACKUP_UI_RESOURCE_ID, rootId: BACKUP_UI_RESOURCE_ID, relativePath: "preferences", label: "Application preferences", kind: "ui", executable: false, sensitive: false, securityPolicy: manifest.uiState["pi-tool-preset"] !== undefined, availability: "offlineReady", entries: Object.keys(manifest.uiState).length, existing: 0, extraFiles: [], mapped: true, blocked: false, warnings: [] });
  }
  const kinds = manifest.snapshot?.counts ?? manifest.resources.filter(r => r.id !== "identity-catalog" && r.kind !== "package").reduce<Record<string, number>>((result, resource) => {
    result[resource.kind] = (result[resource.kind] ?? 0) + 1;
    return result;
  }, {});
  return {
    resources,
    roots: [...manifest.roots.map(root => ({ ...root, ...(roots[root.id] ? { originalPath: roots[root.id] } : {}) })), ...(resources.some(resource => resource.id === BACKUP_UI_RESOURCE_ID) ? [{ id: BACKUP_UI_RESOURCE_ID, kind: "ui" as const, label: "Application preferences", originalPath: "" }] : [])],
    warnings: [...manifest.warnings],
    fingerprint: createHash("sha256").update(JSON.stringify({ manifest, roots })).digest("hex"),
    summary: { createdAt: manifest.createdAt, kinds, total: Object.values(kinds).reduce((sum, count) => sum + count, 0), complete: completeSnapshot(manifest) },
  };
}
