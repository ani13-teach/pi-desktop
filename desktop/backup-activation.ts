import fs from "node:fs/promises";
import path from "node:path";
import {randomUUID} from "node:crypto";
import {checkpointPath} from "../lib/backup/checkpoints";
import {ensurePrivateDirectory} from "../lib/backup/transaction";
import {checkParents, durableWrite, renameNoReplace, syncDirectory, verifyPrivate} from "../lib/backup/platform";

function intentPath(agentDir: string) { return path.join(path.resolve(agentDir), ".backup-history", "pending-runtime.json"); }

export async function readRuntimeIntent(agentDir: string): Promise<{rollbackId: string} | null> {
  const file = intentPath(agentDir);
  try {
    await checkParents(path.dirname(file), true);
    const state = await fs.lstat(file);
    if (!state.isFile() || state.isSymbolicLink() || state.size > 4096) throw new Error("Invalid runtime recovery record");
    await verifyPrivate(file);
    const value = JSON.parse(await fs.readFile(file, "utf8"));
    if (value.version !== 1 || typeof value.rollbackId !== "string") throw new Error("Invalid runtime recovery record");
    checkpointPath(agentDir, value.rollbackId);
    return {rollbackId: value.rollbackId};
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

export async function writeRuntimeIntent(agentDir: string, rollbackId: string): Promise<void> {
  checkpointPath(agentDir, rollbackId);
  const file = intentPath(agentDir), temporary = file + "." + randomUUID() + ".tmp";
  await ensurePrivateDirectory(path.dirname(file));
  try {
    await durableWrite(temporary, JSON.stringify({version: 1, rollbackId}));
    await renameNoReplace(temporary, file);
    await syncDirectory(path.dirname(file));
  } finally { await fs.rm(temporary, {force: true}); }
}

export async function clearRuntimeIntent(agentDir: string): Promise<void> {
  const file = intentPath(agentDir);
  if (!await readRuntimeIntent(agentDir)) return;
  await fs.unlink(file);
  await syncDirectory(path.dirname(file));
}
