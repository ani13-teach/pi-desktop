import fs from "node:fs/promises";
import path from "node:path";
import {randomBytes, randomUUID} from "node:crypto";
import {checkParents, protect, verifyPrivate, renameNoReplace, syncDirectory} from "../lib/backup/platform";
import {ensurePrivateDirectory} from "../lib/backup/transaction";

export interface BackupKeyStorage {
  isEncryptionAvailable(): boolean;
  getSelectedStorageBackend?(): string;
  encryptString(value: string): Buffer;
  decryptString(value: Buffer): string;
}

/** Device-bound encryption material is deliberately stored outside portable snapshots. */
export async function getCheckpointPassword(keyPath: string, storage: BackupKeyStorage): Promise<string> {
  if (!storage.isEncryptionAvailable() || storage.getSelectedStorageBackend?.() === "basic_text")
    throw new Error("无法使用系统安全存储，尚未开始恢复。");
  await checkParents(path.dirname(keyPath), true);
  await ensurePrivateDirectory(path.dirname(keyPath));
  try {
    const state = await fs.lstat(keyPath);
    if (!state.isFile() || state.isSymbolicLink() || state.size > 65536) throw new Error("无效的备份安全密钥文件。");
    await verifyPrivate(keyPath);
    const data = await fs.readFile(keyPath);
    const after = await fs.lstat(keyPath);
    if (after.isSymbolicLink() || state.dev !== after.dev || state.ino !== after.ino || state.size !== after.size || state.mtimeMs !== after.mtimeMs)
      throw new Error("备份安全密钥文件已变化。");
    const password = storage.decryptString(data);
    if (!/^[A-Za-z0-9+/]{43}=$/.test(password)) throw new Error("无效的备份安全密钥。");
    return password;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  const password = randomBytes(32).toString("base64");
  const encrypted = storage.encryptString(password);
  if (!encrypted.length || encrypted.length > 65536) throw new Error("无法创建备份安全密钥。");
  const temporary = keyPath + "." + randomUUID() + ".tmp";
  try {
    const file = await fs.open(temporary, "wx", 0o600);
    try { await file.writeFile(encrypted); await file.sync(); } finally { await file.close(); }
    await protect(temporary);
    try { await renameNoReplace(temporary, keyPath); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      return getCheckpointPassword(keyPath, storage);
    }
    await syncDirectory(path.dirname(keyPath));
    return password;
  } finally { await fs.rm(temporary, {force: true}); }
}
