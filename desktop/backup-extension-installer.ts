import fs from "node:fs/promises";
import path from "node:path";
import {randomUUID} from "node:crypto";
import {spawn} from "node:child_process";
import {resolvePackageManagerCommand} from "../lib/npx.ts";
import {terminateProcessTree} from "./process-tree.ts";
import {installableExtension, type BackupExtension} from "../shared/backup-extension-rules.ts";
import {readExtensionJson, gitCommit} from "../lib/backup/extensions.ts";
import {checkParents, checkIdentity, verifyParents, renameNoReplace, syncDirectory} from "../lib/backup/platform.ts";
import {ensurePrivateDirectory} from "../lib/backup/transaction.ts";

export type ExtensionRunner = (command: string, args: string[], options: {cwd: string; env: NodeJS.ProcessEnv; signal?: AbortSignal; timeout: number; shell: false}) => Promise<void>;
export function createExtensionCommandRunner(terminate: typeof terminateProcessTree = terminateProcessTree): ExtensionRunner {
  return (command, args, options) => new Promise((resolve, reject) => {
    options.signal?.throwIfAborted();
    if (!Number.isSafeInteger(options.timeout) || options.timeout <= 0 || options.timeout > 120_000) {
      throw new Error("Invalid extension command timeout");
    }
    let cancelled = false, stopping: Promise<void> | undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const createdAfter = Date.now();
    // Never buffer or publish package-manager output, which may contain credentials.
    const child = spawn(command, args, { cwd: options.cwd, env: options.env, shell: false, windowsHide: true, stdio: "ignore" });
    const createdBefore = Date.now();
    const closed = new Promise<void>(done => child.once("close", () => done()));
    const detach = () => { clearTimeout(timer); options.signal?.removeEventListener("abort", abort); };
    const stop = () => {
      if (stopping) return;
      cancelled = true;
      detach();
      stopping = Promise.resolve().then(async () => {
        if (child.pid !== undefined) await terminate(child.pid, 6000, {
          createdAfter, createdBefore, isCurrent: () => child.exitCode === null && child.signalCode === null,
        });
        let closeTimer: ReturnType<typeof setTimeout> | undefined;
        try {
          await Promise.race([closed, new Promise<never>((_resolve, fail) => {
            closeTimer = setTimeout(() => fail(new Error("Extension process did not close")), 1000);
          })]);
        } finally { clearTimeout(closeTimer); }
      });
      void stopping.then(() => reject(new Error("Extension installation stopped")), () => {
        try { child.kill("SIGKILL"); } catch {}
        reject(Object.assign(new Error("Extension process cleanup failed"), { code: "EXTENSION_CLEANUP_FAILED" }));
      });
    };
    const abort = () => stop();
    child.once("error", () => { if (!cancelled) { detach(); reject(new Error("Extension command failed")); } });
    child.once("close", code => {
      if (cancelled) return;
      detach();
      if (code === 0) resolve(); else reject(new Error("Extension command failed"));
    });
    timer = setTimeout(stop, options.timeout);
    options.signal?.addEventListener("abort", abort, { once: true });
    if (options.signal?.aborted) stop();
  });
}
export const runExtensionCommand = createExtensionCommandRunner();
export type PreparedExtension = {directory: string; runtimePath: string; discard(): Promise<void>};
/** Only a private operation directory is writable by the package manager. */
export async function prepareExtension(agentDir: string, item: BackupExtension, signal?: AbortSignal, runner: ExtensionRunner=runExtensionCommand): Promise<PreparedExtension> {
  if(item.scope!=="agent"||!installableExtension(item))throw new Error("Unresolved extension source");
  signal?.throwIfAborted();
  const managed=path.join(agentDir,"backup-managed");await ensurePrivateDirectory(managed);
  const parent=path.join(managed,"extensions");await ensurePrivateDirectory(parent);
  const id=randomUUID(),work=path.join(agentDir,".backup-restore-install-"+id),output=path.join(parent,id);
  await ensurePrivateDirectory(work);
  const workIdentity=await fs.lstat(work),parentWitness=await checkParents(parent);
  const cache=path.join(work,"cache"),payload=path.join(work,"payload"),userconfig=path.join(work,"npmrc");
  await ensurePrivateDirectory(cache);await ensurePrivateDirectory(payload);await fs.writeFile(userconfig,"",{mode:0o600});
  const env: NodeJS.ProcessEnv={PATH:process.env.PATH,SystemRoot:process.env.SystemRoot,TEMP:work,TMP:work,HOME:work,USERPROFILE:work,ELECTRON_RUN_AS_NODE:"1",NPM_CONFIG_USERCONFIG:userconfig,NPM_CONFIG_GLOBALCONFIG:userconfig,NPM_CONFIG_CACHE:cache,NPM_CONFIG_REGISTRY:"https://registry.npmjs.org/",NPM_CONFIG_IGNORE_SCRIPTS:"true",NPM_CONFIG_FETCH_RETRIES:"0",NPM_CONFIG_FETCH_TIMEOUT:"30000",GIT_CONFIG_NOSYSTEM:"1",GIT_CONFIG_GLOBAL:userconfig,GIT_ALLOW_PROTOCOL:"https",GIT_TERMINAL_PROMPT:"0",GIT_CONFIG_COUNT:"2",GIT_CONFIG_KEY_0:"core.hooksPath",GIT_CONFIG_VALUE_0:path.join(work,"no-hooks"),GIT_CONFIG_KEY_1:"protocol.file.allow",GIT_CONFIG_VALUE_1:"never"};
  let published=false, cleanupUnsafe=false;
  let publishedIdentity: {dev:number;ino:number} | undefined;
  const run=async(command:string,args:string[],cwd=work)=>{
    await checkIdentity(work,{dev:workIdentity.dev,ino:workIdentity.ino});
    await checkParents(cwd);
    await runner(command,args,{cwd,env,signal,timeout:120000,shell:false});
    await checkIdentity(work,{dev:workIdentity.dev,ino:workIdentity.ino});
    await checkParents(payload);
  };
  try {
    if(item.kind==="npm"){
      const command=resolvePackageManagerCommand("npm",["install","--global=false","--prefix",payload,"--ignore-scripts","--no-audit","--no-fund","--cache",cache,"--userconfig",userconfig,"--registry=https://registry.npmjs.org/","--save-exact","--",item.name+"@"+item.version]);
      await run(command.command,command.args,payload);
      const pkg=await readExtensionJson(path.join(payload,"node_modules",item.name,"package.json"));
      if(pkg?.name!==item.name||pkg.version!==item.version)throw new Error("Installed identity mismatch");
    } else {
      await run("git",["-c","protocol.allow=never","-c","protocol.https.allow=always","clone","--no-checkout","--no-recurse-submodules","--",item.source,payload]);
      await run("git",["-c","core.hooksPath="+path.join(work,"no-hooks"),"checkout","--detach",item.version!,"--"],payload);
      if(await gitCommit(payload)!==item.version)throw new Error("Git identity mismatch");
      const pkg=await readExtensionJson(path.join(payload,"package.json"));
      // A fixed Git source can require dependencies; install only a captured lockfile.
      if(pkg?.dependencies||pkg?.optionalDependencies){
        if(!await fs.lstat(path.join(payload,"package-lock.json")).catch(()=>undefined))throw new Error("Git dependency lock unavailable");
        const cmd=resolvePackageManagerCommand("npm",["ci","--global=false","--prefix",payload,"--ignore-scripts","--no-audit","--no-fund","--cache",cache,"--userconfig",userconfig,"--registry=https://registry.npmjs.org/"]);await run(cmd.command,cmd.args,payload);
      }
    }
    signal?.throwIfAborted();
    const runtime=item.kind==="npm"?path.join(payload,"node_modules",item.name):payload;
    await checkParents(runtime);
    const owned=await fs.lstat(payload);publishedIdentity={dev:owned.dev,ino:owned.ino};
    await verifyParents(parentWitness);await renameNoReplace(payload,output);published=true;await checkIdentity(output,{dev:owned.dev,ino:owned.ino});await syncDirectory(parent);
    return {directory:output,runtimePath:item.kind==="npm"?path.join(output,"node_modules",item.name):output,discard:async()=>{await checkParents(parent);await checkIdentity(output,{dev:owned.dev,ino:owned.ino});await fs.rm(output,{recursive:true,force:true});}};
  } catch(error){
    cleanupUnsafe=(error as {code?: string}).code==="EXTENSION_CLEANUP_FAILED";
    if(published&&publishedIdentity){
      try{await verifyParents(parentWitness);await checkIdentity(output,publishedIdentity);await fs.rm(output,{recursive:true,force:true});}
      catch{cleanupUnsafe=true;throw Object.assign(new Error("Extension directory cleanup failed"),{code:"EXTENSION_CLEANUP_FAILED"});}
    }
    throw error;
  }
  finally{if(!cleanupUnsafe){await checkIdentity(work,{dev:workIdentity.dev,ino:workIdentity.ino});await fs.rm(work,{recursive:true,force:true});}}
}
