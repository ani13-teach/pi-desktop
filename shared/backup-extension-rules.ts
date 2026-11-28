import type { BackupManifest, BackupResource } from "./backup.ts";

export type BackupExtension = { kind: "npm" | "git" | "local"; name: string; source: string; scope: string; version?: string };
export type ExtensionDeclaration = string | {source: string; extensions?: string[]; skills?: string[]; prompts?: string[]; themes?: string[]};
export const extensionNodeModules = (relative: string) => relative.split(/[\\/]/).some(part => part.toLowerCase() === "node_modules");
export const exactNpmVersion = (value: unknown): value is string => typeof value === "string" && /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*))*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/.test(value);
export const exactGitCommit = (value: unknown): value is string => typeof value === "string" && /^[a-f0-9]{40}(?:[a-f0-9]{24})?$/.test(value);
const validScope = (scope: unknown): scope is string => typeof scope === "string" && /^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/.test(scope);
export function remoteExtension(source: unknown, version: unknown, scope: string, packageName?: unknown): BackupExtension | undefined {
  if (!validScope(scope) || typeof source !== "string" || source.length > 2048 || /[\s\x00-\x1f\\]/.test(source)) return;
  const npm = /^npm:((?:@[a-z0-9][a-z0-9_.-]*\/)?[a-z0-9][a-z0-9_.-]*)(?:@([^@]+))?$/.exec(source);
  if (npm) {
    if (packageName !== undefined && packageName !== npm[1]) return;
    const fixed = exactNpmVersion(version) ? version : exactNpmVersion(npm[2]) ? npm[2] : undefined;
    return {kind: "npm", name: npm[1], source: "npm:" + npm[1], scope, ...(fixed ? {version: fixed} : {})};
  }
  let raw = source.replace(/^git:/, "");
  if (raw.startsWith("github:")) raw = "https://github.com/" + raw.slice(7);
  const scp = /^git@([a-z0-9.-]+):([a-zA-Z0-9_./-]+)$/.exec(raw);
  if (scp) raw = "https://" + scp[1] + "/" + scp[2];
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.username || url.password || url.search || url.port || !url.hostname.includes(".") || url.hostname === "localhost" || /^[\d.]+$/.test(url.hostname)) return;
    const fragment = url.hash.slice(1); url.hash = "";
    if (!/^\/[a-zA-Z0-9_.-]+(?:\/[a-zA-Z0-9_.-]+)+\/?$/.test(url.pathname) || url.pathname.split("/").some(p => p === "." || p === "..")) return;
    url.pathname = url.pathname.replace(/\/$/, "").replace(/\.git$/, "");
    const fixed = typeof version === "string" && exactGitCommit(version.replace(/^git:/, "")) ? version.replace(/^git:/, "") : exactGitCommit(fragment) ? fragment : undefined;
    return {kind: "git", name: url.pathname.slice(1), source: url.toString(), scope, ...(fixed ? {version: fixed} : {})};
  } catch { return; }
}
/** Strict descriptor semantics; declarations may float, portable descriptors may not. */
export function normalizeExtension(value: unknown, requireFixed = false): BackupExtension | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return;
  const item = value as Record<string,unknown>;
  if (!validScope(item.scope) || typeof item.name !== "string" || !item.name || typeof item.source !== "string" || Object.keys(item).some(key=>!["kind","name","source","scope","version"].includes(key))) return;
  if (item.kind === "local") return item.source.startsWith("local:") && item.version === undefined ? {kind:"local",name:item.name,source:item.source,scope:item.scope} : undefined;
  const parsed = remoteExtension(item.source,item.version,item.scope);
  if (!parsed || parsed.kind !== item.kind || parsed.name !== item.name || item.version !== undefined && (parsed.kind === "npm" ? !exactNpmVersion(item.version) : !exactGitCommit(item.version))) return;
  const embedded = remoteExtension(item.source,undefined,item.scope);
  if (embedded?.version && item.version !== undefined && embedded.version !== item.version) return;
  // Branch/range aliases are declarations, never descriptor identity fields.
  if (item.source !== parsed.source && !embedded?.version && (item.kind==="npm" || item.source.includes("#"))) return;
  if (requireFixed && !parsed.version) return;
  return parsed;
}
export const sameExtension = (a: BackupExtension, b: BackupExtension) => {
  const left=normalizeExtension(a),right=normalizeExtension(b);
  return !!left && !!right && left.kind===right.kind && left.name===right.name && left.source===right.source && left.scope===right.scope;
};
export const installableExtension = (item: BackupExtension) => !!normalizeExtension(item,true) && item.kind !== "local";
export function normalizeResourceExtension(resource: BackupResource, manifest: Pick<BackupManifest,"roots"|"snapshot">): BackupExtension | undefined {
  const item=normalizeExtension(resource.extension, manifest.snapshot?.ruleVersion===2);
  if (!item) return;
  const allowed=new Set(["agent",...manifest.roots.filter(root=>root.kind==="project").map(root=>root.id)]);
  const owner=manifest.roots.find(root=>root.id===resource.rootId);
  if (!allowed.has(item.scope) || owner?.kind==="agent" && item.scope!=="agent" || owner?.kind==="project" && item.scope!==owner.id) return;
  if (resource.source!==undefined) {
    const duplicate=normalizeExtension({...item,source:resource.source,version:resource.version??item.version},manifest.snapshot?.ruleVersion===2);
    if (!duplicate || !sameExtension(item,duplicate) || duplicate.version!==item.version) return;
  }
  if (resource.version!==undefined && resource.version!==item.version && !(item.kind==="git" && resource.version==="git:"+item.version)) return;
  return item;
}
/** External legacy scope requires authenticated settings association, never a global guess. */
export function resourceExtension(resource: BackupResource, manifest: Pick<BackupManifest,"roots"|"snapshot">): BackupExtension | undefined {
  if (resource.extension) return normalizeResourceExtension(resource,manifest);
  if (!["package","extensions"].includes(resource.kind)) return;
  const root=manifest.roots.find(root=>root.id===resource.rootId);
  if (!root || !["agent","project"].includes(root.kind)) return;
  return remoteExtension(resource.source,resource.version,root.kind==="agent"?"agent":root.id);
}
export function extensionDeclaration(value: unknown): ExtensionDeclaration | undefined {
  if (typeof value==="string") return value;
  if (!value || typeof value!=="object" || Array.isArray(value)) return;
  const object=value as Record<string,unknown>;
  if (typeof object.source!=="string" || Object.keys(object).some(key=>!["source","extensions","skills","prompts","themes"].includes(key)) || ["extensions","skills","prompts","themes"].some(key=>object[key]!==undefined && (!Array.isArray(object[key]) || (object[key] as unknown[]).some(item=>typeof item!=="string")))) return;
  return object as ExtensionDeclaration;
}
export function replaceExtensionSource(declaration: ExtensionDeclaration, source: string): ExtensionDeclaration {
  return typeof declaration==="string" ? source : {...structuredClone(declaration),source};
}
export function preserveExtensionConfig(local: Record<string, unknown>, incoming: Record<string, unknown>, combined: Record<string, unknown>) {
  // Unknown custom settings cannot be attributed safely. Retain their local values;
  // known model/auth/runtime fields still use the normal restore semantics.
  const core = new Set(["providers", "models", "model", "defaultModel", "defaultProvider", "modelProvider", "provider", "modelFavorites", "mcpServers", "auth", "apiKey", "skills", "prompts", "themes", "subagents", "thinkingLevel", "theme", "notices", "showCacheMissNotices"]);
  const result = {...combined};
  for (const [key, value] of Object.entries(local)) if (!core.has(key) && !["__proto__", "constructor", "prototype"].includes(key)) result[key] = value;
  for (const key of ["packages", "extensions"]) {
    const old = Array.isArray(local[key]) ? local[key] : [];
    const next = Array.isArray(incoming[key]) ? incoming[key] : [];
    result[key] = [...old, ...next.filter(item => !old.some(value => JSON.stringify(value) === JSON.stringify(item)))];
    if (!Object.hasOwn(local, key) && !Object.hasOwn(incoming, key)) delete result[key];
  }
  return result;
}
