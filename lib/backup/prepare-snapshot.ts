import fs from "node:fs/promises";
import { preserveExtensionConfig } from "../../shared/backup-extension-rules.ts";
import path from "node:path";
import {randomUUID} from "node:crypto";
import type {BackupManifest, BackupResource, Collection} from "./types.ts";
import {checkParents, copyPrivate, digest, fileState, within} from "./platform.ts";
import {restoreStateFiles} from "./restore-state.ts";
import {resolveSource} from "./source-paths.ts";
import {remapStagedPaths} from "./remap.ts";
import {IDENTITY_FILE, UNAVAILABLE_DIR, combineConfig, isMixedConfig} from "./snapshot-rules.ts";
import {UUID, type IdentityCatalog, type CatalogItem} from "./identities.ts";
import {commandAvailable, invalidMcpServer, invalidProvider} from "./config-shapes.ts";
import {entityScope,indexConfigEntities,object,planEntityMerge,rewriteAgentFrontmatter,rewriteEntityConfig,type EntityMapping} from "./entities.ts";

export async function writeStaged(manifest: BackupManifest, stage: string, index: number, bytes: Buffer) {
  const h=await fs.open(path.join(stage,String(index)),"w",0o600);try{await h.writeFile(bytes);await h.sync();}finally{await h.close();}
  manifest.entries[index].size=bytes.length;manifest.entries[index].sha256=digest(bytes);
}
async function parse(file: string): Promise<unknown> {try{const stat=await fs.lstat(file);if(!stat.isFile()||stat.isSymbolicLink()||stat.size>16*1024*1024)return;return JSON.parse(await fs.readFile(file,"utf8"));}catch{return undefined;}}
function sourceCatalog(value: unknown): IdentityCatalog {
  if(!object(value))return {version:1,items:[],entities:[]};
  const catalog:IdentityCatalog={version:1,items:Array.isArray(value.items)?value.items:[],entities:Array.isArray(value.entities)?value.entities:[]};
  if(catalog.items.some(i=>!object(i)||typeof i.id!=="string"||!UUID.test(i.id)||typeof i.path!=="string"||i.unavailable&&(!object(i.unavailable)||typeof i.unavailable.reason!=="string"||typeof i.unavailable.originalTarget!=="string"||typeof i.unavailable.originalRelativePath!=="string"||typeof i.unavailable.originalRootKind!=="string"||typeof i.unavailable.originalKind!=="string"))||catalog.entities!.some(e=>!object(e)||typeof e.id!=="string"||!UUID.test(e.id)||!["provider","model","mcp"].includes(e.type)||typeof e.key!=="string"||typeof e.scope!=="string"||(e.parentId!==undefined&&!UUID.test(e.parentId))||["businessId","sourceId","signature","branch","unavailable"].some(key=>Object.hasOwn(e,key)&&typeof (e as unknown as Record<string,unknown>)[key]!=="string")))throw new Error("Invalid snapshot identity payload");
  return catalog;
}
export async function prepareSnapshot(o:{agentDir:string;mode:"full"|"merge";preserveExtensionSettings?:boolean},original:BackupManifest,stage:string,current:Collection,roots:Record<string,string>,passthrough=new Set<string>(),originalTargets=new Map<string,string>()){
  const currentCatalog=sourceCatalog(JSON.parse(current.entries.find(e=>e.relativePath===IDENTITY_FILE)!.data!.toString()));
  const sourceIndex=original.entries.findIndex(e=>e.relativePath===IDENTITY_FILE&&original.roots.find(r=>r.id===e.rootId)?.kind==="agent");
  if(sourceIndex>=0&&original.entries[sourceIndex].size>16*1024*1024)throw new Error("Oversized snapshot identity payload");
  const source=sourceCatalog(sourceIndex>=0?await parse(path.join(stage,String(sourceIndex))):undefined);
  const restoreTargets=new Map(original.resources.map(resource=>[resource.id,path.resolve(roots[resource.rootId],resource.relativePath)]));
  const currentRoots=new Map(current.manifest.roots.map(r=>[r.id,r]));
  const currentTargets=new Map(current.manifest.resources.map(r=>[path.resolve(currentRoots.get(r.rootId)!.originalPath,r.relativePath).toLowerCase(),r]));
  const destinations=new Map<string,string>(),bindings:[string,string][]=[];
  for(const resource of original.resources){const root=original.roots.find(r=>r.id===resource.rootId)!;let relative=resource.relativePath;
    if(o.mode==="merge"&&!["settings","models","auth","configuration","package"].includes(resource.kind)){
      const same=resource.stableId&&current.manifest.resources.find(r=>r.stableId===resource.stableId&&within(roots[root.id],path.resolve(currentRoots.get(r.rootId)!.originalPath,r.relativePath)));
      if(same)relative=path.relative(roots[root.id],path.resolve(currentRoots.get(same.rootId)!.originalPath,same.relativePath)).split(path.sep).join("/");
      else{const local=currentTargets.get(path.resolve(roots[root.id],relative).toLowerCase());if(local&&local.stableId!==resource.stableId){
        const id=resource.stableId??randomUUID();
        relative=resource.kind==="instructions"&&root.kind!=="external"?UNAVAILABLE_DIR+"/"+id+"/"+path.posix.basename(relative):relative+"-backup-"+id.slice(0,8);
        if(await fs.lstat(path.join(roots[root.id],relative)).then(()=>true,e=>{if(e.code==="ENOENT")return false;throw e;}))throw new Error("Merge destination already exists");
      }}
    }
    destinations.set(resource.id,relative);if(root.originalPath)bindings.push([resolveSource(root.originalPath,resource.relativePath),path.resolve(roots[root.id],relative)]);
    const entryIndex=original.entries.findIndex(e=>e.resourceId===resource.id&&isMixedConfig(e.relativePath));
    if(entryIndex>=0&&!passthrough.has(resource.id)){const value=await parse(path.join(stage,String(entryIndex)));indexConfigEntities(source,"archive:"+original.archiveId,original,resource,value);}
  }
  // A renamed local root may still own the exact file being merged. Match its
  // accounts by physical configuration target before planning name collisions.
  if (o.mode === "merge") {
    const scopesByEntity = new Map<string, string>();
    for (const resource of original.resources) {
      if (passthrough.has(resource.id) || !["settings", "models", "auth", "configuration"].includes(resource.kind)) continue;
      const target = path.resolve(roots[resource.rootId], resource.relativePath);
      const local = currentTargets.get(target.toLowerCase());
      if (!local) continue;
      const localScope = entityScope(current.manifest, local), incomingScope = entityScope(original, resource);
      if (localScope === incomingScope) continue;
      const entry = current.entries.find(entry => entry.resourceId === local.id && entry.source === target);
      if (!entry?.source) continue;
      const value = await parse(entry.source);
      const indexed = structuredClone(currentCatalog);
      const claimed = indexConfigEntities(indexed, o.agentDir, current.manifest, local, value);
      for (const id of claimed ?? []) {
        const key = localScope + "\0" + id, previous = scopesByEntity.get(key);
        if (previous && previous !== incomingScope) throw new Error("Conflicting configuration entity target scopes");
        scopesByEntity.set(key, incomingScope);
      }
    }
    for (const entity of currentCatalog.entities ?? []) entity.scope = scopesByEntity.get(entity.scope + "\0" + entity.id) ?? entity.scope;
  }
  const scopes=new Map<string,EntityMapping>();
  for(const scope of new Set((source.entities??[]).map(e=>e.scope))){const definitions=new Set<string>();
    for(const [index,entry]of original.entries.entries())if(!passthrough.has(entry.resourceId)&&path.posix.basename(entry.relativePath)==="models.json"&&entityScope(original,original.resources.find(r=>r.id===entry.resourceId)!)===scope){const value=await parse(path.join(stage,String(index)));if(object(value)&&object(value.providers))for(const key of Object.keys(value.providers))definitions.add(key);}
    scopes.set(scope,planEntityMerge(source,currentCatalog,scope,o.mode,definitions));
  }
  const decisions=original.resources.map(r=>({resourceId:r.id,conflict:"replace" as const,activation:"enable" as const}));
  const manifest=await remapStagedPaths(original,stage,roots,decisions,bindings,true);
  const uiMapping=scopes.get("agent");
  if(uiMapping&&manifest.uiState?.["pi-model-favorites"]){try{const favorites=JSON.parse(manifest.uiState["pi-model-favorites"]);if(Array.isArray(favorites)&&favorites.every(v=>typeof v==="string"))manifest.uiState["pi-model-favorites"]=JSON.stringify((rewriteEntityConfig({modelFavorites:favorites},"preferences",uiMapping) as Record<string,unknown>).modelFavorites);}catch{}}
  let agentRoot=manifest.roots.find(r=>r.kind==="agent");if(!agentRoot){agentRoot={id:"agent-"+randomUUID(),kind:"agent",label:"Application environment",originalPath:o.agentDir};manifest.roots.push(agentRoot);roots[agentRoot.id]=path.resolve(o.agentDir);}
  const quarantineRecords=new Map<string,CatalogItem["unavailable"]>();
  const priorUnavailable=new Map(source.items.filter(i=>i.unavailable).map(i=>[i.id,i.unavailable!]));
  for(const entry of manifest.entries){const resource=original.resources.find(r=>r.id===entry.resourceId)!;entry.relativePath=destinations.get(resource.id)!+entry.relativePath.slice(resource.relativePath.length);entry.path=entry.rootId+"/"+entry.relativePath;}
  for(const resource of manifest.resources)resource.relativePath=destinations.get(resource.id)!;
  const platformMatches=original.snapshot?.platform?.os===process.platform&&original.snapshot.platform.arch===process.arch;
  const reasons=new Map<string,string>();
  for(const resource of manifest.resources){const old=priorUnavailable.get(resource.stableId??"");if(old)reasons.set(resource.id,old.reason);else if(resource.availability!=="offlineReady")reasons.set(resource.id,"Resource dependency or reference unavailable: "+resource.label);if(resource.relativePath.startsWith(UNAVAILABLE_DIR+"/")&&!old)reasons.set(resource.id,"Independent instruction retained outside active discovery");}
  for(const [index,entry]of manifest.entries.entries()){
    let incompatible=/\.(?:node|dll|so(?:\.\d+)*|dylib|exe)$/i.test(entry.relativePath)&&!platformMatches;
    if(/(?:^|\/)package\.json$/.test(entry.relativePath)&&entry.size<1024*1024){const pkg=await parse(path.join(stage,String(index)));if(!object(pkg))reasons.set(entry.resourceId,"Invalid package configuration retained");else{const permits=(values:unknown,actual:string)=>!Array.isArray(values)||!values.includes("!"+actual)&&(!values.some(v=>typeof v==="string"&&!v.startsWith("!"))||values.includes(actual)||values.includes("any"));incompatible ||= !permits(pkg.os,process.platform)||!permits(pkg.cpu,process.arch);}}
    if(incompatible)reasons.set(entry.resourceId,"Platform-specific content is incompatible with this runtime");
  }
  const inactiveTargets=[...reasons.keys()].flatMap(id=>{const resource=manifest.resources.find(r=>r.id===id)!;return [path.resolve(roots[resource.rootId],resource.relativePath)];});
  const stagedPaths=new Set(manifest.entries.filter(e=>!reasons.has(e.resourceId)).map(e=>path.resolve(roots[e.rootId],e.relativePath).toLowerCase()));
  const plannedPath=(candidate:string)=>stagedPaths.has(path.resolve(candidate).toLowerCase())||[...stagedPaths].some(file=>within(path.resolve(candidate).toLowerCase(),file));
  const nextCatalog:IdentityCatalog={version:1,items:o.mode==="merge"?structuredClone(currentCatalog.items):[],entities:o.mode==="merge"?structuredClone(currentCatalog.entities??[]):[]};
  for(const [scope,mapping]of scopes){nextCatalog.entities=nextCatalog.entities!.filter(e=>e.scope!==scope);nextCatalog.entities!.push(...mapping.entities);}
  const originalCount=manifest.entries.length;
  const occupiedIds=new Set([...manifest.resources.map(r=>r.stableId),...currentCatalog.items.map(i=>i.id),...source.items.map(i=>i.id)].filter((id):id is string=>!!id).map(id=>id.toLowerCase()));
  const freshId=async()=>{for(;;){const id=randomUUID();if(occupiedIds.has(id))continue;const target=path.join(o.agentDir,UNAVAILABLE_DIR,id);if(await fs.lstat(target).then(()=>true,e=>{if(e.code==="ENOENT")return false;throw e;}))continue;occupiedIds.add(id);return id;}};
  const resourceId=(id:string)=>{let value="resource-"+id;while(manifest.resources.some(r=>r.id===value))value="retained-"+randomUUID();return value;};
  const signature=(resource:BackupResource)=>manifest.entries.filter(e=>e.resourceId===resource.id).map(e=>[e.relativePath.slice(resource.relativePath.length+1),e.size,e.sha256]).sort((a,b)=>String(a[0]).localeCompare(String(b[0])));
  const retainedLocals=new Map<string,BackupResource>();
  const retainLocal=async(item:CatalogItem)=>{
    if(retainedLocals.has(item.id))return retainedLocals.get(item.id)!;
    let local=current.manifest.resources.find(r=>r.stableId===item.id&&path.resolve(currentRoots.get(r.rootId)!.originalPath,r.relativePath)===path.resolve(item.path));
    const relative=path.relative(o.agentDir,item.path).split(path.sep).join("/");
    if(item.rootKind!=="agent"||relative!==UNAVAILABLE_DIR+"/"+item.id)return;
    let entries=restoreStateFiles(current).filter(e=>e.resourceId===local?.id).map(entry=>({...entry,sha256:current.entries.find(e=>e.path===entry.path)?.sha256}));
    if(!local){
      // Merge scans only incoming targets. A catalog candidate is limited to the
      // single configuration document produced by preserveRaw, never a directory merge.
      if(!await fs.lstat(item.path).then(()=>true,e=>{if(e.code==="ENOENT")return false;throw e;}))return;
      await checkParents(item.path);
      const names=await fs.readdir(item.path,{withFileTypes:true});
      if(names.length!==1||!names[0].isFile()||names[0].isSymbolicLink()||names[0].name!==path.posix.basename(item.unavailable!.originalRelativePath))return;
      const relativePath=relative+"/"+names[0].name,source=path.join(item.path,names[0].name),state=await fileState(source);if(!state)return;
      local={id:"local-"+item.id,stableId:item.id,rootId:agentRoot!.id,relativePath:relative,label:names[0].name,kind:item.unavailable!.originalKind as BackupResource["kind"],executable:false,sensitive:true,availability:"offlineReady"};
      entries=[{path:agentRoot!.id+"/"+relativePath,rootId:agentRoot!.id,resourceId:local.id,relativePath,kind:local.kind,source,size:state.size,dev:state.dev,ino:state.ino,mtimeMs:state.mtimeMs,ctimeMs:state.ctimeMs,sha256:state.hash}];
    }
    if(!entries.length)return;
    const files=await Promise.all(entries.map(async entry=>{
      if(!entry.source)throw new Error("Previous quarantine source unavailable");
      const state=await fileState(entry.source);
      if(!state||state.size!==entry.size||entry.sha256&&state.hash!==entry.sha256||["dev","ino","mtimeMs","ctimeMs"].some(key=>entry[key as keyof typeof entry]!==undefined&&entry[key as keyof typeof entry]!==state[key as keyof typeof state]))throw new Error("Previous quarantine source changed");
      return {entry,state};
    }));
    const localSignature=files.map(({entry,state})=>[entry.relativePath.slice(local.relativePath.length+1),state.size,state.hash]).sort((a,b)=>String(a[0]).localeCompare(String(b[0])));
    const collision=manifest.resources.find(r=>r.stableId===item.id||path.resolve(roots[r.rootId],r.relativePath)===path.resolve(item.path));
    if(collision){
      const prior=priorUnavailable.get(collision.stableId??"");
      if(prior?.sourceId&&prior.sourceId===item.unavailable?.sourceId&&JSON.stringify(signature(collision))===JSON.stringify(localSignature)){retainedLocals.set(item.id,collision);return collision;}
      const archived=signature(collision);
      let match:CatalogItem|undefined;
      if(prior?.sourceId&&UUID.test(prior.sourceId)&&archived.length===1)for(const candidate of currentCatalog.items){
        if(candidate.id===item.id||candidate.unavailable?.sourceId!==prior.sourceId||manifest.resources.some(r=>r.stableId===candidate.id)||path.resolve(candidate.path)!==path.resolve(o.agentDir,UNAVAILABLE_DIR,candidate.id))continue;
        if(!await fs.lstat(candidate.path).then(()=>true,e=>{if(e.code==="ENOENT")return false;throw e;}))continue;
        await checkParents(candidate.path);const names=await fs.readdir(candidate.path,{withFileTypes:true});
        if(names.length!==1||!names[0].isFile()||names[0].isSymbolicLink()||names[0].name!==archived[0][0])continue;
        const state=await fileState(path.join(candidate.path,names[0].name));
        if(state&&state.size===archived[0][1]&&state.hash===archived[0][2]){match=candidate;break;}
      }
      const oldBase=collision.relativePath,id=match?.id??await freshId(),base=UNAVAILABLE_DIR+"/"+id;
      for(const entry of manifest.entries)if(entry.resourceId===collision.id){entry.relativePath=base+entry.relativePath.slice(oldBase.length);entry.rootId=agentRoot!.id;entry.path=entry.rootId+"/"+entry.relativePath;}
      collision.stableId=id;collision.rootId=agentRoot!.id;collision.relativePath=base;
      if(prior)priorUnavailable.set(id,prior);
      if(match)retainedLocals.set(match.id,collision);
    }
    const copy={...local,id:resourceId(item.id),rootId:agentRoot!.id};manifest.resources.push(copy);
    for(const {entry,state}of files){manifest.entries.push({rootId:copy.rootId,resourceId:copy.id,path:copy.rootId+"/"+entry.relativePath,relativePath:entry.relativePath,kind:copy.kind,size:state.size,sha256:state.hash});await copyPrivate(entry.source!,path.join(stage,String(manifest.entries.length-1)),{hash:state.hash,size:state.size});}
    quarantineRecords.set(item.id,item.unavailable);retainedLocals.set(item.id,copy);return copy;
  };
  const retainRelated=async(sourceId:string|undefined)=>{
    if(!sourceId||!UUID.test(sourceId))return [];
    const archiveCandidates=manifest.resources.filter(r=>r.relativePath.startsWith(UNAVAILABLE_DIR+"/")&&priorUnavailable.get(r.stableId??"")?.sourceId===sourceId);
    const localCandidates=currentCatalog.items.filter(i=>i.unavailable?.sourceId===sourceId||archiveCandidates.some(r=>r.stableId===i.id)).sort((a,b)=>Number(archiveCandidates.some(r=>r.stableId===b.id))-Number(archiveCandidates.some(r=>r.stableId===a.id)));
    const candidates=[...archiveCandidates];
    for(const item of localCandidates){const candidate=await retainLocal(item);if(candidate&&!candidates.includes(candidate))candidates.push(candidate);}
    return candidates;
  };
  const preserveRaw=async(resource:BackupResource,indices:number[],reason:string)=>{
    // Stage filenames are entry indices: retain/move descriptors in place, never remove entries.
    const candidates=await retainRelated(resource.stableId);
    const wanted=indices.map(index=>{const entry=manifest.entries[index];return [path.posix.basename(resource.relativePath)+entry.relativePath.slice(resource.relativePath.length),entry.size,entry.sha256];}).sort((a,b)=>String(a[0]).localeCompare(String(b[0])));
    for(const candidate of candidates)if((quarantineRecords.get(candidate.stableId!)??priorUnavailable.get(candidate.stableId!))?.sourceId===resource.stableId&&JSON.stringify(signature(candidate))===JSON.stringify(wanted))return candidate;
    const id=await freshId(),base=UNAVAILABLE_DIR+"/"+id;
    const copy:BackupResource={...resource,id:resourceId(id),stableId:id,rootId:agentRoot!.id,relativePath:base,availability:"offlineReady",sensitive:true};manifest.resources.push(copy);
    for(const index of indices){const entry=manifest.entries[index],suffix=entry.relativePath.slice(resource.relativePath.length);const relativePath=base+"/"+path.posix.basename(resource.relativePath)+(suffix||"");manifest.entries.push({...entry,rootId:agentRoot!.id,resourceId:copy.id,relativePath,path:agentRoot!.id+"/"+relativePath});await copyPrivate(path.join(stage,String(index)),path.join(stage,String(manifest.entries.length-1)),{hash:entry.sha256,size:entry.size});}
    quarantineRecords.set(id,{reason,originalTarget:originalTargets.get(resource.id)??path.resolve(roots[resource.rootId],resource.relativePath),originalRelativePath:resource.relativePath,originalRootKind:manifest.roots.find(r=>r.id===resource.rootId)!.kind,originalKind:resource.kind,sourceId:resource.stableId});return copy;
  };
  const incomingResources=[...manifest.resources];
  const quarantineSources=new Set(incomingResources.filter(resource=>resource.relativePath.startsWith(UNAVAILABLE_DIR+"/")).map(resource=>priorUnavailable.get(resource.stableId??"")?.sourceId));
  // Existing quarantine versions need collision protection even when no active
  // configuration is sanitized (or no active configuration was archived).
  for(const sourceId of quarantineSources)await retainRelated(sourceId);
  for(const resource of incomingResources){
    const indices=manifest.entries.map((entry,index)=>entry.resourceId===resource.id&&index<originalCount?index:-1).filter(i=>i>=0);
    const mapping=passthrough.has(resource.id)?undefined:scopes.get(entityScope(manifest,resource));
    if(resource.relativePath.startsWith(UNAVAILABLE_DIR+"/")){reasons.set(resource.id,reasons.get(resource.id)??"Content retained outside active discovery");continue;}
    for(const index of indices){const entry=manifest.entries[index],filename=path.posix.basename(entry.relativePath);
      const credentialFile=["auth.json","provider-credentials.json","mcp-auth.json"].includes(filename);
      if(isMixedConfig(entry.relativePath)&&["settings","models","auth","configuration"].includes(resource.kind)&&indices.length===1){
        const incomingValue=await parse(path.join(stage,String(index)));
        if(!object(incomingValue)){reasons.set(resource.id,"Invalid configuration retained as raw bytes");continue;}
        let value=mapping?rewriteEntityConfig(incomingValue,filename,mapping):incomingValue;
        let affected=false;
        if(object(value)){
          for(const key of ["skills","extensions","prompts","themes","packages"])if(Array.isArray(value[key])){
            const safe=value[key].filter((item:unknown)=>{const raw=typeof item==="string"?item:object(item)?item.source:undefined;if(typeof raw!=="string"){affected=true;return false;}const normalized=raw.replace(/^[!+-]/,"");const candidate=path.resolve(roots[entry.rootId],normalized);const known=manifest.resources.some(r=>r.id!==resource.id&&!reasons.has(r.id)&&r.availability==="offlineReady"&&within(path.resolve(roots[r.rootId],r.relativePath),candidate));const blocked=!known||inactiveTargets.some(target=>within(target,candidate));if(blocked)affected=true;return !blocked;});value[key]=safe;
          }
          if(filename==="models.json"&&value.providers!==undefined){
            if(!object(value.providers)){affected=true;value.providers={};}else for(const [name,provider]of Object.entries(value.providers))if(invalidProvider(provider)){
              delete value.providers[name];affected=true;
              const entity=nextCatalog.entities!.find(e=>e.type==="provider"&&e.scope===entityScope(manifest,resource)&&e.key===name);if(entity)entity.unavailable="Malformed provider configuration retained outside runtime";
            }
          }
          if(!credentialFile&&value.mcpServers!==undefined&&!object(value.mcpServers)){affected=true;value.mcpServers={};}
          if(!credentialFile&&object(value.mcpServers))for(const [serverName,server] of Object.entries(value.mcpServers)){
            if(invalidMcpServer(server)){value.mcpServers[serverName]={enabled:false};affected=true;const identity=nextCatalog.entities!.find(e=>e.type==="mcp"&&e.scope===entityScope(manifest,resource)&&e.key===serverName);if(identity)identity.unavailable="Malformed MCP configuration retained outside runtime";continue;}
            if(!object(server))continue;
            const paths=[server.command,server.cwd,...(Array.isArray(server.args)?server.args:[])].filter((v:unknown)=>typeof v==="string"&&path.isAbsolute(v));
            let unavailable=paths.some((v:string)=>inactiveTargets.some(target=>within(target,v)))||server.command!==undefined&&!await commandAvailable(server.command,typeof server.cwd==="string"?server.cwd:path.dirname(path.join(roots[entry.rootId],entry.relativePath)),stagedPaths);
            for(const candidate of paths)if(!plannedPath(candidate)&&(!passthrough.has(resource.id)||!await fs.lstat(candidate).catch(()=>undefined)))unavailable=true;
            if(unavailable){server.enabled=false;affected=true;const identity=nextCatalog.entities!.find(e=>e.type==="mcp"&&e.scope===entityScope(manifest,resource)&&e.key===serverName);if(identity)identity.unavailable="Referenced command or file is unavailable";}
          }
          if(mapping?.unavailable.length){for(const key of ["defaultProvider","modelProvider","provider"]){if(typeof value[key]==="string"&&mapping.entities.some(e=>e.key===value[key]&&e.unavailable)){delete value[key];affected=true;}}for(const key of ["defaultModel","model"]){if(typeof value[key]==="string"&&mapping.entities.some(e=>e.unavailable&&value[key].startsWith(e.key+"/"))){delete value[key];affected=true;}}}
        }
        if(reasons.has(resource.id)||affected){await preserveRaw(resource,indices,reasons.get(resource.id)??"Configuration references suspended while actual content is unavailable");reasons.delete(resource.id);}
        const target=path.join(roots[entry.rootId],entry.relativePath);let local=await parse(target),localChanged=false;
        if(o.mode==="merge"&&object(local)){
          const safeLocal=structuredClone(local);
          if(filename==="models.json"&&safeLocal.providers!==undefined){if(!object(safeLocal.providers)){safeLocal.providers={};localChanged=true;}else for(const [key,provider]of Object.entries(safeLocal.providers))if(invalidProvider(provider)){delete safeLocal.providers[key];localChanged=true;}}
          if(!credentialFile&&safeLocal.mcpServers!==undefined&&!object(safeLocal.mcpServers)){safeLocal.mcpServers={};localChanged=true;}
          if(!credentialFile&&object(safeLocal.mcpServers))for(const [name,server]of Object.entries(safeLocal.mcpServers)){
            if(invalidMcpServer(server)){safeLocal.mcpServers[name]={enabled:false};localChanged=true;continue;}
            if(object(server)&&server.enabled!==false&&server.command!==undefined&&!await commandAvailable(server.command,typeof server.cwd==="string"?server.cwd:path.dirname(target))){server.enabled=false;localChanged=true;}
          }
          local=safeLocal;
        }
        if(o.mode==="merge"&&(localChanged||!object(local))&&await fs.lstat(target).catch(()=>undefined)){
          // The current raw document is already protected by the checkpoint; preserve it beside the replacement too.
          const id=randomUUID(),relativePath=UNAVAILABLE_DIR+"/"+id+"/"+filename;
          const copy={...resource,id:"resource-"+id,stableId:id,rootId:agentRoot.id,relativePath:UNAVAILABLE_DIR+"/"+id,availability:"offlineReady" as const,sensitive:true};manifest.resources.push(copy);const previous=current.entries.find(e=>e.source===target);if(!previous)throw new Error("Previous configuration state unavailable");manifest.entries.push({...entry,size:previous.size,sha256:previous.sha256,rootId:agentRoot.id,resourceId:copy.id,relativePath,path:agentRoot.id+"/"+relativePath});await copyPrivate(target,path.join(stage,String(manifest.entries.length-1)),{hash:previous.sha256,size:previous.size});quarantineRecords.set(id,{reason:"Previous malformed local configuration retained",sourceId:currentTargets.get(target.toLowerCase())?.stableId,originalTarget:target,originalRelativePath:entry.relativePath,originalRootKind:manifest.roots.find(r=>r.id===entry.rootId)!.kind,originalKind:resource.kind});
        }
        if (filename === "settings.json" && object(value)) {
          // Remote declarations are committed only after the isolated installation succeeds.
          const combined = combineConfig(local??{},value,o.mode==="merge") as Record<string,unknown>;
          const keepCustom = object(local) && (o.preserveExtensionSettings || Array.isArray(local.packages) || Array.isArray(local.extensions) || current.manifest.resources.some(r=>r.kind==="extensions"));
          const preserved = preserveExtensionConfig(object(local) ? local : {}, value, combined);
          const output = keepCustom ? preserved : {...combined, ...(object(local) && Object.hasOwn(local,"packages") ? {packages:local.packages}:{}), ...(preserved.extensions ? {extensions:preserved.extensions}:{})};
          await writeStaged(manifest,stage,index,Buffer.from(JSON.stringify(output)));
        } else await writeStaged(manifest,stage,index,Buffer.from(JSON.stringify(combineConfig(local??{},value,o.mode==="merge"))));resource.availability="offlineReady";
      }else if(mapping&&resource.kind==="agents"&&entry.relativePath.endsWith(".md")&&entry.size<16*1024*1024){const text=await fs.readFile(path.join(stage,String(index)),"utf8");const rewritten=rewriteAgentFrontmatter(text,mapping);if(rewritten!==text)await writeStaged(manifest,stage,index,Buffer.from(rewritten));}
      else if(mapping&&["agents","settings","configuration"].includes(resource.kind)&&entry.relativePath.endsWith(".json")&&entry.size<16*1024*1024){const value=await parse(path.join(stage,String(index)));if(object(value))await writeStaged(manifest,stage,index,Buffer.from(JSON.stringify(rewriteEntityConfig(value,filename,mapping))));}
    }
  }
  for(const [id,reason]of reasons){const resource=manifest.resources.find(r=>r.id===id)!;if(!resource)continue;const oldRoot=manifest.roots.find(r=>r.id===resource.rootId)!;const originalTarget=originalTargets.get(id)??restoreTargets.get(id)??path.resolve(roots[resource.rootId],resource.relativePath),originalRelativePath=original.resources.find(r=>r.id===id)?.relativePath??resource.relativePath;
    const stableId=resource.stableId??randomUUID();resource.stableId=stableId;
    const entries=manifest.entries.filter(e=>e.resourceId===id);
    if(!entries.length&&resource.kind==="package"){
      resource.kind="configuration";resource.id="resource-"+stableId;resource.rootId=agentRoot.id;resource.relativePath=UNAVAILABLE_DIR+"/"+stableId;const relativePath=resource.relativePath+"/dependency.json",bytes=Buffer.from(JSON.stringify(original.resources.find(r=>r.id===id)));manifest.entries.push({resourceId:resource.id,rootId:agentRoot.id,relativePath,path:agentRoot.id+"/"+relativePath,kind:"configuration",size:bytes.length,sha256:digest(bytes)});await writeStaged(manifest,stage,manifest.entries.length-1,bytes);
    }else if(!resource.relativePath.startsWith(UNAVAILABLE_DIR+"/")||oldRoot.kind!=="agent"){
      const base=UNAVAILABLE_DIR+"/"+stableId;for(const entry of entries){entry.relativePath=base+"/"+path.posix.basename(resource.relativePath)+entry.relativePath.slice(resource.relativePath.length);entry.rootId=agentRoot.id;entry.path=agentRoot.id+"/"+entry.relativePath;}resource.rootId=agentRoot.id;resource.relativePath=base;
    }
    resource.availability="offlineReady";resource.sensitive=true;quarantineRecords.set(stableId,priorUnavailable.get(stableId)??{reason,originalTarget,originalRelativePath,originalRootKind:oldRoot.kind,originalKind:resource.kind});manifest.warnings.push("Unavailable content retained: "+resource.label);
  }
  for (const resource of manifest.resources) if (resource.stableId) {
    const target = path.join(roots[resource.rootId], resource.relativePath);
    const configuration = ["settings", "models", "auth", "configuration"].includes(resource.kind) && isMixedConfig(resource.relativePath);
    // A merged configuration has one physical owner, even if an older catalog
    // recorded it under a different root or resource UUID.
    nextCatalog.items = nextCatalog.items.filter(item => item.id !== resource.stableId && !(configuration && path.resolve(item.path) === target));
    const state = await fs.lstat(target).catch(() => undefined);
    nextCatalog.items.push({ id: resource.stableId, rootKind: manifest.roots.find(r => r.id === resource.rootId)!.kind,
      rootId: resource.rootId, rootPath: roots[resource.rootId], relativePath: resource.relativePath, kind: resource.kind, path: target,
      ...(state?.isDirectory() ? { dev: state.dev, ino: state.ino, birthtimeMs: state.birthtimeMs } : {}),
      ...(quarantineRecords.has(resource.stableId) ? { unavailable: quarantineRecords.get(resource.stableId) } : {}) });
  }
  let identityIndex=manifest.entries.findIndex(e=>e.relativePath===IDENTITY_FILE&&e.rootId===agentRoot.id);
  if(identityIndex<0){manifest.resources.push({id:"identity-catalog",rootId:agentRoot.id,relativePath:IDENTITY_FILE,label:"Resource identities",kind:"configuration",executable:false,sensitive:true,availability:"offlineReady"});identityIndex=manifest.entries.length;manifest.entries.push({path:agentRoot.id+"/"+IDENTITY_FILE,rootId:agentRoot.id,resourceId:"identity-catalog",relativePath:IDENTITY_FILE,kind:"configuration",size:0,sha256:digest("")});}
  await writeStaged(manifest,stage,identityIndex,Buffer.from(JSON.stringify(nextCatalog)));
  manifest.roots=manifest.roots.filter(r=>r.kind!=="external"||manifest.resources.some(resource=>resource.rootId===r.id));for(const id of Object.keys(roots))if(!manifest.roots.some(r=>r.id===id))delete roots[id];
  return {manifest,nextCatalog,unavailable:quarantineRecords.size+[...scopes.values()].reduce((n,m)=>n+m.unavailable.length,0)};
}
