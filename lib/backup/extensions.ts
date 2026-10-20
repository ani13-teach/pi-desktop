import fs from "node:fs/promises";
import path from "node:path";
import {extensionNodeModules, remoteExtension, resourceExtension, sameExtension, extensionDeclaration, type ExtensionDeclaration, type BackupExtension} from "../../shared/backup-extension-rules.ts";
import type {BackupManifest} from "./types.ts";
import {within, relativePath} from "./platform.ts";
import {runtimeDependencies} from "./runtime-dependencies.ts";

export const localExtensionNeedsReinstall = (pkg: Record<string, unknown>) => runtimeDependencies(pkg).some(dependency => !dependency.optional);

export type InstalledExtension = {extension: BackupExtension; path: string; declaration: unknown; base: string};
export async function readExtensionJson(file: string): Promise<Record<string, unknown> | undefined> {
  try {const state = await fs.lstat(file); if (!state.isFile() || state.isSymbolicLink() || state.size > 16 * 1024 ** 2) return; const value = JSON.parse(await fs.readFile(file, "utf8")); return value && typeof value === "object" && !Array.isArray(value) ? value : undefined;} catch {return;}
}
export async function gitCommit(folder: string): Promise<string | undefined> {
  try {
    let head = (await fs.readFile(path.join(folder, ".git", "HEAD"), "utf8")).trim();
    if (head.startsWith("ref: ")) {
      const ref = head.slice(5); relativePath(ref);
      head = (await fs.readFile(path.join(folder, ".git", ref), "utf8").catch(async () => {
        const packed = await fs.readFile(path.join(folder, ".git", "packed-refs"), "utf8");
        return packed.split(/\r?\n/).find(line => line.endsWith(" " + ref))?.split(" ")[0] ?? "";
      })).trim();
    }
    return /^[a-f0-9]{40}(?:[a-f0-9]{24})?$/.test(head) ? head : undefined;
  } catch {return;}
}
export async function installedExtensions(base: string, scope = "agent"): Promise<InstalledExtension[]> {
  const settings = await readExtensionJson(path.join(base, "settings.json")), result: InstalledExtension[] = [];
  for (const declaration of Array.isArray(settings?.packages) ? settings.packages : []) {
    const raw = typeof declaration === "string" ? declaration : declaration && typeof declaration === "object" ? declaration.source : undefined;
    const parsed = remoteExtension(raw, undefined, scope);
    if (!parsed) continue;
    const target = parsed.kind === "npm" ? path.join(base, "npm", "node_modules", parsed.name) : path.join(base, "git", new URL(parsed.source).hostname, new URL(parsed.source).pathname.slice(1));
    const folder = target;
    const pkg = await readExtensionJson(path.join(folder, "package.json"));
    const version = parsed.kind === "npm" ? pkg?.version : await gitCommit(folder);
    const extension = remoteExtension(raw, version, scope, parsed.kind === "npm" ? pkg?.name : undefined);
    if (extension && await fs.lstat(folder).then(s => s.isDirectory() && !s.isSymbolicLink(), () => false)) result.push({extension, path: folder, declaration, base});
  }
  // Our local runtime declaration keeps the remote identity in a sibling record.
  const registry = settings?.backupExtensionSources as Record<string, any> | undefined;
  for (const [folder, value] of Object.entries(registry && typeof registry === "object" && !Array.isArray(registry) ? registry : {})) {
    if (!within(path.join(base, "backup-managed", "extensions"), folder) || !Array.isArray(settings?.packages) || !settings.packages.some(d => d === folder || d && typeof d === "object" && d.source === folder)) continue;
    if (!value || typeof value !== "object") continue;
    const extension = remoteExtension(value.source, value.version, scope, value.name), pkg = await readExtensionJson(path.join(folder,"package.json"));
    const directory = typeof value.directory === "string" && within(path.join(base,"backup-managed","extensions"),value.directory) && within(value.directory,folder) ? value.directory : folder;
    if (extension && (extension.kind !== "npm" || pkg?.name === extension.name) && await fs.lstat(folder).then(s=>s.isDirectory()&&!s.isSymbolicLink(),()=>false)) result.push({extension,path:directory,declaration:settings!.packages.find(d=>d===folder||d?.source===folder),base});
  }
  return result;
}
export type ArchiveExtensionBinding = {id: string; extension?: BackupExtension; declaration?: ExtensionDeclaration; unresolved: boolean; reason?: "dependencies"};
/** Read only numeric stage records after readArchive has authenticated the entire stream. */
export async function archiveExtensionBindings(manifest: BackupManifest, stage: string): Promise<ArchiveExtensionBinding[]> {
  const declarations: {extension: BackupExtension; declaration: ExtensionDeclaration}[]=[];
  for(const [index,entry] of manifest.entries.entries()){
    const root=manifest.roots.find(root=>root.id===entry.rootId);
    if(entry.kind!=="settings" || !(root?.kind==="agent" && entry.relativePath==="settings.json" || root?.kind==="project" && entry.relativePath===".pi/settings.json"))continue;
    const settings=await readExtensionJson(path.join(stage,String(index)));
    for(const raw of Array.isArray(settings?.packages)?settings.packages:[]){
      const declaration=extensionDeclaration(raw);if(!declaration)continue;
      const source=typeof declaration==="string"?declaration:declaration.source;
      const extension=remoteExtension(source,undefined,root.kind==="agent"?"agent":root.id);
      if(extension)declarations.push({extension,declaration});
    }
  }
  const result:ArchiveExtensionBinding[]=[];
  for(const resource of manifest.resources){
    if(!["package","extensions"].includes(resource.kind))continue;
    let extension=resourceExtension(resource,manifest);
    const root=manifest.roots.find(root=>root.id===resource.rootId);
    const legacy=resource.extension===undefined && root?.kind==="external" ? remoteExtension(resource.source,resource.version,"unknown") : undefined;
    if(legacy){
      const candidates=declarations.filter(item=>item.extension.kind===legacy.kind&&item.extension.source===legacy.source&&item.extension.name===legacy.name);
      const scopes=new Set(candidates.map(item=>item.extension.scope));
      if(scopes.size===1){const candidate=candidates[0];extension=remoteExtension(resource.source,resource.version??candidate.extension.version,candidate.extension.scope);}
    }
    if(!extension && !legacy && resource.kind==="extensions"){
      let needsDependencies=false;
      for(const [index,entry] of manifest.entries.entries()){
        if(entry.resourceId!==resource.id || path.posix.basename(entry.relativePath)!=="package.json")continue;
        const pkg=await readExtensionJson(path.join(stage,String(index)));
        try{needsDependencies ||= !pkg || localExtensionNeedsReinstall(pkg);}catch{needsDependencies=true;}
      }
      if(needsDependencies){
        result.push({id:resource.id,extension:{kind:"local",name:resource.label,source:"local:"+(resource.stableId??resource.id),scope:root?.kind==="project"?root.id:"agent"},unresolved:true,reason:"dependencies"});
      }
      continue;
    }
    if(!extension && !legacy && resource.kind!=="package")continue;
    const matches=extension?declarations.filter(item=>sameExtension(item.extension,extension!)):[];
    const unique=[...new Map(matches.map(item=>[JSON.stringify(item.declaration),item])).values()];
    // Conflicting filters are not resolved by resource order.
    const otherScopes=extension?declarations.filter(item=>item.extension.kind===extension!.kind&&item.extension.name===extension!.name&&item.extension.source===extension!.source):[];
    if(resource.extension && otherScopes.length && !matches.length)throw new Error("Invalid extension declaration scope");
    const unresolved=!extension || unique.length!==1;
    result.push({id:resource.id,...(extension?{extension}:{}),...(unique.length===1?{declaration:structuredClone(unique[0].declaration)}:{}),unresolved});
  }
  return result;
}
/** Filter only AFTER readArchive authenticated every original byte. Stage indexes are moved via fresh names. */
export async function portableExtensionPlan(original: BackupManifest, stage: string, roots: Record<string,string>, installed: InstalledExtension[]) {
  const manifest = structuredClone(original), removed = new Set<string>();
  const bindings=await archiveExtensionBindings(original,stage);
  for (const resource of manifest.resources) {
    const binding=bindings.find(item=>item.id===resource.id),extension=binding?.extension??resourceExtension(resource,original);
    const legacyRemote=resource.kind==="extensions" && !!remoteExtension(resource.source,resource.version,"unknown");
    if(binding?.reason==="dependencies")resource.availability="requiresReinstall";
    const existing=extension && installed.some(item=>sameExtension(item.extension,extension));
    if (resource.kind==="package" || existing || extension && extension.kind!=="local" || legacyRemote || resource.kind==="extensions" && await fs.lstat(path.resolve(roots[resource.rootId],resource.relativePath)).then(()=>true,()=>false)) removed.add(resource.id);
  }
  const selected = manifest.entries.map((entry,index)=>({entry,index})).filter(({entry})=>!removed.has(entry.resourceId) && !(entry.kind === "extensions" && extensionNodeModules(entry.relativePath)));
  for (const {index} of selected) await fs.rename(path.join(stage,String(index)), path.join(stage,"portable-"+index));
  for (let index=0;index<original.entries.length;index++) await fs.rm(path.join(stage,String(index)),{force:true});
  for (let index=0;index<selected.length;index++) await fs.rename(path.join(stage,"portable-"+selected[index].index),path.join(stage,String(index)));
  manifest.entries = selected.map(({entry})=>entry);
  manifest.resources = manifest.resources.filter(r=>!removed.has(r.id));
  manifest.roots = manifest.roots.filter(r=>r.kind!=="external" || manifest.resources.some(resource=>resource.rootId===r.id));
  return manifest;
}
