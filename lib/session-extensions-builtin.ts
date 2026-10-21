import { realpathSync } from "node:fs";
import { getAgentDir, type InlineExtension } from "@earendil-works/pi-coding-agent";
import responsesInstructions from "../local-plugins/pi-shared-extensions/src/session-extensions/responses-instructions";
import codemodePreference from "../local-plugins/pi-shared-extensions/src/session-extensions/codemode-preference";
import modelThinkingMemory from "../local-plugins/pi-shared-extensions/src/session-extensions/model-thinking-memory";
import { DESKTOP_BUILTIN_IDS } from "./desktop-builtin-ids";
import { extensionCanonicalNames } from "./subagent-core/resource-policy";

export function createBuiltinSessionExtensions(agentDir = getAgentDir()): InlineExtension[] {
  return [
    { name: "responses-instructions", builtin: true, replaceable: true, factory: pi => responsesInstructions(pi, agentDir, { respectLegacyEnabled: false }) },
    { name: "codemode-preference", builtin: true, replaceable: true, factory: codemodePreference },
    { name: "model-thinking-memory", builtin: true, replaceable: true, factory: pi => modelThinkingMemory(pi, agentDir) },
  ];
}

/** Match legacy entries before importing, even while the corresponding builtin is disabled. */
export function isLegacySessionExtension(path: string, registeredBuiltins: readonly string[]): boolean {
  if (path.startsWith("builtin:")) return false;
  let realPath = path;
  try { realPath = realpathSync(path); } catch { /* Discovery may include a missing explicit file. */ }
  const names = new Set([...extensionCanonicalNames(path), ...extensionCanonicalNames(realPath)]);
  return DESKTOP_BUILTIN_IDS.some(id => registeredBuiltins.includes(id) && names.has(id));
}
