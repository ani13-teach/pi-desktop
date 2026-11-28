import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type { BackupKeyStorage } from "./backup-key";
import type { StateBackupSettings } from "../shared/state-backup";
import { checkParents, protect, verifyPrivate, syncDirectory } from "../lib/backup/platform.ts";
import { ensureStateDirectory } from "../lib/backup/state-directory.ts";
import { validateRepository } from "../lib/backup/state-repository.ts";
type Settings = { version: 1; device: string; repository: string; primary: boolean; automatic: boolean; encryptedPassword?: string; lastSyncedAt?: string; lastCommit?: string; lastError?: string };
export class StateBackupStorage {
  readonly directory: string;
  private storage: BackupKeyStorage;
  constructor(directory: string, storage: BackupKeyStorage) { this.directory = directory; this.storage = storage; }
  private get file() { return path.join(this.directory, "settings.json"); }
  async read(): Promise<Settings> {
    await checkParents(this.directory, true);
    try {
      const stat = await fs.lstat(this.file); if (!stat.isFile() || stat.isSymbolicLink() || stat.size > 65536) throw new Error("本机备份设置文件不安全。");
      await verifyPrivate(this.file); const value = JSON.parse(await fs.readFile(this.file, "utf8")) as Settings;
      if (value.version !== 1 || !/^[a-f0-9-]{36}$/.test(value.device) || typeof value.primary !== "boolean" || typeof value.automatic !== "boolean" || value.encryptedPassword !== undefined && (typeof value.encryptedPassword !== "string" || value.encryptedPassword.length > 16384)) throw new Error("本机备份设置损坏。");
      validateRepository(value.repository); return value;
    } catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return { version: 1, device: randomUUID(), repository: "", primary: false, automatic: false }; throw error; }
  }
  async status(): Promise<StateBackupSettings> { const { repository, primary, automatic, encryptedPassword, lastSyncedAt, lastCommit, lastError } = await this.read(); return { repository, primary, automatic, passwordSaved: Boolean(encryptedPassword), lastSyncedAt, lastCommit, lastError }; }
  private available() { if (!this.storage.isEncryptionAvailable() || this.storage.getSelectedStorageBackend?.() === "basic_text") throw new Error("系统安全存储不可用，请关闭记住密码并手动输入。"); }
  async password(input?: string): Promise<string> {
    if (input !== undefined && input !== "") { if (typeof input !== "string" || input.length < 12 || input.length > 1024) throw new Error("备份密码需要 12～1024 个字符。"); return input; }
    const settings = await this.read(); if (!settings.encryptedPassword) throw new Error("请输入备份密码。"); this.available();
    try { const result = this.storage.decryptString(Buffer.from(settings.encryptedPassword, "base64")); if (result.length < 12 || result.length > 1024) throw new Error(); return result; }
    catch { throw new Error("本机保存的密码无法解锁，请重新输入备份密码。"); }
  }
  async configure(input: { repository: string; primary: boolean; automatic: boolean; rememberPassword: boolean; password?: string }): Promise<void> {
    const previous = await this.read(); validateRepository(input.repository);
    if (input.automatic && (!input.primary || !input.rememberPassword)) throw new Error("自动备份需要设为主力电脑并记住密码。");
    let encryptedPassword: string | undefined;
    if (input.rememberPassword) { this.available(); const password = await this.password(input.password); encryptedPassword = this.storage.encryptString(password).toString("base64"); }
    const same = previous.repository === input.repository;
    await this.write({ version: 1, device: previous.device, repository: input.repository, primary: input.primary, automatic: input.automatic, encryptedPassword, ...(same ? { lastCommit: previous.lastCommit, lastSyncedAt: previous.lastSyncedAt } : {}) });
  }
  async record(update: { lastSyncedAt?: string; lastCommit?: string; lastError?: string }): Promise<void> { await this.write({ ...await this.read(), ...update }); }
  private async write(value: Settings): Promise<void> {
    await checkParents(this.directory, true); await ensureStateDirectory(this.directory);
    const temporary = this.file + "." + randomUUID() + ".tmp";
    try { const handle = await fs.open(temporary, "wx", 0o600); try { await handle.writeFile(JSON.stringify(value)); await handle.sync(); } finally { await handle.close(); } await protect(temporary); await fs.rename(temporary, this.file); await syncDirectory(this.directory); }
    finally { await fs.rm(temporary, { force: true }); }
  }
}
