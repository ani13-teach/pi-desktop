import fs from "node:fs/promises";
import path from "node:path";
import type {BackupManifest, Collection} from "./types.ts";
import {copyPrivate, digest, within} from "./platform.ts";
import {UNAVAILABLE_DIR, MANAGED_DIR, isMixedConfig} from "./snapshot-rules.ts";

export async function appendUnavailableCurrent(options:{agentDir:string;mode:"full"|"merge"},source:BackupManifest,current:Collection,stage:string,roots:Record<string,string>){
  const manifest=structuredClone(source),passthrough=new Set<string>(),retireTargets=new Set<string>(),originalTargets=new Map<string,string>();
  if(options.mode!=="merge")return {manifest,passthrough,retireTargets,originalTargets};
  for(const resource of current.manifest.resources){
    if(current.entries.some(e=>e.resourceId===resource.id&&e.preserveOnly)||resource.availability==="offlineReady"||resource.relativePath.startsWith(UNAVAILABLE_DIR+"/")||resource.kind==="package"||source.resources.some(r=>resource.stableId&&r.stableId===resource.stableId))continue;
    const descriptor=current.manifest.roots.find(r=>r.id===resource.rootId)!,physical=path.resolve(descriptor.originalPath,resource.relativePath);
    const owned=descriptor.kind==="agent"||descriptor.kind==="home"||within(path.join(options.agentDir,MANAGED_DIR),physical);
    if(isMixedConfig(resource.relativePath)&&source.resources.some(r=>roots[r.rootId]&&path.resolve(roots[r.rootId],r.relativePath)===physical))continue;
    let root=manifest.roots.find(r=>["agent","home"].includes(descriptor.kind)?r.kind===descriptor.kind:r.id===descriptor.id);
    if(!root){root={...descriptor};manifest.roots.push(root);roots[root.id]=owned?descriptor.originalPath:path.join(options.agentDir,MANAGED_DIR,descriptor.kind,root.id);}
    const copied={...resource,rootId:root.id};manifest.resources.push(copied);passthrough.add(copied.id);originalTargets.set(copied.id,physical);
    for(const [index,entry]of current.manifest.entries.entries())if(entry.resourceId===resource.id){
      const sourceEntry=current.entries[index];const next={...entry,rootId:root.id,path:root.id+"/"+entry.relativePath};manifest.entries.push(next);const target=path.join(stage,String(manifest.entries.length-1));
      if(sourceEntry.data){if(digest(sourceEntry.data)!==entry.sha256)throw new Error("Current staged content changed");await fs.writeFile(target,sourceEntry.data,{mode:0o600});}
      else if(sourceEntry.source)await copyPrivate(sourceEntry.source,target,{hash:entry.sha256,size:entry.size});else throw new Error("Current snapshot content is unavailable");
      if(owned)retireTargets.add(path.resolve(descriptor.originalPath,entry.relativePath));
    }
  }
  return {manifest,passthrough,retireTargets,originalTargets};
}
