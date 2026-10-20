import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { readSubagentPluginManifest } from "./subagent-plugin-manifest";

export interface SubagentPluginPathOptions {
  /** Absolute package directory or entry path; false disables default discovery. */
  defaultPlugin?: string | false;
  moduleUrl?: string | URL;
}

/** Locate the shipped package without consulting the session working directory. */
export function defaultSubagentPluginPath(options: SubagentPluginPathOptions = {}): string | undefined {
  if (options.defaultPlugin === false) return undefined;
  const dir = dirname(fileURLToPath(options.moduleUrl ?? import.meta.url));
  const candidates = typeof options.defaultPlugin === "string"
    ? [options.defaultPlugin]
    : [join(dir, "local-plugins/pi-subagents"), resolve(dir, "../local-plugins/pi-subagents")];
  for (const candidate of candidates) {
    const entry = candidate.endsWith(".ts") || candidate.endsWith(".js") ? candidate : join(candidate, "extension.ts");
    if (existsSync(entry) && readSubagentPluginManifest(entry)) return resolve(entry);
  }
  return undefined;
}
