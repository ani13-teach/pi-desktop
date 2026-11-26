import { execFile } from "node:child_process";
import { lstat, readdir, realpath, rm } from "node:fs/promises";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { promisify } from "node:util";

const execute = promisify(execFile);
export const LOCAL_CLEANUP_RETENTION_DAYS = 7;
const RETENTION_MS = LOCAL_CLEANUP_RETENTION_DAYS * 24 * 60 * 60 * 1000;
const ROOT_DIRS = new Set([".artifacts", ".backup-validation", "dist", "output"]);
const SETUP_RE = /^Pi Desktop Setup (\d+(?:\.\d+){2})\.exe$/i;
const RELEASE_METADATA = new Set(["latest.yml", "builder-debug.yml"]);
const SNAPSHOT_LABEL = /^(latest|rollback|rebuild|repacked|hotfix|retry|try|fixed|new)[-_]|[-_](fix|test|snapshot|backup)$/i;

export type LocalCleanupResult = { removed: number; bytes: number; skipped: number };
export type LocalCleanupOptions = { dryRun?: boolean; protectedPaths?: string[] };
type TreeInfo = { latest: number; bytes: number; fingerprint: string; unsafe: boolean };

function inside(root: string, target: string): boolean {
  const rel = relative(root, target);
  return rel === "" || (!isAbsolute(rel) && rel !== ".." && !rel.startsWith(`..${sep}`));
}

async function exists(path: string): Promise<boolean> {
  try { await lstat(path); return true; }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw error;
  }
}

