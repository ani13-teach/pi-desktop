import fs from "node:fs/promises";
import path from "node:path";
import { UUID } from "./identities.ts";
import { checkParents, maybeStat, verifyPrivate } from "./platform.ts";

export function checkpointPath(agentDir: string, id: string): string {
  if (!UUID.test(id)) throw new Error("Invalid checkpoint ID");
  return path.join(path.resolve(agentDir), ".backup-history", id.toLowerCase() + ".pibak");
}
export async function listCheckpoints({agentDir}: {agentDir: string}): Promise<{id: string; createdAt: string}[]> {
  const base = path.join(path.resolve(agentDir), ".backup-history");
  if (!(await maybeStat(base))) return [];
  await checkParents(base); await verifyPrivate(base, true);
  const checkpoints: {id: string; createdAt: string}[] = [];
  for (const name of await fs.readdir(base)) {
    if (!name.endsWith(".pibak") || !UUID.test(name.slice(0, -6))) continue;
    const file = checkpointPath(agentDir, name.slice(0, -6));
    const s = await fs.lstat(file);
    if (!s.isFile() || s.isSymbolicLink()) continue;
    await verifyPrivate(file);
    checkpoints.push({id: name.slice(0, -6), createdAt: s.birthtime.toISOString()});
  }
  return checkpoints.sort((a,b) => b.createdAt.localeCompare(a.createdAt));
}
