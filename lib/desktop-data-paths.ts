import { createHash, randomUUID } from "node:crypto";
import { createReadStream } from "node:fs";
import { cp, lstat, mkdir, open, readFile, readdir, realpath, rename, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { relocateDesktopPaths } from "./desktop-migration-paths.ts";

const VERSION = 2;
type MigrationState = { version: number; source: string; target: string; files: number; completedAt: string };
type Options = { root?: string; agentDir?: string; snapshot?: boolean };
const within = (root: string, path: string) => {
  const rel = relative(resolve(root), resolve(path));
  return rel === "" || rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
};

export function defaultDesktopDataRoot(): string {
  return resolve(process.env.PI_DESKTOP_DATA_ROOT ?? join(process.env.APPDATA ?? join(homedir(), ".config"), "pi-desktop"));
}
export function desktopDataRoot(): string { return defaultDesktopDataRoot(); }
export function desktopAgentDir(): string {
  return resolve(process.env.PI_CODING_AGENT_DIR ?? join(desktopDataRoot(), "agent"));
}
export function desktopHomeDir(): string { return desktopDataRoot(); }

/** Only application-owned variables change; terminals and external tools keep their home. */
export function configureDesktopDataEnvironment(root: string): void {
  process.env.PI_DESKTOP_DATA_ROOT = resolve(root);
  process.env.PI_CODING_AGENT_DIR ??= join(resolve(root), "agent");
}

async function exists(path: string): Promise<boolean> {
  try { await lstat(path); return true; }
  catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return false; throw error; }
}
async function hash(path: string): Promise<string> {
  const digest = createHash("sha256");
  for await (const bytes of createReadStream(path)) digest.update(bytes);
  return digest.digest("hex");
}

// Exclusions apply only at the legacy root. Tool assets with these names remain intact.
const excludedRoots = new Set(["logs", "tmp", "extensions.zip", "pi-web-session-index.json", "pi-desktop-session-index.json"]);
function included(root: string, path: string): boolean {
  const rel = relative(root, path).split(sep);
  if (!rel[0]) return true;
  if (excludedRoots.has(rel[0])) return false;
  return !(rel[0] === "bin" && /^(?:upgrade-pi-web\.(?:cmd|ps1)|pi-web-hidden\.vbs)$/.test(rel[1] ?? ""));
}

async function copyVerified(source: string, destination: string): Promise<number> {
  if (!await exists(source)) { await mkdir(destination, { recursive: true }); return 0; }
  const canonicalRoot = await realpath(source);
  await cp(source, destination, {
    recursive: true, dereference: true, preserveTimestamps: true,
    filter: async path => {
      if (!included(source, path)) return false;
      const canonical = await realpath(path);
      // A top-level resource link may point into the user's .agents store.
      const legacyAgents = join(resolve(source, "..", ".."), ".agents");
      if (!within(canonicalRoot, canonical) && !within(legacyAgents, canonical)) throw new Error(`Migration resource points outside its source: ${path}`);
      return true;
    },
  });
  let count = 0;
  async function verify(from: string, to: string): Promise<void> {
    const before = await lstat(from);
    if (before.isDirectory() || before.isSymbolicLink() && (await lstat(await realpath(from))).isDirectory()) {
      for (const entry of await readdir(from)) {
        const original = join(from, entry);
        if (included(source, original)) await verify(original, join(to, entry));
      }
    } else {
      const digest = await hash(from);
      if (digest !== await hash(to)) throw new Error(`Migration source changed during copy: ${from}`);
      count++;
    }
  }
  await verify(source, destination);
  return count;
}

/** Publish a verified snapshot with rollback. The old source is never modified. */
export async function migrateLegacyDesktopData(source: string, options: Options = {}): Promise<{ migrated: boolean; source: string; target: string; files?: number }> {
  const root = resolve(options.root ?? desktopDataRoot());
  const agent = resolve(options.agentDir ?? desktopAgentDir());
  const original = resolve(source);
  if (!within(root, agent) || agent === root || within(original, root) || within(root, original)) {
    throw new Error("Migration requires separate source and Desktop data directories");
  }
  await mkdir(root, { recursive: true });
  const marker = join(root, ".migration.json");
  let state: MigrationState | undefined;
  try { state = JSON.parse(await readFile(marker, "utf8")); }
  catch (error) { if (!(error instanceof SyntaxError) && (error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
  if (state?.version === VERSION && state.source === original && state.target === agent && await exists(agent)) {
    return { migrated: false, source: original, target: root, files: state.files };
  }
  const lock = await open(join(root, ".migration.lock"), "wx", 0o600);
  const stage = join(root, `.migration-${randomUUID()}`);
  const published: { target: string; previous?: string }[] = [];
  let committed = false;
  try {
    await lock.writeFile(JSON.stringify({ pid: process.pid, source: original }) + "\n");
    await mkdir(stage);
    let files = await copyVerified(original, join(stage, "agent"));
    files += await copyVerified(join(resolve(original, "..", ".."), ".agents"), join(stage, ".agents"));
    await relocateDesktopPaths(join(stage, "agent"), original, agent, root);
    for (const [prepared, target] of [[join(stage, "agent"), agent], [join(stage, ".agents"), join(root, ".agents")]]) {
      await mkdir(dirname(target), { recursive: true });
      const previous = await exists(target) ? join(root, `.migration-previous-${randomUUID()}`) : undefined;
      if (previous) await rename(target, previous);
      published.push({ target, previous });
      await rename(prepared, target);
    }
    const next: MigrationState = { version: VERSION, source: original, target: agent, files, completedAt: new Date().toISOString() };
    // A manually prepared snapshot is refreshed once by the application before activation.
    const stateFile = join(root, options.snapshot ? ".migration-snapshot.json" : ".migration.json");
    await writeFile(`${stateFile}.tmp`, JSON.stringify(next) + "\n", { mode: 0o600 });
    await rename(`${stateFile}.tmp`, stateFile);
    committed = true;
    return { migrated: true, source: original, target: root, files };
  } finally {
    if (!committed) {
      for (const entry of published.reverse()) {
        await rm(entry.target, { recursive: true, force: true });
        if (entry.previous) await rename(entry.previous, entry.target);
      }
    } else {
      for (const entry of published) if (entry.previous) await rm(entry.previous, { recursive: true, force: true });
    }
    await rm(stage, { recursive: true, force: true });
    await lock.close();
    await rm(join(root, ".migration.lock"));
  }
}
