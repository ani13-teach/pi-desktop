import fs from "node:fs/promises";
import path from "node:path";
import { checkParents } from "./platform.ts";
import { ensurePrivateDirectory } from "./transaction.ts";

export async function ensureStateDirectory(directory: string): Promise<void> {
  if (!path.isAbsolute(directory)) throw new Error("备份目录需要绝对路径。");
  await checkParents(directory, true);
  const parent = path.dirname(directory);
  if (!await fs.lstat(parent).catch(error => { if (error.code === "ENOENT") return null; throw error; })) await ensureStateDirectory(parent);
  await ensurePrivateDirectory(directory);
}
