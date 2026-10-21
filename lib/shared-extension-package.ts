import { readFileSync, realpathSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";

const owners: Record<string, string> = {
  "responses-instructions": "responses-instructions",
  "codemode-preference": "codemode-preference",
  "model-thinking-memory": "model-thinking-memory",
  "rpiv-todo": "pi-desktop-rpiv-todo",
  "project-command-bash": "pi-desktop-project-command-environment",
  mcp: "mcp", codemode: "codemode", "tool-search": "tool-search",
};

/** A shared disk entry must not execute when this host already owns its factory. */
export function isOwnedSharedExtension(path: string, hostNames: ReadonlySet<string>): boolean {
  if (path.startsWith("builtin:") || path.startsWith("<inline:")) return false;
  let entry = resolve(path);
  try { entry = realpathSync(entry); } catch { /* Missing paths are handled by the loader. */ }
  const owner = owners[basename(entry).replace(/\.(?:[cm]?js|ts)$/, "")];
  if (!owner || !hostNames.has(owner)) return false;
  for (let dir = dirname(entry); dirname(dir) !== dir; dir = dirname(dir)) {
    if (basename(dir) === "node_modules") return false;
    let manifest;
    try { manifest = JSON.parse(readFileSync(join(dir, "package.json"), "utf8")); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") continue;
      return false;
    }
    return manifest.name === "@local/pi-shared-extensions" && Array.isArray(manifest.pi?.extensions)
      && manifest.pi.extensions.some((item: unknown) => typeof item === "string" && resolve(dir, item) === entry);
  }
  return false;
}
