import fs from "node:fs/promises";
import {BACKUP_SDK_VERSION} from "./runtime.ts";
import path from "node:path";
import {randomUUID} from "node:crypto";
import type {BackupManifest} from "./types.ts";
import {digest, protect, renameNoReplace, syncDirectory} from "./platform.ts";
import {ensurePrivateDirectory, executeRestore} from "./transaction.ts";
import {buildRestorePlan} from "./restore-plan.ts";
import {captureUndo} from "./undo-checkpoint.ts";
import {writeArchive} from "./archive.ts";
import {checkpointPath} from "./checkpoints.ts";

/** One settings file, exact undo bytes/permissions, existing transaction journal. */
export async function commitExtensionSettings(agentDir: string, value: Record<string,unknown>, password: string, beforeCommit?: (rollbackId: string) => Promise<void>): Promise<string> {
  const bytes=Buffer.from(JSON.stringify(value,null,2)+"\n"),id=randomUUID(),stage=path.join(agentDir,".backup-restore-extension-settings-"+id);
  await ensurePrivateDirectory(stage);
  const manifest:BackupManifest={formatVersion:2,archiveId:id,appVersion:"extension-install",sdkVersion:BACKUP_SDK_VERSION,createdAt:new Date().toISOString(),roots:[{id:"agent",kind:"agent",label:"Application environment",originalPath:agentDir}],resources:[{id:"settings",rootId:"agent",relativePath:"settings.json",kind:"settings",label:"Settings",executable:true,sensitive:true,availability:"offlineReady"}],entries:[{path:"agent/settings.json",rootId:"agent",resourceId:"settings",relativePath:"settings.json",kind:"settings",size:bytes.length,sha256:digest(bytes)}],warnings:[]};
  try {
    await fs.writeFile(path.join(stage,"0"),bytes,{mode:0o600});
    const plan=await buildRestorePlan({agentDir,manifest,entriesOnly:true});
    const collection=await captureUndo({agentDir,manifest,plan,roots:plan.roots});
    const rollbackId=randomUUID(),outputPath=checkpointPath(agentDir,rollbackId),pending=path.join(path.dirname(outputPath),".pending-"+rollbackId+".pibak");
    await ensurePrivateDirectory(path.dirname(outputPath));
    try {await writeArchive({outputPath:pending,password,collection});await protect(pending);await renameNoReplace(pending,outputPath);await syncDirectory(path.dirname(outputPath));} finally {await fs.rm(pending,{force:true});}
    await beforeCommit?.(rollbackId);
    await executeRestore({agentDir,manifest,stageDir:stage,preparedPlan:plan,entriesOnly:true,expectedFingerprint:plan.preview.fingerprint,configurationConsent:true,decisions:[{resourceId:"settings",conflict:"replace",activation:"enable"}]});
    return rollbackId;
  } finally {await fs.rm(stage,{recursive:true,force:true});}
}
