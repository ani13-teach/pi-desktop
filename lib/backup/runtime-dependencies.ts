import { promises as fs } from "node:fs";
import path from "node:path";
import { relativePath } from "./platform.ts";

const hostPeers = new Set(["@earendil-works/pi-ai", "@earendil-works/pi-agent-core", "@earendil-works/pi-coding-agent", "@earendil-works/pi-tui", "typebox"]);
export const validDependencyName = (name: string) => /^(?:@[a-z0-9_.-]+\/)?[a-z0-9_.-]+$/i.test(name) && !name.split("/").some(part => part.startsWith("."));
const record = (value: unknown): Record<string, unknown> => {
  if (value === undefined) return {};
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid package dependency declarations");
  return value as Record<string, unknown>;
};
export function runtimeDependencies(pkg: Record<string, unknown>) {
  const dependencies = record(pkg.dependencies), optional = record(pkg.optionalDependencies), peers = record(pkg.peerDependencies), metadata = record(pkg.peerDependenciesMeta);
  const names = new Set([...Object.keys(dependencies), ...Object.keys(optional), ...Object.keys(peers)]);
  return [...names].filter(name => Object.hasOwn(dependencies, name) || Object.hasOwn(optional, name) || !hostPeers.has(name)).map(name => ({
    name,
    optional: Object.hasOwn(optional, name) || !Object.hasOwn(dependencies, name) && Object.hasOwn(metadata, name) && record(metadata[name]).optional === true,
  }));
}
async function state(p: string) {
  try { return await fs.lstat(p); } catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return null; throw error; }
}

