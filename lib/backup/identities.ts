import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { checkParents, maybeStat } from "./platform.ts";
import { IDENTITY_FILE } from "./snapshot-rules.ts";

import type { EntityIdentity } from "./entities.ts";
export type UnavailableRecord = {reason: string; originalTarget: string; originalRelativePath: string; originalRootKind: string; originalKind: string; sourceId?: string};
export type CatalogItem = { unavailable?: UnavailableRecord; id: string; rootKind: string; path: string; rootId?: string; kind?: string; rootPath?: string; relativePath?: string; birthtimeMs?: number; dev?: number; ino?: number };
export type IdentityCatalog = { version: 1; items: CatalogItem[]; entities?: EntityIdentity[] };
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const pending = new Map<string, CatalogItem>();
export async function readIdentityCatalog(agentDir: string): Promise<IdentityCatalog> {
  const file = path.join(agentDir, IDENTITY_FILE);
  await checkParents(path.dirname(file));
  const s = await maybeStat(file);
  if (!s) return { version: 1, items: [] };
  if (s.isSymbolicLink() || !s.isFile() || s.size > 16 * 1024 ** 2) throw new Error("Unsafe identity catalog");
  const value = JSON.parse(await fs.readFile(file, "utf8"));
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid identity catalog");
  const itemValid = (i: CatalogItem) => i && UUID.test(i.id) && typeof i.path === "string" && path.isAbsolute(i.path) && ["agent","home","project","external"].includes(i.rootKind)
    && (i.rootId === undefined || typeof i.rootId === "string" && /^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/.test(i.rootId))
    && (i.rootPath === undefined || typeof i.rootPath === "string" && path.isAbsolute(i.rootPath))
    && (i.relativePath === undefined || typeof i.relativePath === "string")
    && (i.kind === undefined || typeof i.kind === "string")
    && (i.dev === undefined || typeof i.dev === "number" && Number.isFinite(i.dev)) && (i.ino === undefined || typeof i.ino === "number" && Number.isFinite(i.ino))
    && (i.unavailable === undefined || !!i.unavailable && typeof i.unavailable.reason === "string" && typeof i.unavailable.originalTarget === "string" && typeof i.unavailable.originalRelativePath === "string" && typeof i.unavailable.originalRootKind === "string" && typeof i.unavailable.originalKind === "string");
  if (value.version !== 1 || !Array.isArray(value.items) || value.items.length > 100000 || value.items.some((i: CatalogItem) => !itemValid(i)) || new Set(value.items.map((i: CatalogItem) => i.id)).size !== value.items.length) throw new Error("Invalid identity catalog");
  if (value.entities !== undefined && (!Array.isArray(value.entities) || value.entities.length > 100000 || value.entities.some((e: EntityIdentity) => !e || !UUID.test(e.id) || !["provider", "model", "mcp"].includes(e.type) || typeof e.scope !== "string" || typeof e.key !== "string" || (e.parentId !== undefined && !UUID.test(e.parentId)) || ["businessId","sourceId","signature","branch","unavailable"].some(key => Object.hasOwn(e,key) && typeof e[key as keyof EntityIdentity] !== "string")))) throw new Error("Invalid entity catalog");
  return value;
}
export function resourceIdentity(catalog: IdentityCatalog, agentDir: string, rootKind: string, actual: string, stat: {dev: number; ino: number; birthtimeMs?: number; isFile?: () => boolean}, used = new Set<string>()): string {
  const samePath=catalog.items.find(i=>i.rootKind===rootKind&&i.path===actual);
  const old = samePath&&!used.has(samePath.id)&&(samePath.ino===undefined||stat.isFile?.()||samePath.dev===stat.dev&&samePath.ino===stat.ino&&samePath.birthtimeMs===stat.birthtimeMs) ? samePath : catalog.items.find(i => !used.has(i.id) && i.rootKind === rootKind && i.dev === stat.dev && i.ino === stat.ino && stat.ino !== 0 && stat.birthtimeMs !== undefined && i.birthtimeMs === stat.birthtimeMs);
  if (old) { old.path = actual; old.dev = stat.dev; old.ino = stat.ino; old.birthtimeMs = stat.birthtimeMs; used.add(old.id); return old.id; }
  const key = `${path.resolve(agentDir)}:${rootKind}:${stat.dev}:${stat.ino}:${stat.birthtimeMs ?? ""}:${actual}`;
  let item = pending.get(key);
  if (!item) { item = { id: randomUUID(), rootKind, path: actual, dev: stat.dev, ino: stat.ino, birthtimeMs: stat.birthtimeMs }; pending.set(key, item); }
  catalog.items.push({...item}); used.add(item.id);
  return item.id;
}
