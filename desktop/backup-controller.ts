import fs from "node:fs/promises";
import { prepareExtension, type ExtensionRunner } from "./backup-extension-installer";
import { installedExtensions, readExtensionJson, type ArchiveExtensionBinding } from "../lib/backup/extensions";
import { commitExtensionSettings } from "../lib/backup/extension-settings";
import { sameExtension, installableExtension, replaceExtensionSource, type ExtensionDeclaration, type BackupExtension } from "../shared/backup-extension-rules";
import type { BackupExtensionResult } from "../shared/backup";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type { BackupBridge, BackupInspection, BackupProgress, BackupResult, BackupUiState } from "../shared/backup";
import { validateBackupUiState } from "../shared/backup-preferences";
import { scanBackup, createBackup, readArchive, restoreBackup, listCheckpoints, checkpointPath } from "../lib/backup/index";
import type { ScanOptions } from "../lib/backup/types";
import { inspectRestorePlan } from "../lib/backup/inspect-plan";
import type { UiParticipant } from "../lib/backup/transaction";
import { BACKUP_SDK_VERSION } from "../lib/backup/runtime";
import { within } from "../lib/backup/platform";
import type { ResultOf } from "../shared/contract";
import {writeRuntimeIntent, clearRuntimeIntent, readRuntimeIntent} from "./backup-activation";
import { timeBackupPhase, withBackupTiming } from "../lib/backup/timing";