type Target = { actual: string; relative: string };
type Resolved = { actual: string; candidate: string };
type BinLayout = { files: Map<string, {actual: string; name: string}[]> };
function binCommands(pkg: Record<string, unknown>) {
  if (pkg.bin === undefined) return [];
  let bin: Record<string, unknown>;
  if (typeof pkg.bin === "string") {
    if (typeof pkg.name !== "string" || !validDependencyName(pkg.name)) throw new Error("Invalid binary package name");
    bin = {[pkg.name.split("/").pop()!]: pkg.bin};
  } else bin = record(pkg.bin);
  return Object.entries(bin).map(([command, target]) => {
    if (!validDependencyName(command) || command.includes("/")) throw new Error("Invalid binary command");
    relativePath(command);
    if (typeof target !== "string") throw new Error("Invalid binary target");
    relativePath(target.startsWith("./") ? target.slice(2) : target);
    return command;
  });
}
async function binPackage(packageRoot: string) {
  const file = path.join(packageRoot, "package.json"), stat = await state(file);
  if (!stat?.isFile() || stat.isSymbolicLink() || stat.size > 16 * 1024 ** 2) throw new Error("Unsafe binary manifest");
  const pkg: unknown = JSON.parse(await fs.readFile(file, "utf8"));
  return binCommands(record(pkg));
}
/** Per-resource indexes keep dependency cycles finite without flattening conflicting versions. */
export class RuntimeDependencyIndex {
  private locations = new Map<string, string>();
  private manifests = new Set<string>();
  private resolutions = new Map<string, Promise<Resolved | undefined>>();
  private layouts = new Map<string, Promise<boolean>>();
  private externalTrees = new Map<string, string>();
  private fallbackTrees = new Map<string, Target>();
  private emittedFallbacks = new Set<string>();
  private binLayouts = new Map<string, BinLayout>();
  readonly captured = new Set<string>();
  readonly packages: { actual: string; relative: string; pkg: Record<string, unknown> }[] = [];
  readonly sourceRoot: string;
  readonly relativeRoot: string;
  private inspect: (p: string) => Promise<void>;
  private retainExternalTrees: boolean;
  constructor(sourceRoot: string, relativeRoot: string, inspect: (p: string) => Promise<void>, retainExternalTrees = true) {
    this.sourceRoot = sourceRoot; this.relativeRoot = relativeRoot; this.inspect = inspect; this.retainExternalTrees = retainExternalTrees;
  }
  register(actual: string, relative: string, pkg: Record<string, unknown>) {
    const previous = this.locations.get(relative);
    if (previous && previous !== actual) throw new Error("Conflicting runtime dependency destination");
    if (!this.manifests.has(relative)) { this.packages.push({actual, relative, pkg}); this.manifests.add(relative); }
    this.locations.set(relative, actual);
  }
  markFile(relative: string) {
    for (let base = path.posix.dirname(relative); base === this.relativeRoot || base.startsWith(this.relativeRoot + "/"); base = path.posix.dirname(base)) {
      if (this.captured.has(base)) break;
      this.captured.add(base);
      if (base === this.relativeRoot) break;
    }
  }
  hasDependency(packageRelative: string, name: string) {
    for (const base of this.ancestors(packageRelative)) if (this.captured.has(base + "/node_modules/" + name)) return true;
    return false;
  }
  private *ancestors(relative: string) {
    for (let base = relative; base === this.relativeRoot || base.startsWith(this.relativeRoot + "/"); base = path.posix.dirname(base)) {
      if (path.posix.basename(base) !== "node_modules") yield base;
      if (base === this.relativeRoot) break;
    }
  }
  resolve(actual: string, name: string): Promise<Resolved | undefined> {
    const key = actual + "\0" + name;
    let pending = this.resolutions.get(key);
    if (!pending) {
      pending = (async () => {
        for (let probe = actual, depth = 0; depth < 64; depth++, probe = path.dirname(probe)) {
          if (path.basename(probe) !== "node_modules") {
            const candidate = path.join(probe, "node_modules", name);
            if (await state(candidate)) {
              const resolved = await fs.realpath(candidate);
              await this.inspect(resolved);
              return {actual: resolved, candidate};
            }
          }
          if (probe === path.dirname(probe)) break;
        }
      })();
      this.resolutions.set(key, pending);
    }
    return pending;
  }
  async dependency(actual: string, relative: string, name: string): Promise<Target | undefined> {
    const found = await this.resolve(actual, name);
    if (!found) return;
    // Reuse only a package that Node can reach at this destination, including cycles.
    let shadowed = false;
    for (const base of this.ancestors(relative)) {
      const destination = base + "/node_modules/" + name, existing = this.locations.get(destination);
      if (existing) {
        if (existing === found.actual) return {actual: found.actual, relative: destination};
        shadowed = true; break;
      }
    }
    let destination: string;
    const local = path.relative(this.sourceRoot, found.candidate);
    if (local && !local.startsWith(".." + path.sep) && local !== ".." && !path.isAbsolute(local)) {
      destination = this.relativeRoot + "/" + local.split(path.sep).join("/");
    } else {
      let tree: string | undefined, mappedTree: string | undefined;
      for (const [source, mapped] of this.externalTrees) if (found.candidate.startsWith(source + path.sep + "node_modules" + path.sep) && (!tree || source.length > tree.length)) { tree = source; mappedTree = mapped; }
      if (!tree) {
        const marker = found.candidate.lastIndexOf(path.sep + "node_modules" + path.sep);
        tree = found.candidate.slice(0, marker); mappedTree = this.relativeRoot;
        this.externalTrees.set(tree, mappedTree);
      }
      destination = mappedTree + "/" + path.relative(tree, found.candidate).split(path.sep).join("/");
    }
    if (shadowed || ![...this.ancestors(relative)].some(base => destination === base + "/node_modules/" + name)) destination = relative + "/node_modules/" + name;
    if (this.locations.has(destination) && this.locations.get(destination) !== found.actual) destination = relative + "/node_modules/" + name;
    // A conflicting ancestor needs its own local version. Never overwrite a reservation.
    if (this.locations.has(destination) && this.locations.get(destination) !== found.actual) throw new Error("Conflicting runtime dependency layout");
    this.locations.set(destination, found.actual);
    // Hoisted pnpm stores and binary shims belong to the sibling module tree.
    // Retain that tree too; copying only the selected package would lose them.
    if (this.retainExternalTrees && (!local || local === ".." || local.startsWith(".." + path.sep) || path.isAbsolute(local))) {
      const modules = path.resolve(found.candidate, ...name.split("/").map(() => ".."));
      if (![...this.fallbackTrees.values()].some(tree => modules === tree.actual || modules.startsWith(tree.actual + path.sep)) && await this.fullTree(path.dirname(modules))) {
        const treeRelative = destination.slice(0, -(name.length + 1));
        const previous = this.fallbackTrees.get(treeRelative);
        if (previous && previous.actual !== modules) throw new Error("Conflicting runtime dependency fallback trees");
        await this.inspect(modules);
        this.fallbackTrees.set(treeRelative, {actual: modules, relative: treeRelative});
      }
    }
    return {actual: found.actual, relative: destination};
  }
  pendingTrees() {
    const result: Target[] = [];
    for (const [relative, target] of this.fallbackTrees) if (!this.emittedFallbacks.has(relative)) { result.push(target); this.emittedFallbacks.add(relative); }
    return result;
  }
  /** Collect only registered runtime owners after the entire dependency closure is known. */
  async pendingBins(): Promise<Target[]> {
    const result = new Map<string, Target>();
    for (const entry of this.packages) {
      if (!this.captured.has(entry.relative)) continue;
      const marker = entry.relative.lastIndexOf("/node_modules/");
      if (marker < 0) continue;
      const packageName = entry.relative.slice(marker + "/node_modules/".length);
      if (!validDependencyName(packageName)) continue;
      const modules = path.resolve(entry.actual, ...packageName.split("/").map(() => ".."));
      const layout = this.binLayouts.get(modules);
      if (!layout) continue;
      const directory = await state(path.join(modules, ".bin"));
      if (!directory?.isDirectory() || directory.isSymbolicLink()) throw new Error("Runtime binary directory changed during scan");
      const commands = new Set(binCommands(entry.pkg).flatMap(command => [command, command + ".cmd", command + ".ps1"]));
      for (const file of layout.files.get(entry.actual) ?? []) {
        if (!commands.has(file.name)) continue;
        const stat = await state(file.actual);
        if (!stat?.isFile() || stat.isSymbolicLink()) throw new Error("Runtime binary changed during scan");
        const relative = entry.relative.slice(0, marker) + "/node_modules/.bin/" + file.name;
        const previous = result.get(relative);
        if (previous && previous.actual !== file.actual) throw new Error("Conflicting runtime binary destination");
        result.set(relative, {actual: file.actual, relative});
      }
    }
    return [...result.values()];
  }
  /** Unknown layouts retain their full tree. Inspect only package boundaries and bin manifests. */
  fullTree(actual: string): Promise<boolean> {
    let pending = this.layouts.get(actual);
    if (!pending) {
      pending = (async () => {
        const modules = path.join(actual, "node_modules"), root = await state(modules);
        if (!root) return false;
        if (!root.isDirectory() || root.isSymbolicLink()) return true;
        const names = await fs.readdir(modules), packages: string[] = [];
        for (const name of names) {
          if (name === ".package-lock.json" || name === ".bin") continue;
          if (name.startsWith(".")) return true;
          const candidate = path.join(modules, name), s = await state(candidate);
          if (!s?.isDirectory() || s.isSymbolicLink()) return true;
          if (name.startsWith("@")) {
            for (const child of await fs.readdir(candidate)) {
              const nested = path.join(candidate, child), st = await state(nested);
              if (!st?.isDirectory() || st.isSymbolicLink() || !(await state(path.join(nested, "package.json")))?.isFile()) return true;
              packages.push(nested);
            }
          } else {
            if (!(await state(path.join(candidate, "package.json")))?.isFile()) return true;
            packages.push(candidate);
          }
        }
        if (names.includes(".bin")) {
          const binaries = path.join(modules, ".bin"), stat = await state(binaries);
          if (!stat?.isDirectory() || stat.isSymbolicLink()) return true;
          const owners = new Map<string, string>(), folded = new Set<string>();
          try {
            for (const packageRoot of packages) for (const command of await binPackage(packageRoot)) {
              for (const suffix of ["", ".cmd", ".ps1"]) {
                const name = command + suffix, key = name.normalize("NFC").toLowerCase();
                if (folded.has(key)) return true;
                folded.add(key); owners.set(name, packageRoot);
              }
            }
          } catch { return true; }
          const files: BinLayout["files"] = new Map(), fileNames = new Set<string>();
          for (const name of await fs.readdir(binaries)) {
            const file = path.join(binaries, name), stat = await state(file), owner = owners.get(name), key = name.normalize("NFC").toLowerCase();
            if (!stat?.isFile() || stat.isSymbolicLink() || !owner || fileNames.has(key)) return true;
            fileNames.add(key);
            let owned = files.get(owner);
            if (!owned) { owned = []; files.set(owner, owned); }
            owned.push({actual: file, name});
          }
          this.binLayouts.set(modules, {files});
        }
        return false;
      })();
      this.layouts.set(actual, pending);
    }
    return pending;
  }
}
