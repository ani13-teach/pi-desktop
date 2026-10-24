import { existsSync, readFileSync, realpathSync, statSync } from "node:fs";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import type { PluginPackageInfo } from "./api-types";

export function canonicalPluginPath(path: string): string {
  try { return realpathSync(path); } catch { return resolve(path); }
}
export function pathIsInside(root: string, path: string): boolean {
  const rel = relative(root, path);
  return rel === "" || (!isAbsolute(rel) && rel !== ".." && !rel.startsWith(`..${sep}`));
}
/** Both the lexical and real target must remain in the managed npm root. */
export function classifyPlugin(installedPath: string | undefined, npmRoots: string[]): PluginPackageInfo["kind"] {
  if (!installedPath) return "local";
  try {
    if (!statSync(installedPath).isDirectory()) return "local";
    const actual = realpathSync(installedPath);
    return npmRoots.some(root => existsSync(root)
      && pathIsInside(resolve(root), resolve(installedPath))
      && pathIsInside(realpathSync(root), actual)) ? "npm" : "local";
  } catch { return "local"; }
}
/** Convert only an exact managed package directory into an SDK npm source. */
export function managedNpmSource(installedPath: string | undefined, npmRoot: string, source: string): string | undefined {
  if (classifyPlugin(installedPath, [npmRoot]) !== "npm" || !installedPath) return undefined;
  try {
    const pkg = JSON.parse(readFileSync(join(installedPath, "package.json"), "utf8"));
    const name = pkg.name;
    if (typeof name !== "string" || !/^(?:@[a-z0-9._-]+\/)?[a-z0-9][a-z0-9._-]*$/.test(name)) return undefined;
    const expected = resolve(npmRoot, "node_modules", name);
    if (resolve(installedPath) !== expected || canonicalPluginPath(installedPath) !== canonicalPluginPath(expected)) return undefined;
    // Reject redirects to another managed package as well as escapes from npmRoot.
    if (canonicalPluginPath(expected) !== resolve(canonicalPluginPath(npmRoot), "node_modules", name)) return undefined;
    const declared = source.startsWith("npm:") ? source.slice(4) : undefined;
    if (declared === name || declared?.startsWith(name + "@")) return source;
    return "npm:" + name;
  } catch { return undefined; }
}
export function normalizedPluginName(name: string): string {
  return name.replace(/\\/g, "/").split("/").at(-1)!.replace(/\.(?:[cm]?js|ts)$/i, "").toLowerCase();
}
/** Read identity without importing any user code, including renamed symlink targets. */
export function pluginIdentityNames(path: string, packageName?: string): string[] {
  const names = new Set<string>();
  if (packageName) names.add(normalizedPluginName(packageName));
  for (const target of new Set([resolve(path), canonicalPluginPath(path)])) {
    names.add(normalizedPluginName(basename(target)));
    let dir = existsSync(target) && statSync(target).isDirectory() ? target : dirname(target);
    names.add(normalizedPluginName(basename(dir)));
    while (dir !== dirname(dir) && basename(dir) !== "node_modules") {
      const manifest = join(dir, "package.json");
      if (existsSync(manifest)) {
        try {
          const pkg = JSON.parse(readFileSync(manifest, "utf8"));
          if (typeof pkg.name === "string") names.add(normalizedPluginName(pkg.name));
        } catch { /* Invalid package metadata is not an identity. */ }
        names.add(normalizedPluginName(basename(dir)));
        break;
      }
      dir = dirname(dir);
    }
  }
  return [...names];
}
