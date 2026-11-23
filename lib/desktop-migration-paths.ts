import { readFile, readdir, writeFile } from "node:fs/promises";
import { join, relative, resolve, sep } from "node:path";
import { sourceAbsolute, sourceRelative } from "./backup/source-paths.ts";

/** Relocate known configuration fields and session relations, preserving conversation text. */
export async function relocateDesktopPaths(stage: string, source: string, target: string, homeTarget: string): Promise<void> {
  const oldHome = resolve(source, "..", "..");
  const bindings = [[source, target], [join(oldHome, ".agents"), join(homeTarget, ".agents")]];
  const remap = (value: unknown): unknown => {
    if (typeof value !== "string") return value;
    const expanded = value.startsWith("~/") || value.startsWith("~\\") ? join(oldHome, value.slice(2)) : value;
    if (!sourceAbsolute(expanded)) return value;
    for (const [from, to] of bindings) {
      const rel = sourceRelative(from, expanded);
      if (rel !== undefined) return join(to, ...rel.split("/"));
    }
    return value;
  };
  const fields = new Set(["sessionDir", "cwd", "path", "baseDir", "command", "installedPath", "parentSessionPath"]);
  const arrays = new Set(["args", "arguments", "extensions", "skills", "prompts", "themes", "removedLocalExtensions"]);
  const rewrite = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(rewrite);
    if (!value || typeof value !== "object") return value;
    return Object.fromEntries(Object.entries(value).map(([key, item]) => {
      if (fields.has(key)) return [key, remap(item)];
      if (arrays.has(key) && Array.isArray(item)) return [key, item.map(v => {
        if (typeof v !== "string") return v;
        const prefix = /^[!+-]/.test(v) ? v[0] : "";
        return prefix + String(remap(v.slice(prefix.length)));
      })];
      if (key === "packages" && Array.isArray(item)) return [key, item.map(v => typeof v === "string" ? remap(v) : v && typeof v === "object" ? { ...v, source: remap(v.source) } : v)];
      return [key, rewrite(item)];
    }));
  };
  async function walk(dir: string): Promise<void> {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const file = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!["node_modules", ".git", "logs", ".backup-history", ".backup-transactions"].includes(entry.name)) await walk(file);
        continue;
      }
      if (!entry.isFile()) continue;
      const rel = relative(stage, file).split(sep).join("/");
      if (/^(?:sessions\/)/.test(rel) && entry.name.endsWith(".jsonl")) {
        const original = await readFile(file, "utf8");
        let changed = false;
        const lines = original.split("\n").map(line => {
          if (!line) return line;
          try {
            const row = JSON.parse(line);
            if (row.type === "session" && row.parentSession) { const next = remap(row.parentSession); if (next !== row.parentSession) { row.parentSession = next; changed = true; return JSON.stringify(row); } }
            if (row.type === "custom" && row.customType === "pi-desktop:subagent" && row.data?.parentSessionPath) { const next = remap(row.data.parentSessionPath); if (next !== row.data.parentSessionPath) { row.data.parentSessionPath = next; changed = true; return JSON.stringify(row); } }
          } catch { /* Preserve historical non-JSON rows. */ }
          return line;
        });
        if (changed) await writeFile(file, lines.join("\n"));
      } else if (/^(?:settings|mcp|subagents|\.local-plugin-installation)\.json$/.test(rel)) {
        const original = await readFile(file, "utf8");
        const next = rewrite(JSON.parse(original.replace(/^\uFEFF/, "")));
        if (JSON.stringify(next) !== JSON.stringify(JSON.parse(original.replace(/^\uFEFF/, "")))) await writeFile(file, JSON.stringify(next, null, 2) + "\n");
      }
    }
  }
  await walk(stage);
}
