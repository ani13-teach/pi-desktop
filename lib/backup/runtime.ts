import packageInfo from "../../package.json" with { type: "json" };
/** Pinned project SDK, not the unrelated globally installed Pi CLI. */
export const BACKUP_SDK_VERSION = packageInfo.dependencies["@earendil-works/pi-coding-agent"];

export function assertBackupSdkVersion(version: string): void {
  if (version === BACKUP_SDK_VERSION || version === "historical" ||
      (version === "1.5.2" || version === "1.6.1") && BACKUP_SDK_VERSION === "1.7.0") return;
  throw new Error("Backup SDK version is incompatible with this app; use a matching app version before restore");
}
