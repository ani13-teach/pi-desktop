import { constants, type Stats } from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import { relativePath } from "./platform.ts";

/** Only bounded, known WHERE diagnostics in real NUL files may stay outside a snapshot. */
export async function generatedRedirectOutput(file: string, relative: string): Promise<Stats | null> {
  if (!/^nul$/i.test(path.basename(file)) || !/^nul$/i.test(path.posix.basename(relative)) ||
    relative.split("/").some(part => /^(assets|references|fixtures|examples)$/i.test(part))) return null;
  // Validate every parent without admitting the reserved leaf into archive path validation.
  relativePath(relative.slice(0, -3) + "out");
  const named = await fs.lstat(file);
  if (!named.isFile() || named.isSymbolicLink() || named.size > 8192) return null;
  const handle = await fs.open(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
  try {
    const before = await handle.stat();
    const unchanged = (a: Stats, b: Stats) => b.isFile() && !b.isSymbolicLink() && a.dev === b.dev && a.ino === b.ino &&
      a.size === b.size && a.mtimeMs === b.mtimeMs && a.ctimeMs === b.ctimeMs;
    if (!unchanged(named, before)) throw new Error("Resource changed during scan: " + file);
    const buffer = Buffer.alloc(before.size + 1);
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
    const after = await handle.stat(), finalName = await fs.lstat(file);
    if (!unchanged(before, after) || !unchanged(after, finalName) || bytesRead !== before.size)
      throw new Error("Resource changed during scan: " + file);
    for (const encoding of ["utf-8", "gb18030"]) {
      try {
        const output = new TextDecoder(encoding, { fatal: true }).decode(buffer.subarray(0, bytesRead)).trim();
        if (!/[\r\n]/.test(output) && /^(?:INFO: Could not find files for the given pattern\(s\)\.|信息[:：]\s*用提供的模式无法找到文件[。.]?)$/i.test(output)) return before;
      } catch { /* A different supported encoding may match. */ }
    }
    return null;
  } finally { await handle.close(); }
}
