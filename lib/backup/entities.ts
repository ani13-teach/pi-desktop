import { randomUUID } from "node:crypto";
import { digest } from "./platform.ts";
import type { BackupManifest, BackupResource } from "./types.ts";
import type { IdentityCatalog } from "./identities.ts";

export type EntityIdentity = {id: string; type: "provider" | "model" | "mcp"; scope: string; key: string; signature?: string; parentId?: string; businessId?: string; sourceId?: string; branch?: string; unavailable?: string};
const proposals = new Map<string,string>();
export const object = (v: unknown): v is Record<string, any> => !!v && typeof v === "object" && !Array.isArray(v);
export function entityScope(manifest: Pick<BackupManifest,"roots">, resource: BackupResource) { const root=manifest.roots.find(r=>r.id===resource.rootId)!; return root.kind === "agent" || root.kind === "home" ? root.kind : root.id; }
function business(value: unknown): string | undefined { if(!object(value))return; for(const key of ["stableId","entityId","uuid"])if(typeof value[key]==="string"&&value[key])return value[key]; }
function signature(value: unknown, type: EntityIdentity["type"]): string | undefined {
  if (!object(value)) return;
  const sorted=(item:unknown):unknown=>Array.isArray(item)?item.map(sorted):object(item)?Object.fromEntries(Object.keys(item).sort().filter(key=>!(key==="id"&&(item===value&&type==="model"||type==="provider"&&Array.isArray(value.models)&&value.models.includes(item)))).map(key=>[key,sorted(item[key])])):item;
  return digest(JSON.stringify(sorted(value)));
}
function assign(catalog: IdentityCatalog, agentDir: string, type: EntityIdentity["type"], scope: string, key: string, value?: unknown, parentId?: string, claimed = new Set<string>()) {
  const entities=catalog.entities??=[];const businessId=business(value),contentSignature=signature(value,type);
  const matches=contentSignature?entities.filter(i=>i.type===type&&i.scope===scope&&i.parentId===parentId&&i.signature===contentSignature&&!claimed.has(i.id)):[];
  let item=entities.find(i=>i.type===type&&i.scope===scope&&i.parentId===parentId&&i.key===key&&(!businessId||i.businessId===businessId))??(businessId?entities.find(i=>i.type===type&&i.scope===scope&&i.parentId===parentId&&i.businessId===businessId&&!i.sourceId):undefined)??(matches.length===1?matches[0]:undefined);
  if(!item){const proposal=[agentDir,type,scope,parentId??"",businessId??key].join("\0");let id=proposals.get(proposal);if(!id){id=randomUUID();proposals.set(proposal,id);}item={id,type,scope,key,...(parentId?{parentId}:{}),...(businessId?{businessId}:{})};entities.push(item);}else item.key=key;
  if(contentSignature)item.signature=contentSignature;
  claimed.add(item.id);
  return item;
}
export function indexConfigEntities(catalog: IdentityCatalog, agentDir: string, manifest: Pick<BackupManifest,"roots">, resource: BackupResource, value: unknown) {
  if(!object(value))return;const scope=entityScope(manifest,resource),name=resource.relativePath.split("/").at(-1),claimed=new Set<string>();
  if(name==="models.json"&&object(value.providers))for(const [key,provider]of Object.entries(value.providers)){const parent=assign(catalog,agentDir,"provider",scope,key,provider,undefined,claimed);if(object(provider)&&Array.isArray(provider.models))for(const model of provider.models)if(object(model)&&typeof model.id==="string")assign(catalog,agentDir,"model",scope,model.id,model,parent.id,claimed);}
  if(name==="auth.json"||name==="provider-credentials.json"){const entries=object(value.providers)?value.providers:value;for(const key of Object.keys(entries))assign(catalog,agentDir,"provider",scope,key,undefined,undefined,claimed);}
  if(object(value.mcpServers))for(const [key,server]of Object.entries(value.mcpServers))assign(catalog,agentDir,"mcp",scope,key,server,undefined,claimed);
  if(name==="mcp-auth.json"){const entries=object(value.servers)?value.servers:object(value.mcpServers)?value.mcpServers:object(value.credentials)?value.credentials:value;for(const key of Object.keys(entries))assign(catalog,agentDir,"mcp",scope,key,undefined,undefined,claimed);}
  return claimed;
}
export type EntityMapping = {providers: Map<string,string>; mcp: Map<string,string>; entities: EntityIdentity[]; unavailable: string[]};
export function planEntityMerge(source: IdentityCatalog, current: IdentityCatalog, scope: string, mode: "full"|"merge", providerDefinitions: Set<string>): EntityMapping {
  const local=(current.entities??[]).filter(e=>e.scope===scope), incoming=(source.entities??[]).filter(e=>e.scope===scope);const entities:EntityIdentity[]=mode==="merge"?structuredClone(local):[];
  const result:EntityMapping={providers:new Map(),mcp:new Map(),entities,unavailable:[]};
  const equal=(a:EntityIdentity,b:EntityIdentity)=>a.id===b.id||Boolean(a.businessId&&b.businessId&&a.businessId===b.businessId&&!a.sourceId&&!b.sourceId);
  const accounts=incoming.filter(e=>e.type!=="model");
  const reserved=new Set(accounts.map(e=>e.type+"\0"+e.key)),assigned=new Set<string>(),claimed=new Set<string>();
  for(const entity of accounts){
    const modelIds=incoming.filter(e=>e.type==="model"&&e.parentId===entity.id).map(e=>e.id).sort().join(",");
    const reusable=(e:EntityIdentity)=>e.type===entity.type&&!claimed.has(e.type+"\0"+e.id)&&!accounts.some(other=>other.type===e.type&&other.id===e.id&&other.id!==entity.id);
    let same=local.find(e=>reusable(e)&&e.id===entity.id)??local.find(e=>reusable(e)&&equal(e,entity));
    const branch=local.find(e=>reusable(e)&&e.sourceId===entity.id&&e.branch===modelIds);if(branch)same=branch;
    const collision=mode==="merge"&&same&&entity.type==="provider"&&incoming.some(model=>model.type==="model"&&model.parentId===entity.id&&local.some(old=>old.type==="model"&&old.parentId===same!.id&&old.key===model.key&&!equal(old,model)));
    let key=entity.key,id=entity.id;
    if(mode==="merge"){
      if(same&&!collision){key=same.key;id=same.id;}
      if(collision)id=randomUUID();
    }
    const occupied=(name:string)=>assigned.has(entity.type+"\0"+name)||entities.some(e=>e.type===entity.type&&e.key===name&&!(same&&!collision&&e.id===id));
    if(collision||occupied(key)){
      const base=entity.key+"-backup-"+(collision?modelIds:entity.id).replace(/[^a-f0-9]/gi,"").slice(0,8);
      key=base;let n=2;
      // Generated names must not take an original name still awaiting allocation.
      while(reserved.has(entity.type+"\0"+key)||occupied(key))key=base+"-"+n++;
    }
    assigned.add(entity.type+"\0"+key);claimed.add(entity.type+"\0"+id);
    const copied:EntityIdentity={...entity,id,key,...(collision?{sourceId:entity.id,branch:modelIds}:same?.sourceId?{sourceId:same.sourceId,branch:same.branch}:{})};
    if(entity.type==="provider"&&key!==entity.key&&!providerDefinitions.has(entity.key)){copied.unavailable="Provider account retained without an independent provider definition";result.unavailable.push(copied.id);}
    if(copied.unavailable&&!result.unavailable.includes(copied.id))result.unavailable.push(copied.id);
    const existing=entities.findIndex(e=>e.id===id&&e.type===entity.type);if(existing>=0)entities.splice(existing,1);entities.push(copied);
    (entity.type==="provider"?result.providers:result.mcp).set(entity.key,key);
    if(entity.type==="provider")for(const model of incoming.filter(e=>e.type==="model"&&e.parentId===entity.id)){const old=entities.findIndex(e=>e.id===model.id);if(old>=0)entities.splice(old,1);entities.push({...model,parentId:id});}
  }
  return result;
}
function remapKeys(value: Record<string,any>, mapping: Map<string,string>) {return Object.fromEntries(Object.entries(value).map(([k,v])=>[mapping.get(k)??k,v]));}
export function rewriteEntityConfig(value: unknown, filename: string, mappings: EntityMapping): unknown {
  if(!object(value))return value;let result=structuredClone(value);
  if(filename==="models.json"&&object(result.providers))result.providers=remapKeys(result.providers,mappings.providers);
  if(filename!=="mcp-auth.json"&&object(result.mcpServers))result.mcpServers=remapKeys(result.mcpServers,mappings.mcp);
  if(filename==="models.json"||filename==="mcp.json")return result;
  if(["auth.json","provider-credentials.json"].includes(filename)){if(object(result.providers))result.providers=remapKeys(result.providers,mappings.providers);else result=remapKeys(result,mappings.providers);return result;}
  if(filename==="mcp-auth.json"){let wrapped=false;for(const key of ["servers","mcpServers","credentials"])if(object(result[key])){result[key]=remapKeys(result[key],mappings.mcp);wrapped=true;}if(!wrapped)result=remapKeys(result,mappings.mcp);return result;}
  const reference=(item:unknown):unknown=>{
    if(Array.isArray(item))return item.map(reference);if(!object(item))return item;
    const out:Record<string,unknown>={};for(const [key,v]of Object.entries(item)){
      if(["provider","providerId","defaultProvider","modelProvider"].includes(key)&&typeof v==="string")out[key]=mappings.providers.get(v)??v;
      else if(["model","defaultModel","modelId"].includes(key)&&typeof v==="string"){const slash=v.indexOf("/");out[key]=slash>0?(mappings.providers.get(v.slice(0,slash))??v.slice(0,slash))+v.slice(slash):v;}
      else if(["scopedModels","allowedModels","modelFavorites"].includes(key)&&Array.isArray(v))out[key]=v.map(item=>{if(typeof item!=="string")return reference(item);const slash=item.indexOf("/");return slash>0?(mappings.providers.get(item.slice(0,slash))??item.slice(0,slash))+item.slice(slash):item;});
      else if(["mcpServer","serverName"].includes(key)&&typeof v==="string")out[key]=mappings.mcp.get(v)??v;
      else out[key]=reference(v);
    }return out;
  };
  return reference(result);
}
export function rewriteAgentFrontmatter(text: string, mappings: EntityMapping) {
  return text.replace(/^(---\r?\n)([\s\S]*?)(\r?\n---)/,(all,start,body,end)=>start+body.replace(/^(\s*(?:provider|defaultProvider|modelProvider)\s*:\s*)(["']?)([^\r\n"']+)\2\s*$/gm,(_:string,prefix:string,quote:string,name:string)=>prefix+quote+(mappings.providers.get(name.trim())??name.trim())+quote).replace(/^(\s*(?:model|defaultModel)\s*:\s*)(["']?)([^\r\n"']+)\2\s*$/gm,(_:string,prefix:string,quote:string,value:string)=>{const i=value.indexOf("/");let resolved=value;
    if(i>0)resolved=(mappings.providers.get(value.slice(0,i))??value.slice(0,i))+value.slice(i);
    else {const models=mappings.entities.filter(e=>e.type==="model"&&e.key===value);if(models.length===1){const provider=mappings.entities.find(e=>e.type==="provider"&&e.id===models[0].parentId);if(provider)resolved=provider.key+"/"+value;}}
    return prefix+quote+resolved+quote;})+end);
}
