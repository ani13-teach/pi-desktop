import type { BashAnalysis } from "./bash.ts";
import {
  isOrdinaryExtensionPath,
  resolveToolInputPath,
  shellPathTokenToPath,
} from "./paths.ts";

/** Detect extension targets even when a script embeds a path in its source. */
export function needsExtensionReview(
  toolName: string,
  input: Record<string, unknown>,
  cwd: string,
  analysis?: BashAnalysis,
): boolean {
  if (toolName === "write" || toolName === "edit") {
    const path = resolveToolInputPath(toolName, cwd, input.path);
    return path !== undefined && isOrdinaryExtensionPath(path, cwd);
  }
  if (toolName !== "bash" || !analysis) return false;

  const tokens = [
    ...analysis.redirectTargets,
    ...analysis.commands.flatMap((command) => command.effectiveCommand.args),
  ];
  for (const token of tokens) {
    const path = shellPathTokenToPath(token, cwd);
    if (path && isOrdinaryExtensionPath(path, cwd)) return true;
  }
  const source = analysis.source.replace(/\\/g, "/");
  return /(?:^|[\s'"`(=])[^\s'"`]*\.pi\/(?:agent\/)?extensions\//i.test(source);
}
