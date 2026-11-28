import { getLocalePlugin, getSupportedLocales } from "./registry.ts";
import { interpolateMessage } from "./format.ts";
import type { Locale, TranslationParams } from "./types.ts";

const aliases: [RegExp, string][] = [
  [/BACKUP_SUPERSEDED/, "message.backupSuperseded"],
  [/BACKUP_CANCELLED|Backup (?:operation )?cancelled|备份操作已取消/, "message.backupCancelled"],
  [/BACKUP_INVALID_OPERATION/, "message.invalidOperation"],
  [/BACKUP_BUSY|Another backup operation is in progress|Backup operation in progress/, "message.backupBusy"],
  [/Recovery required|Backup recovery required/, "message.recoveryRequired"],
  [/Backup selection expired|扩展恢复任务已失效/, "message.selectionExpired"],
  [/A valid backup password is required|A password is required/, "message.passwordRequired"],
  [/Passwords do not match/, "backup.passwordMismatch"],
  [/Backup changed after preview/, "message.backupChanged"],
  [/Invalid restore plan/, "message.restorePlan"],
  [/Interface preferences changed|Agent directory changed/, "message.settingsChanged"],
  [/Select a regular backup file|请选择有效的状态备份文件/, "message.archiveRequired"],
  [/Backup unavailable|状态备份服务不可用|当前版本尚未接入完整恢复服务/, "message.backupUnavailable"],
  [/Backup (?:or recovery )?in progress|Preferences frozen during restore/, "message.backendBusy"],
  [/Cleanup (?:settings are|is) temporarily unavailable/, "message.cleanupUnavailable"],
  [/Data committed; transaction cleanup|恢复已提交，临时文件|恢复已完成，临时加密文件/, "message.recoveryCleanup"],
  [/系统安全存储|系统安全储存/, "message.secureStorage"],
  [/请先将本机设为主力电脑/, "backup.state.primaryRequired"],
  [/仓库请填写 owner\/name/, "backup.state.repositoryInvalid"],
  [/请输入备份密码/, "backup.state.passwordRequired"],
  [/备份密码.*12.*1024/, "backup.state.passwordRange"],
  [/密码.*(?:错误|损坏)|(?:Invalid|Incorrect|Wrong) (?:backup )?password|authentication failed/i, "message.passwordIncorrect"],
  [/Invalid (?:settings|thinking) response|Settings change was not applied/, "message.invalidResponse"],
  [/No active session|Unable to create a session|Session view closed/, "message.sessionRequired"],
  [/Session changed|Task has changed|Agent activation returned a different session/, "message.sessionChanged"],
  [/Task is busy/, "message.taskBusy"],
  [/Cannot clone while the session is running/, "message.cloneRunning"],
  [/Cannot clone an empty or unsaved session/, "message.cloneEmpty"],
  [/No assistant message to copy/, "message.copyEmpty"],
  [/Failed to recall queued messages/, "message.recallFailed"],
  [/Usage: \/name <name>/, "message.nameUsage"],
  [/ENOENT|^(?:Not found|File not found)$/, "message.notFound"],
  [/EACCES|EPERM|Permission denied|Access denied|permission_denied/, "message.forbidden"],
  [/ENOSPC/, "message.diskFull"],
  [/timed? ?out|ETIMEDOUT/i, "message.timeout"],
  [/Failed to fetch|Network ?error|ERR_NETWORK|ECONNREFUSED|ECONNRESET|ENOTFOUND|Connection lost/i, "message.network"],
];

const exact = new Map<string, string>();
const templates: { pattern: RegExp; key: string; names: string[] }[] = [];
for (const locale of getSupportedLocales()) {
  for (const [key, value] of Object.entries(getLocalePlugin(locale)!.messages)) {
    if (!value.includes("{")) { exact.set(value, key); continue; }
    // Keep identifiers and counts, but never interpolate an untranslated error payload.
    if (/\{(?:error|message|reason)\}/.test(value) || value.replace(/\{[\w.-]+\}/g, "").trim().length < 2) continue;
    const names: string[] = [];
    const pattern = value.split(/(\{[\w.-]+\})/).map(part => {
      if (/^\{[\w.-]+\}$/.test(part)) { names.push(part.slice(1, -1)); return "(.+?)"; }
      return part.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    }).join("");
    templates.push({ key, names, pattern: new RegExp("^" + pattern + "$") });
  }
}

export function stripRemoteError(cause: unknown): string {
  const raw = cause instanceof Error ? cause.message : typeof cause === "string" ? cause : "";
  return raw.replace(/^Error:\s*/, "").replace(/^Error invoking remote method ['"][^'"]+['"]:\s*(?:Error:\s*)?/, "").trim();
}

export function backupCancellation(cause: unknown): "superseded" | "cancelled" | null {
  const message = stripRemoteError(cause);
  if (/BACKUP_SUPERSEDED/.test(message)) return "superseded";
  return /BACKUP_CANCELLED|Backup (?:operation )?cancelled|备份操作已取消/.test(message) ? "cancelled" : null;
}

export function localizeUserMessage(cause: unknown, locale: Locale, fallback = "message.operationFailed", preserveUnknown = false): string {
  const messages = getLocalePlugin(locale)!.messages;
  const translate = (key: string, params?: TranslationParams) => interpolateMessage(messages[key] ?? messages[fallback] ?? messages["message.operationFailed"], params);
  const value = stripRemoteError(cause);
  if (!value) return translate(fallback);
  if (messages[value]) return translate(value);
  const key = exact.get(value);
  if (key) return translate(key);
  for (const template of templates) {
    const match = template.pattern.exec(value);
    if (match) return translate(template.key, Object.fromEntries(template.names.map((name, index) => [name, match[index + 1]])));
  }
  const alias = aliases.find(([pattern]) => pattern.test(value));
  if (alias) return translate(alias[1]);
  const http = /\b(?:HTTP|Server error)\s*(\d{3})\b/i.exec(value);
  if (http) {
    const key = ({ "401": "unauthorized", "403": "forbidden", "404": "notFound", "409": "conflict" } as Record<string, string>)[http[1]];
    return translate("message." + (key ?? "http"), { status: http[1] });
  }
  return preserveUnknown ? value : translate(fallback);
}
