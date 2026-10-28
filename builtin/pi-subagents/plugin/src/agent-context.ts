import { readFileSync, statSync } from "node:fs";
import { basename, dirname, join } from "node:path";

type ContextFile = { path: string; content: string };

/** Keep the SDK's scope/order, but never substitute other instruction files. */
export function agentsOnlyContextFiles(files: ContextFile[]): ContextFile[] {
  return files.flatMap(file => {
    const name = basename(file.path).toLowerCase();
    if (name === "agents.md") return [file];
    if (name !== "agents.override.md") return [];
    // SDK discovery selects the override first; this mode requests AGENTS.md itself.
    for (const filename of ["AGENTS.md", "AGENTS.MD"]) {
      const path = join(dirname(file.path), filename);
      try {
        if (!statSync(path).isFile()) continue;
        return [{ path, content: readFileSync(path, "utf8").replace(/^\uFEFF/, "") }];
      } catch (error) {
        if (["ENOENT", "ENOTDIR"].includes((error as NodeJS.ErrnoException).code ?? "")) continue;
        throw error;
      }
    }
    return [];
  });
}