async function directoryEntries(path: string) {
  try {
    const info = await lstat(path);
    if (info.isSymbolicLink() || !info.isDirectory()) return [];
    return await readdir(path, { withFileTypes: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
}

async function noLinkedParents(root: string, target: string): Promise<boolean> {
  let current = root;
  for (const part of relative(root, target).split(sep)) {
    current = join(current, part);
    if ((await lstat(current)).isSymbolicLink()) return false;
  }
  return true;
}

async function inspect(path: string): Promise<TreeInfo> {
  const info = await lstat(path);
  const own = `${info.dev}:${info.ino}:${info.size}:${info.mtimeMs}:${info.ctimeMs}`;
  if (info.isSymbolicLink() || (!info.isDirectory() && !info.isFile())) {
    return { latest: info.mtimeMs, bytes: 0, fingerprint: own, unsafe: true };
  }
  if (info.isFile()) return { latest: info.mtimeMs, bytes: info.size, fingerprint: own, unsafe: false };
  const children = (await readdir(path)).sort();
  let latest = info.mtimeMs;
  let bytes = 0;
  let fingerprint = own;
  let unsafe = false;
  for (const name of children) {
    const child = await inspect(join(path, name));
    latest = Math.max(latest, child.latest);
    bytes += child.bytes;
    fingerprint += `\n${name}\0${child.fingerprint}`;
    unsafe ||= child.unsafe;
  }
  return { latest, bytes, fingerprint, unsafe };
}

async function git(root: string, args: string[]) {
  return execute("git", ["-C", root, ...args], { windowsHide: true, maxBuffer: 32 * 1024 * 1024 });
}

async function protectedGitFiles(root: string): Promise<string[]> {
  const { stdout } = await git(root, ["ls-files", "--cached", "--others", "--exclude-standard", "-z"]);
  return stdout.split("\0").filter(Boolean).map(name => resolve(root, name));
}

async function ignored(root: string, target: string): Promise<boolean> {
  try {
    await git(root, ["check-ignore", "--no-index", "--quiet", "--", relative(root, target).split(sep).join("/")]);
    return true;
  } catch (error) {
    if ((error as { code?: unknown }).code === 1) return false;
    throw error;
  }
}

async function releaseCandidates(root: string): Promise<string[]> {
  const release = join(root, "release");
  const result: string[] = [];
  for (const directory of [release, join(release, "out")]) {
    if (!await exists(directory) || !await noLinkedParents(root, directory)) continue;
    const entries = await directoryEntries(directory);
    const installers = entries.filter(entry => entry.isFile() && SETUP_RE.test(entry.name));
    installers.sort((a, b) => b.name.localeCompare(a.name, "en", { numeric: true }));
    const keep = new Set(installers.slice(0, 3).map(entry => entry.name));
    for (const entry of entries) {
      const path = join(directory, entry.name);
      if (RELEASE_METADATA.has(entry.name) || entry.name === "out" || entry.name === "win-unpacked") continue;
      if (entry.isSymbolicLink()) continue;
      if (entry.isFile()) {
        const sidecar = /^(.*\.exe)\.(blockmap|sha256)$/i.exec(entry.name);
        if (SETUP_RE.test(entry.name) && !keep.has(entry.name)
          || sidecar && (!await exists(join(directory, sidecar[1])) || !keep.has(sidecar[1]))
          || /^(?:package-.*\.log|pi-desktop-.*\.nsis\.7z)$/.test(entry.name)) result.push(path);
      } else if (entry.isDirectory()) {
        const files = await directoryEntries(path);
        if (SNAPSHOT_LABEL.test(entry.name) || files.some(file => file.name === "win-unpacked" || SETUP_RE.test(file.name))) result.push(path);
      }
    }
  }
  return result;
}

/** Only ignored generated artifacts in a Git workspace are eligible. */
export async function cleanLocalArtifacts(projectRoot: string, now = Date.now(), options: LocalCleanupOptions = {}): Promise<LocalCleanupResult> {
  if (!isAbsolute(projectRoot)) throw new Error("Cleanup requires an absolute project directory");
  const root = resolve(projectRoot);
  const rootInfo = await lstat(root);
  if (!rootInfo.isDirectory() || rootInfo.isSymbolicLink()) throw new Error("Cleanup project directory is unavailable");
  if (resolve(await realpath(root)).toLowerCase() !== root.toLowerCase()) throw new Error("Cleanup does not follow directory links");
  await git(root, ["rev-parse", "--show-toplevel"]);
  const protectedFiles = await protectedGitFiles(root);
  const protectedPaths = (options.protectedPaths ?? []).map(path => resolve(path));
  const candidates = new Set<string>();
  for (const entry of await readdir(root, { withFileTypes: true })) {
    if (entry.name.startsWith(".tmp-") || ROOT_DIRS.has(entry.name)) candidates.add(join(root, entry.name));
  }
  const validation = join(root, "docs", "validation");
  if (await exists(validation) && await noLinkedParents(root, validation)) {
    for (const entry of await directoryEntries(validation)) {
      if (!entry.isDirectory() || !/^release-\d+\.\d+\.\d+$/.test(entry.name)) continue;
      const directory = join(validation, entry.name);
      for (const file of await directoryEntries(directory)) {
        if (file.isFile() && file.name.endsWith(".log")) candidates.add(join(directory, file.name));
      }
    }
  }
  for (const path of await releaseCandidates(root)) candidates.add(path);
  const result: LocalCleanupResult = { removed: 0, bytes: 0, skipped: 0 };
  for (const path of candidates) {
    try {
      if (!inside(root, path) || !await noLinkedParents(root, path)
        || protectedPaths.some(protectedPath => inside(path, protectedPath) || inside(protectedPath, path))
        || protectedFiles.some(file => inside(path, file)) || !await ignored(root, path)) {
        result.skipped++;
        continue;
      }
      const info = await inspect(path);
      if (info.unsafe || info.latest >= now - RETENTION_MS) { result.skipped++; continue; }
      // Recheck Git ownership and file identities after scanning, before removing a tree.
      const currentProtected = await protectedGitFiles(root);
      if (currentProtected.some(file => inside(path, file)) || !await ignored(root, path)
        || !await noLinkedParents(root, path) || (await inspect(path)).fingerprint !== info.fingerprint) {
        result.skipped++;
        continue;
      }
      if (!options.dryRun) await rm(path, { recursive: true, force: false });
      result.removed++;
      result.bytes += info.bytes;
    } catch (error) {
      if (["ENOENT", "EBUSY", "EPERM", "ENOTEMPTY", "EACCES"].includes((error as NodeJS.ErrnoException).code ?? "")) {
        result.skipped++;
        continue;
      }
      throw error;
    }
  }
  return result;
}