type Session = { owner: number; expires: number; file: string; inspection?: BackupInspection; key?: Buffer; mappings: Record<string,string>; fingerprint?: string };
type Scan = { owner: number; expires: number; options: ScanOptions; fingerprint: string };
type ExtensionTask = {owner: number; expires: number; agentDir: string; items: {id: string; extension: BackupExtension; declaration?: ExtensionDeclaration; unresolved?: boolean; reason?: "dependencies"}[]; result: BackupResult};
type Host = {
  extensionRunner?: ExtensionRunner;
  pickProjects(): Promise<string[] | null>; pickMapping(): Promise<string | null>; pickArchive(): Promise<string | null>; saveArchive(): Promise<string | null>;
  info(): Promise<{ agentDir:string; cwd:string }>;
  stopped<T>(work: (agentDir:string,snapshot:ResultOf<"backup.resources">) => Promise<T>, signal?: AbortSignal):Promise<T>;
  ui: UiParticipant; homeDir: string; appVersion: string; applicationDir: string;
  progress(owner:number,progress:BackupProgress):void; freezeUi(frozen:boolean):Promise<void>;
  recoveryRequired():void;
  checkpointPassword?(): Promise<string>;
  activate?(snapshot: ResultOf<"backup.resources">): Promise<{ warnings: string[]; loginRequired?: boolean; restartRequired?: boolean; generation: string }>;
  stopRuntime?(): Promise<void>;
};
export class BackupController {
  private extensionTasks = new Map<string,ExtensionTask>();
  private projects = new Map<string,{owner:number;path:string;expires:number}>();
  private sessions = new Map<string,Session>(); private scans = new Map<string,Scan>();
  private operations = new Map<string,{owner:number;abort:AbortController}>();
  private timer: ReturnType<typeof setInterval>;
  constructor(private host: Host) { this.timer=setInterval(()=>this.expire(),30_000);this.timer.unref(); }
  private expire() {
    for(const [id,s] of this.extensionTasks) if(s.expires<Date.now())this.extensionTasks.delete(id);
    for(const [id,s] of this.sessions) if(s.expires<Date.now()){s.key?.fill(0);this.sessions.delete(id);}
    for(const [id,s] of this.scans) if(s.expires<Date.now())this.scans.delete(id);
    for(const [id,s] of this.projects) if(s.expires<Date.now())this.projects.delete(id);
  }
  release(owner:number) {
    for(const [id,s] of this.extensionTasks)if(s.owner===owner)this.extensionTasks.delete(id);
    for(const [id,s] of this.sessions)if(s.owner===owner){s.key?.fill(0);this.sessions.delete(id);}
    for(const [id,s] of this.scans)if(s.owner===owner)this.scans.delete(id);
    for(const [id,s] of this.projects)if(s.owner===owner)this.projects.delete(id);
    for(const op of this.operations.values())if(op.owner===owner)op.abort.abort(new Error("Backup cancelled"));
  }
  private get<T extends {owner:number;expires:number}>(map:Map<string,T>,token:unknown,owner:number):T {
    this.expire();const s=typeof token==="string"?map.get(token):undefined;
    if(!s||s.owner!==owner||s.expires<Date.now())throw new Error("Backup selection expired; select it again");return s;
  }
  private password(value:unknown,exporting=false) {
    if(typeof value!=="string"||value.length<(exporting?8:1)||value.length>1024)throw new Error("A valid backup password is required");return value;
  }
  private async run<T>(owner:number,id:unknown,work:(options:Pick<ScanOptions,"signal"|"progress"|"operationId">)=>Promise<T>):Promise<T> {
    if(typeof id!=="string"||!id||id.length>128||this.operations.has(id)||this.operations.size>0)throw new Error("Another backup operation is in progress");
    const abort=new AbortController();this.operations.set(id,{owner,abort});
    try {return await withBackupTiming(() => work({signal:abort.signal,operationId:id,progress:p=>this.host.progress(owner,p)}), report => console.info("[backup-timing]", JSON.stringify(report)));}
    finally {this.operations.delete(id);}
  }
  async create(owner: number, input: Parameters<BackupBridge["backupCreate"]>[0]): ReturnType<BackupBridge["backupCreate"]> {
    const password = this.password(input?.password, true);
    if (password !== input.confirmPassword) throw new Error("两次输入的备份密码不一致。");
    return this.run(owner, input.operationId, async operation => {
      const outputPath = await this.host.saveArchive();
      operation.signal?.throwIfAborted();
      if (!outputPath) return { cancelled: true };
      await this.host.freezeUi(true);
      try {
        return await this.host.stopped(async (agentDir, snapshot) => {
          const projectDirs = [...new Set(snapshot.resources.flatMap(r => r.cwd ? [r.cwd] : []))];
          return createBackup({
            ...operation, agentDir, homeDir: this.host.homeDir, projectDirs,
            resourceSnapshot: snapshot.resources.map(({cwd: _cwd, ...r}) => r),
            sessionDirs: snapshot.sessionDirs, resourceWarnings: snapshot.warnings,
            uiState: validateBackupUiState(await this.host.ui.read()),
            appVersion: this.host.appVersion, sdkVersion: BACKUP_SDK_VERSION,
            applicationDir: this.host.applicationDir, outputPath, password, confirmPassword: input.confirmPassword,
          });
        }, operation.signal);
      } finally { await this.host.freezeUi(false); }
    });
  }
  async checkpoints(_owner: number): ReturnType<BackupBridge["backupListCheckpoints"]> {
    const {agentDir} = await this.host.info();
    return {checkpoints: await listCheckpoints({agentDir})};
  }
  private async activateResult(owner: number, operationId: string, agentDir: string, snapshot: ResultOf<"backup.resources">, result: BackupResult, password: string): Promise<BackupResult> {
    if (!result.committed) return result;
    this.host.progress(owner, {operationId, phase: "reload", completed: 0, total: 1});
    try {
      const health = await timeBackupPhase("runtime.activate", () => this.host.activate!(snapshot));
      if (!health.generation) throw new Error("Missing runtime generation");
      await clearRuntimeIntent(agentDir);
      this.host.progress(owner, {operationId, phase: "reload", completed: 1, total: 1});
      return {...result, runtimeVerified: true, warnings: [...result.warnings, ...health.warnings],
        loginRequired: health.loginRequired, restartRequired: health.restartRequired};
    } catch {
      if (!result.rollbackId) { this.host.recoveryRequired(); throw new Error("Recovery required: 运行配置未能加载，程序已停止，原始数据和恢复记录已保留。"); }
      this.host.progress(owner, {operationId, phase: "rollback", completed: 0, total: 1});
      try {
        await this.host.stopRuntime!();
        await restoreBackup({agentDir, homeDir: this.host.homeDir,
          archivePath: checkpointPath(agentDir, result.rollbackId), password,
          mode: "full", checkpointPassword: password,
          resourceSnapshot: snapshot.resources.map(({cwd: _cwd, ...r}) => r),
          applicationDir: this.host.applicationDir, ui: this.host.ui,
          operationId, progress: p => this.host.progress(owner, {...p, phase: "rollback"})});
        const health = await timeBackupPhase("runtime.activate", () => this.host.activate!(snapshot));
        if (!health.generation) throw new Error("Missing rollback runtime generation");
        await clearRuntimeIntent(agentDir);
      } catch {
        this.host.recoveryRequired();
        throw new Error("Recovery required: 自动回退未完成，程序已停止，原始留档和恢复记录已保留。");
      }
      throw new Error("运行配置加载失败，已自动恢复到操作前状态。");
    }
  }
  async recoverPendingRuntime(agentDir: string): Promise<boolean> {
    const pending = await readRuntimeIntent(agentDir);
    if (!pending) return false;
    this.requireSnapshotHost();
    const password = await this.host.checkpointPassword!();
    try {
      await restoreBackup({agentDir, homeDir: this.host.homeDir,
        archivePath: checkpointPath(agentDir, pending.rollbackId), password,
        mode: "full", checkpointPassword: password, applicationDir: this.host.applicationDir, ui: this.host.ui});
      const health = await this.host.activate!({resources: [], sessionDirs: [], warnings: [], sessions: []});
      if (!health.generation) throw new Error("Missing recovery generation");
      await clearRuntimeIntent(agentDir);
      return true;
    } catch {
      this.host.recoveryRequired();
      throw new Error("Recovery required: 上次恢复的自动回退未完成，原始留档已保留。");
    }
  }
  private requireSnapshotHost() {
    if (!this.host.activate || !this.host.stopRuntime || !this.host.checkpointPassword)
      throw new Error("当前版本尚未接入完整恢复服务。");
  }
  async rollback(owner: number, input: Parameters<BackupBridge["backupRollback"]>[0]): ReturnType<BackupBridge["backupRollback"]> {
    this.requireSnapshotHost();
    if (!input || typeof input.id !== "string") throw new Error("无效的回退记录。");
    // Validate the ID before acquiring a maintenance lock or touching live data.
    checkpointPath(".", input.id);
    return this.run(owner, input.operationId, async operation => {
      const password = await this.host.checkpointPassword!();
      await this.host.freezeUi(true);
      try {
        return await this.host.stopped(async (agentDir, snapshot) => {
          const file = checkpointPath(agentDir, input.id);
          let pending = false;
          try {
            const result = await restoreBackup({agentDir, homeDir: this.host.homeDir, archivePath: file, password,
              mode: "full", checkpointPassword: password, ui: this.host.ui, ...operation,
              beforeCommit: async ({rollbackId}) => { await writeRuntimeIntent(agentDir, rollbackId); pending = true; },
              resourceSnapshot: snapshot.resources.map(({cwd: _cwd, ...r}) => r), applicationDir: this.host.applicationDir});
            return await this.activateResult(owner, input.operationId, agentDir, snapshot, result, password);
          } catch (error) {
            if (pending && !(error as Error).message.includes("Recovery required")) await clearRuntimeIntent(agentDir);
            throw error;
          }
        }, operation.signal);
      } catch (error) {
        if ((error as Error).message.includes("Recovery required")) this.host.recoveryRequired();
        throw error;
      } finally { await this.host.freezeUi(false); }
    });
  }
  async selectProjects(owner:number):ReturnType<BackupBridge["backupSelectProjects"]> {
    const selected=await this.host.pickProjects();if(!selected)return {cancelled:true,projects:[]};
    return {projects: selected.map(p=>{const token=randomUUID();this.projects.set(token,{owner,path:path.resolve(p),expires:Date.now()+60*60_000});return {token,label:p};})};
  }
  async scan(owner:number,input:Parameters<BackupBridge["backupScan"]>[0]):ReturnType<BackupBridge["backupScan"]> {
    if(!input||!Array.isArray(input.projectTokens)||input.projectTokens.length>32)throw new Error("Invalid backup selection");
    const projectDirs=[...new Set(input.projectTokens.map(t=>this.get(this.projects,t,owner).path))],uiState=validateBackupUiState(input.uiState);
    return this.run(owner,input.operationId,operation=>this.host.stopped(async(agentDir,snapshot)=>{
      const resourceSnapshot=snapshot.resources.filter(r=>!r.cwd||!within(r.cwd,r.path)||within(agentDir,r.path)||within(path.join(this.host.homeDir,".agents"),r.path)||projectDirs.some(p=>within(p,r.path))).map(({cwd:_cwd,...r})=>r);
      const options:ScanOptions={agentDir,homeDir:this.host.homeDir,projectDirs,resourceSnapshot,sessionDirs:snapshot.sessionDirs,resourceWarnings:snapshot.warnings,uiState,appVersion:this.host.appVersion,sdkVersion:BACKUP_SDK_VERSION,applicationDir:this.host.applicationDir};
      const preview=await scanBackup({...options,...operation}),token=randomUUID();this.scans.set(token,{owner,expires:Date.now()+10*60_000,options,fingerprint:preview.fingerprint});return {token,preview};
    }));
  }
  async export(owner:number,input:Parameters<BackupBridge["backupExport"]>[0]):ReturnType<BackupBridge["backupExport"]> {
    const password=this.password(input?.password,true);if(password!==input.confirmPassword)throw new Error("Passwords do not match");
    const scan=this.get(this.scans,input.token,owner);
    return this.run(owner,input.operationId,async operation=>{
      const outputPath=await this.host.saveArchive();operation.signal?.throwIfAborted();if(!outputPath)return {cancelled:true};
      await this.host.freezeUi(true);
      let result;
      try { result=await this.host.stopped(async(agentDir,snapshot)=>{
        if(agentDir!==scan.options.agentDir)throw new Error("Agent directory changed; scan again");
        if(JSON.stringify(validateBackupUiState(await this.host.ui.read()))!==JSON.stringify(scan.options.uiState ?? {}))throw new Error("Interface preferences changed; scan again");
        const projectDirs=scan.options.projectDirs??[];
        const additional=snapshot.resources.filter(r=>!r.cwd||!within(r.cwd,r.path)||within(agentDir,r.path)||within(path.join(this.host.homeDir,".agents"),r.path)||projectDirs.some(p=>within(p,r.path))).map(({cwd:_cwd,...r})=>r);
        const options:ScanOptions={...scan.options,resourceSnapshot:[...(scan.options.resourceSnapshot??[]),...additional],sessionDirs:[...new Set([...(scan.options.sessionDirs??[]),...snapshot.sessionDirs])],resourceWarnings:[...new Set([...(scan.options.resourceWarnings??[]),...snapshot.warnings])]};
        const fresh=await scanBackup({...options,...operation});
        if(fresh.warnings.length&&!input.acknowledgeWarnings)throw new Error("Confirm the external-resource and dependency warnings before export");
        return createBackup({...options,...operation,password,confirmPassword:input.confirmPassword,outputPath,expectedFingerprint:scan.fingerprint});
      }); } finally { await this.host.freezeUi(false); }
      this.scans.delete(input.token);return result;
    });
  }
  async inspect(owner:number,input:Parameters<BackupBridge["backupInspect"]>[0]):ReturnType<BackupBridge["backupInspect"]> {
    if(input?.kind==="select") {
      const file=await this.host.pickArchive();if(!file)return {cancelled:true};
      const s=await fs.lstat(file);if(!s.isFile()||s.isSymbolicLink())throw new Error("Select a regular backup file");
      const token=randomUUID();this.sessions.set(token,{owner,file,expires:Date.now()+10*60_000,mappings:Object.create(null)});return {token,name:path.basename(file)};
    }
    if(input?.kind!=="unlock")throw new Error("Invalid backup inspection");
    const s=this.get(this.sessions,input.token,owner),password=this.password(input.password);
    return this.run(owner,input.operationId,async operation=>{
      s.key?.fill(0);s.key=undefined;s.inspection=undefined;s.fingerprint=undefined;
      const decoded=await timeBackupPhase("restore.archive", () => readArchive({archivePath:s.file,password,...operation}));
      try {
        operation.signal?.throwIfAborted();
        const info=await this.host.info();
        operation.signal?.throwIfAborted();
        const preview=inspectRestorePlan({manifest:decoded.manifest,agentDir:info.agentDir,homeDir:this.host.homeDir,mappings:s.mappings});
        operation.progress?.({operationId:operation.operationId??"",phase:"plan",completed:preview.resources.length,total:preview.resources.length});
        operation.signal?.throwIfAborted();
        this.get(this.sessions,input.token,owner);
        const {key,...inspection}=decoded;s.key=key;s.inspection=inspection;s.expires=Date.now()+10*60_000;s.fingerprint=preview.fingerprint;
        return {token:input.token,preview,legacy:inspection.legacy};
      }catch(error){decoded.key.fill(0);throw error;}
    });
  }
  async map(owner:number,input:Parameters<BackupBridge["backupSelectMappingTarget"]>[0]):ReturnType<BackupBridge["backupSelectMappingTarget"]> {
    if(this.operations.size)throw new Error("Backup operation in progress");
    const s=this.get(this.sessions,input?.token,owner),r=s.inspection?.manifest.roots.find(r=>r.id===input.rootId);
    if(!r||!["project","external"].includes(r.kind))throw new Error("Only authorized project/external roots can be remapped");
    throw new Error("恢复目标由备份清单自动确定，外部资源导入到应用受管目录。");
  }
  async restore(owner:number,input:Parameters<BackupBridge["backupRestore"]>[0]):ReturnType<BackupBridge["backupRestore"]> {
    const s=this.get(this.sessions,input?.token,owner);
    if(!s.inspection||!s.key||input.planFingerprint!==s.fingerprint)throw new Error("Invalid restore plan; unlock the archive again");
    if (input.mode !== undefined && !["full", "merge"].includes(input.mode)) throw new Error("Invalid restore mode");
    const mode = input.mode ?? "full";
    this.requireSnapshotHost();
    if (mode === "full" && !s.inspection.manifest.snapshot?.complete) throw new Error("旧版备份仅支持合并导入。");
    try {return await this.run(owner,input.operationId,async operation=>{
      const password = await this.host.checkpointPassword!();
      await this.host.freezeUi(true);
      try {return await this.host.stopped(async (agentDir, snapshot)=>{
        let pending = false;
        try {
          let bindings: ArchiveExtensionBinding[] = [];
          const result = await restoreBackup({agentDir,homeDir:this.host.homeDir,archivePath:s.file,key:s.key,archiveHash:s.inspection!.archiveHash,mappings:s.mappings,
            mode,checkpointPassword:password,onExtensionBindings: value=>{bindings=value;},
            beforeCommit: async ({rollbackId}: {rollbackId: string}) => { await writeRuntimeIntent(agentDir, rollbackId); pending = true; },
            resourceSnapshot:snapshot.resources.map(({cwd:_cwd,...r})=>r),applicationDir:this.host.applicationDir,
            ui:this.host.ui,...operation});
          const activated = await this.activateResult(owner,input.operationId,agentDir,snapshot,result,password);
          const items: ExtensionTask["items"] = [];
          for(const binding of bindings){
            const resource=s.inspection!.manifest.resources.find(resource=>resource.id===binding.id)!;
            const extension=binding.extension??{kind:"local" as const,name:resource.label,source:"local:unresolved",scope:"unknown"};
            if(!items.some(item=>sameExtension(item.extension,extension) && item.unresolved===binding.unresolved))items.push({id:binding.id,extension,declaration:binding.declaration,unresolved:binding.unresolved,reason:binding.reason});
          }
          if (!items.length || !activated.committed) return activated;
          const taskId=randomUUID(),task:ExtensionTask={owner,expires:Date.now()+60*60_000,agentDir,items,result:{...activated,extensionTaskId:taskId,extensions:[]}};
          this.extensionTasks.set(taskId,task);
          return this.installExtensions(owner,input.operationId,task,items.map(item=>item.id),snapshot,password,operation.signal);
        }
        catch(error){
          if((error as Error).message.includes("Recovery required"))this.host.recoveryRequired();
          else if (pending) await clearRuntimeIntent(agentDir);
          throw error;
        }
      }, operation.signal);}finally{await this.host.freezeUi(false);}
    });}finally{s.key?.fill(0);this.sessions.delete(input.token);}
  }
  private async installExtensions(owner: number, operationId: string, task: ExtensionTask, ids: string[], snapshot: ResultOf<"backup.resources">, password: string, signal?: AbortSignal): Promise<BackupResult> {
    const results=new Map((task.result.extensions??[]).map(result=>[result.id,result]));
    let completed=0;
    for(const item of task.items){
      if(!ids.includes(item.id))continue;
      const base={id:item.id,name:item.extension.name};
      const installed=await installedExtensions(task.agentDir);
      if(installed.some(local=>sameExtension(local.extension,item.extension))){results.set(item.id,{...base,status:"skipped"});continue;}
      if(item.unresolved){results.set(item.id,{...base,status:"unresolved",message:item.reason==="dependencies"?"本地扩展源码已保留，依赖需要单独安装。":"扩展来源或声明归属无法唯一确认。",retryable:false});continue;}
      if(item.extension.scope!=="agent"){results.set(item.id,{...base,status:"unresolved",message:"项目扩展尚未安装，未改动全局扩展。",retryable:false});continue;}
      if(!installableExtension(item.extension)){results.set(item.id,{...base,status:"unresolved",message:"缺少可安全安装的固定来源或版本。",retryable:false});continue;}
      if(signal?.aborted){results.set(item.id,{...base,status:"failed",message:"扩展安装已取消。",retryable:true});continue;}
      this.host.progress(owner,{operationId,phase:"install",completed,total:ids.length,resource:item.extension.name});
      let prepared: Awaited<ReturnType<typeof prepareExtension>> | undefined, rollbackId: string | undefined, stopped=false;
      try{
        const settingsFile=path.join(task.agentDir,"settings.json"),settings=await readExtensionJson(settingsFile);
        if(!settings&&await fs.lstat(settingsFile).catch(()=>undefined))throw new Error("Invalid local settings");
        prepared=await prepareExtension(task.agentDir,item.extension,signal,this.host.extensionRunner);
        signal?.throwIfAborted();
        // Recheck immediately before publishing a declaration, including disabled packages.
        if((await installedExtensions(task.agentDir)).some(local=>sameExtension(local.extension,item.extension))){await prepared.discard();prepared=undefined;results.set(item.id,{...base,status:"skipped"});continue;}
        await this.host.stopRuntime!();stopped=true;
        const previous=await readExtensionJson(settingsFile)??{};
        const registry=previous.backupExtensionSources&&typeof previous.backupExtensionSources==="object"&&!Array.isArray(previous.backupExtensionSources)?previous.backupExtensionSources as Record<string,unknown>:{};
        const packages=Array.isArray(previous.packages)?previous.packages:[];
        const next={...previous,packages:[...packages,replaceExtensionSource(item.declaration??item.extension.source,prepared.runtimePath)],backupExtensionSources:{...registry,[prepared.runtimePath]:{...item.extension,directory:prepared.directory}}};
        await commitExtensionSettings(task.agentDir,next,password,async id=>{rollbackId=id;await writeRuntimeIntent(task.agentDir,id);});
        const health=await this.host.activate!(snapshot);
        if(!health.generation || health.warnings.some(warning=>["Some extensions could not be loaded cleanly.","Some extensions reported configuration issues.","Some extensions failed during session initialization.","Some persistent sessions failed extension initialization.","Some restored resource snapshots could not be inspected."].includes(warning)))throw new Error("Extension activation failed");
        await clearRuntimeIntent(task.agentDir);
        results.set(item.id,{...base,status:"installed"});
      }catch(error){
        if((error as {code?:string}).code==="EXTENSION_CLEANUP_FAILED"){this.host.recoveryRequired();throw new Error("Recovery required: 扩展安装进程未能安全停止，临时目录已保留。");}
        if(stopped){
          try{
            await this.host.stopRuntime!();
            if(rollbackId)await restoreBackup({agentDir:task.agentDir,homeDir:this.host.homeDir,archivePath:checkpointPath(task.agentDir,rollbackId),password,checkpointPassword:password,mode:"full",ui:this.host.ui});
            if(prepared){await prepared.discard();prepared=undefined;}
            const health=await this.host.activate!(snapshot);if(!health.generation)throw new Error("Rollback activation failed");
            await clearRuntimeIntent(task.agentDir);
          }catch{this.host.recoveryRequired();throw new Error("Recovery required: 扩展恢复回退未完成，恢复记录已保留。");}
        }else if(prepared){await prepared.discard();prepared=undefined;}
        results.set(item.id,{...base,status:"failed",message:"扩展安装或加载失败，可单项重试。",retryable:true});
      }
      completed++;
      this.host.progress(owner,{operationId,phase:"install",completed,total:ids.length});
    }
    task.result={...task.result,extensions:task.items.map(item=>results.get(item.id)??{id:item.id,name:item.extension.name,status:"unresolved" as const,message:"扩展尚未安装。",retryable:true})};
    return task.result;
  }
  async retryExtensions(owner:number,input:Parameters<BackupBridge["backupRetryExtensions"]>[0]):ReturnType<BackupBridge["backupRetryExtensions"]>{
    if(!input||!Array.isArray(input.extensionIds)||input.extensionIds.length>1000||input.extensionIds.some(id=>typeof id!=="string"))throw new Error("无效的扩展重试请求。");
    const task=this.get(this.extensionTasks,input.taskId,owner);
    if(input.extensionIds.some(id=>!task.items.some(item=>item.id===id)))throw new Error("无效的扩展重试请求。");
    this.requireSnapshotHost();
    return this.run(owner,input.operationId,async operation=>{
      const info=await this.host.info();if(info.agentDir!==task.agentDir)throw new Error("扩展恢复任务已失效。");
      const ids=[...new Set(input.extensionIds)].filter(id=>!["installed","skipped"].includes(task.result.extensions?.find(r=>r.id===id)?.status??""));
      await this.host.freezeUi(true);
      try{return await this.host.stopped(async(agentDir,snapshot)=>this.installExtensions(owner,input.operationId,task,ids,snapshot,await this.host.checkpointPassword!(),operation.signal),operation.signal);}
      finally{await this.host.freezeUi(false);}
    });
  }
  async cancel(owner:number,input:Parameters<BackupBridge["backupCancel"]>[0]) {
    if(input?.operationId){const op=this.operations.get(input.operationId);if(op?.owner===owner)op.abort.abort(new Error("Backup cancelled"));}
    if(input?.token){const s=this.sessions.get(input.token);if(s?.owner===owner){s.key?.fill(0);this.sessions.delete(input.token);}const scan=this.scans.get(input.token);if(scan?.owner===owner)this.scans.delete(input.token);}
  }
}
