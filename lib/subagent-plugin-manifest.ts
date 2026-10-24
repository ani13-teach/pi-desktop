import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";

export interface SubagentPluginManifest {
  protocolVersion: number;
  role: "executor";
}

/** Inspect declarations without executing plugin code. */
export function readSubagentPluginManifest(entryPath: string): SubagentPluginManifest | undefined {
  if (entryPath.startsWith("builtin:") || entryPath.startsWith("<")) return undefined;
  const entry = resolve(entryPath);
  let dir = dirname(entry);
  for (;;) {
    if (basename(dir) === "node_modules") return undefined;
    const file = join(dir, "package.json");
    if (existsSync(file)) {
      try {
        const pkg = JSON.parse(readFileSync(file, "utf8"));
        if (!Array.isArray(pkg.pi?.extensions)
          || !pkg.pi.extensions.some((path: unknown) => typeof path === "string" && resolve(dir, path) === entry)) return undefined;
        const metadata = pkg.pi?.desktop?.subagents;
        if (metadata?.role !== "executor") return undefined;
        return { protocolVersion: metadata.protocolVersion, role: "executor" };
      } catch { return undefined; }
    }
    const parent = dirname(dir);
    if (parent === dir) return undefined;
    dir = parent;
  }
}

export const SUBAGENT_PLUGIN_REGISTER_EVENT = "pi-desktop:subagents:register:v1";
export const SUBAGENT_PLUGIN_SELECT_EVENT = "pi-desktop:subagents:select:v1";
export const SUBAGENT_PLUGIN_QUERY_EVENT = "pi-desktop:subagents:query:v1";
