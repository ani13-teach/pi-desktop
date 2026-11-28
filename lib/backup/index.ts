import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { within } from "./platform.ts";
import type { BackupOptions, ScanOptions, OperationOptions, BackupDecision, BackupInspection, BackupResult } from "./types.ts";
import { collectBackup } from "./discovery.ts";
import { readArchive, writeArchive } from "./archive.ts";
import { buildRestorePlan, planRestore } from "./restore-plan.ts";
import { ensurePrivateDirectory, executeRestore, recoverTransactions, type UiParticipant } from "./transaction.ts";
import { remapStagedPaths } from "./remap.ts";
import { persistIdentityCatalog, restoreSnapshot, restoreCheckpoint } from "./snapshot.ts";
import { checkpointPath } from "./checkpoints.ts";
import { UUID } from "./identities.ts";
import { archiveExtensionBindings, type ArchiveExtensionBinding, installedExtensions, portableExtensionPlan, readExtensionJson } from "./extensions.ts";
import { automaticRoot } from "./snapshot-rules.ts";
import { preserveExtensionConfig } from "../../shared/backup-extension-rules.ts";
import os from "node:os";
import { digest } from "./platform.ts";
import { timeBackupPhase } from "./timing.ts";
import { migrateStagedBackup } from "./sdk-migration.ts";
export { listCheckpoints, checkpointPath } from "./checkpoints.ts";
export { scanBackup, collectBackup } from "./discovery.ts";
export { planRestore, recoverTransactions, readArchive };
export type * from "./types.ts";
export async function createBackup(o: BackupOptions) {
  if (typeof o.password !== "string" || !o.password || o.password.length > 1024) throw new Error("A password is required");
  if (o.confirmPassword !== undefined && o.password !== o.confirmPassword) throw new Error("Passwords do not match");
  const collection = await timeBackupPhase("export.scan", () => collectBackup(o));
  if (collection.preview.blockers.length) throw new Error("Backup incomplete: " + collection.preview.blockers.join("; "));
  if (o.expectedFingerprint && o.expectedFingerprint !== collection.preview.fingerprint) throw new Error("Backup sources changed; scan again");
  const actualOutput = path.join(await fs.realpath(path.dirname(path.resolve(o.outputPath))),path.basename(o.outputPath));
  const sourceRoots = [await fs.realpath(o.agentDir)];
  const roots=new Map(collection.manifest.roots.map(root=>[root.id,root]));
  for (const resource of collection.manifest.resources) {
    const root=roots.get(resource.rootId)!;
    if (root.originalPath && resource.kind!=="package" && resource.relativePath !== ".backup-identities.json") sourceRoots.push(await fs.realpath(path.join(root.originalPath,resource.relativePath)));
  }
  if(sourceRoots.some(root=>within(root,actualOutput))) throw new Error("Backup destination must be outside collected source roots");
  const result = await timeBackupPhase("export.archive", () => writeArchive({ outputPath: o.outputPath, password: o.password, collection, signal: o.signal, progress: o.progress, operationId: o.operationId }));
  const verified = await readArchive({archivePath:o.outputPath,password:o.password,signal:o.signal});
  try { if (JSON.stringify(verified.manifest) !== JSON.stringify(collection.manifest)) throw new Error("Backup readback mismatch"); } finally { verified.key.fill(0); }
  await timeBackupPhase("export.identities", () => persistIdentityCatalog(o.agentDir, collection));
  return result;
}
export async function inspectBackup(o: { archivePath: string; password: string } & OperationOptions): Promise<BackupInspection> {
  const result = await readArchive(o); try { const { key: _key, ...inspection } = result; return inspection; } finally { result.key.fill(0); }
}
export async function restoreBackup(o: { agentDir: string; homeDir?: string; archivePath: string; password?: string; key?: Buffer; archiveHash?: string; mappings?: Record<string,string>; decisions?: BackupDecision[]; configurationConsent?: boolean; onExtensionBindings?: (bindings: ArchiveExtensionBinding[]) => void | Promise<void>; mode?: "full" | "merge"; checkpointPassword?: string; resourceSnapshot?: ScanOptions["resourceSnapshot"]; applicationDir?: string; beforeCommit?: (checkpoint: {rollbackId: string}) => Promise<void>; expectedFingerprint?: string; ui?: UiParticipant; fault?: (phase: string) => void | Promise<void> } & OperationOptions) {
  const checkpointId = path.basename(o.archivePath, ".pibak");
  const internalCheckpoint = UUID.test(checkpointId) && path.resolve(o.archivePath) === checkpointPath(o.agentDir, checkpointId);
  const stage = path.join(o.agentDir,".backup-restore-full-" + randomUUID());
  await ensurePrivateDirectory(stage);
  let ownedKey: Buffer | undefined;
  let result: BackupResult | undefined;
  let failed = false;
  try {
    const archive = await timeBackupPhase("restore.archive", () => readArchive({ archivePath: o.archivePath, password: o.password, key: o.key, stageDir: stage, signal: o.signal, progress: o.progress, operationId: o.operationId, allowCheckpointManifest: internalCheckpoint }));
    ownedKey = archive.key;
    if (o.archiveHash && o.archiveHash !== archive.archiveHash) throw new Error("Backup changed after preview");
    if (archive.manifest.checkpoint) {
      if (!internalCheckpoint) throw new Error("Only internal checkpoints may restore exact previous state");
      result = await timeBackupPhase("restore.apply", () => restoreCheckpoint({...o, mode: "full"}, archive.manifest, stage));
      return result;
    }
    await o.onExtensionBindings?.(await archiveExtensionBindings(archive.manifest,stage));
    if (o.mode) {
      result = await timeBackupPhase("restore.apply", () => restoreSnapshot({...o, mode: o.mode!}, archive.manifest, stage));
      return result;
    }
    // Historical decision-based imports use the same authenticated extension adapter.
    const extensionRoots=Object.fromEntries(archive.manifest.roots.map(root=>[root.id,automaticRoot(root,o.agentDir,o.homeDir??os.homedir())]));
    archive.manifest=await portableExtensionPlan(archive.manifest,stage,extensionRoots,await installedExtensions(o.agentDir));
    for(const [index,entry] of archive.manifest.entries.entries()) if(path.posix.basename(entry.relativePath)==="settings.json"&&entry.kind==="settings") {
      const incoming=await readExtensionJson(path.join(stage,String(index))),local=await readExtensionJson(path.join(extensionRoots[entry.rootId],entry.relativePath));
      if(incoming){
        if(Array.isArray(incoming.packages))incoming.packages=incoming.packages.filter(item=>{const source=typeof item==="string"?item:item&&typeof item==="object"?(item as Record<string,unknown>).source:undefined;if(typeof source!=="string")return false;const root=archive.manifest.roots.find(root=>root.id===entry.rootId)!;const candidate=path.resolve(root.originalPath,path.posix.dirname(entry.relativePath),source);return archive.manifest.resources.some(resource=>resource.kind==="extensions"&&archive.manifest.roots.some(owner=>owner.id===resource.rootId&&path.resolve(owner.originalPath,resource.relativePath)===candidate));});
        const bytes=Buffer.from(JSON.stringify(preserveExtensionConfig(local??{},incoming,incoming)));await fs.writeFile(path.join(stage,String(index)),bytes,{mode:0o600});entry.size=bytes.length;entry.sha256=digest(bytes);}
    }
    const decisions = o.decisions ?? [];
    const currentUiState=o.ui ? await o.ui.read() : undefined;
    const original = await buildRestorePlan({ manifest: archive.manifest, currentUiState, agentDir: o.agentDir, homeDir: o.homeDir, mappings: o.mappings, signal: o.signal });
    if (o.expectedFingerprint && original.preview.fingerprint !== o.expectedFingerprint) throw new Error("Restore targets changed; inspect again");
    const migrated = await migrateStagedBackup(archive.manifest, stage, o.signal);
    const manifest = await remapStagedPaths(migrated,stage,original.roots,decisions);
    const transformed = (await buildRestorePlan({ manifest, currentUiState, agentDir: o.agentDir, homeDir: o.homeDir, mappings: o.mappings, signal: o.signal })).preview;
    const check = (await buildRestorePlan({ manifest: archive.manifest, currentUiState, agentDir:o.agentDir, homeDir:o.homeDir, mappings:o.mappings, signal:o.signal })).preview;
    if (check.fingerprint !== original.preview.fingerprint) throw new Error("Restore targets changed while preparing");
    result = await executeRestore({ ...o, decisions, configurationConsent: o.configurationConsent ?? false, manifest, stageDir:stage, expectedFingerprint:transformed.fingerprint });
    return result;
  } catch (error) {
    failed = true;
    throw error;
  } finally {
    if (ownedKey && ownedKey !== o.key) ownedKey.fill(0);
    try { await timeBackupPhase("restore.cleanup", () => fs.rm(stage,{recursive:true,force:true})); }
    catch {
      // Cleanup cannot erase the durable commit state or mask a rollback failure.
      if (result?.committed) result.warnings.push("恢复已提交，临时文件将在下次启动时清理。");
      else if (!failed) throw new Error("Recovery required: Restore staging cleanup failed.");
    }
  }
}
