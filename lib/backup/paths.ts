export const BACKUP_PATH_LIMITS = Object.freeze({ path: 1024, depth: 64 });

export function backupPathProblem(value: unknown): string | null {
  if (typeof value !== "string" || !value) return "The relative path is empty or is not text.";
  if (value.length > BACKUP_PATH_LIMITS.path) return `The path exceeds ${BACKUP_PATH_LIMITS.path} characters.`;
  if (/^[\\/]|^[a-z]:/i.test(value)) return "An absolute path cannot be used as a backup entry.";
  if (/[\\\x00-\x1f\x7f:<>"|?*]/.test(value)) return "The path contains a backslash, control character or unsupported filename character.";
  const parts = value.split("/");
  if (parts.length > BACKUP_PATH_LIMITS.depth) return `The path exceeds ${BACKUP_PATH_LIMITS.depth} directory levels.`;
  for (const part of parts) {
    if (!part || part === ".") return "The path contains an empty or current-directory component.";
    if (part === "..") return "Parent-directory traversal (..) is not allowed.";
    if (/[. ]$/.test(part)) return `The name ${JSON.stringify(part)} ends in a dot or space.`;
    if (/^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(?:\.|$)/i.test(part)) return `The name ${JSON.stringify(part)} is a Windows reserved device name.`;
    if (/^\.backup-transactions$|^\.pi-backup-/i.test(part)) return `The name ${JSON.stringify(part)} is reserved for backup operations.`;
  }
  return null;
}

export function invalidBackupPath(value: unknown, reason: string): Error {
  return new Error(`Invalid relative backup path ${JSON.stringify(value)}: ${reason} Rename the affected file/directory or correct its configured path, then scan again.`);
}

/** Only trusted source descriptors are normalized; archive/import paths remain strict. */
export function normalizeSourcePath(value: string, windowsSeparators = false): string {
  if (typeof value !== "string" || /^[\\/]|^[a-z]:/i.test(value)) {
    throw invalidBackupPath(value, "An absolute path cannot be used as a backup entry.");
  }
  const slashes = windowsSeparators ? value.replace(/\\/g, "/") : value;
  // Never resolve '..': even a lexically harmless traversal must remain blocked.
  const normalized = slashes.split("/").filter(part => part !== "" && part !== ".").join("/");
  const problem = backupPathProblem(normalized);
  if (problem) throw invalidBackupPath(value, problem);
  return normalized;
}
