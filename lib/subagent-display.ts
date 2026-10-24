import type { AssistantContentBlock, ToolResultMessage } from "./types";

export const SUBAGENT_DISPLAY_META_TYPE = "pi-desktop:subagent-display";
export const SUBAGENT_DISPLAY_ORIGIN = "pi-subagents" as const;
const ACTIVE_SUBAGENT_TOOLS = new Set(["Agent", "get_subagent_result", "steer_subagent", "subagent_tasks"]);
/** Includes the retired tool only for reading persisted calls. */
export const SUBAGENT_DISPLAY_TOOLS = new Set([...ACTIVE_SUBAGENT_TOOLS, "SubagentWorkflow"]);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

const pluginToolSources = new Map<string, number>();

/** Only a successfully attached Desktop provider may contribute tool provenance. */
export function registerSubagentToolSource(path: string): () => void {
  pluginToolSources.set(path, (pluginToolSources.get(path) ?? 0) + 1);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    const remaining = (pluginToolSources.get(path) ?? 1) - 1;
    if (remaining > 0) pluginToolSources.set(path, remaining);
    else pluginToolSources.delete(path);
  };
}

/** Live provenance comes from the SDK registry, never just a tool's name. */
export function nativeSubagentToolNames(tools: readonly { name: string; sourceInfo?: unknown }[]): string[] {
  return tools.filter((tool) => ACTIVE_SUBAGENT_TOOLS.has(tool.name)
    && isRecord(tool.sourceInfo) && typeof tool.sourceInfo.path === "string"
    && (tool.sourceInfo.path === "<inline:pi-subagents>" || pluginToolSources.has(tool.sourceInfo.path)))
    .map((tool) => tool.name);
}

/** UI-only transport projection. Do not modify SDK messages or persisted model context. */
export function markSubagentToolCallsForDisplay(message: unknown, names: readonly string[]): unknown {
  if (!isRecord(message) || message.role !== "assistant" || !Array.isArray(message.content) || names.length === 0) return message;
  let changed = false;
  const content = message.content.map((block) => {
    if (!isRecord(block) || block.type !== "toolCall") return block;
    const name = typeof block.name === "string" ? block.name : block.toolName;
    if (typeof name !== "string" || !names.includes(name)) return block;
    changed = true;
    return { ...block, displayOrigin: SUBAGENT_DISPLAY_ORIGIN };
  });
  return changed ? { ...message, content } : message;
}

/** Persisted results also identify historical calls, including older Desktop versions. */
export function isSubagentControlBlock(
  block: AssistantContentBlock,
  results?: ReadonlyMap<string, ToolResultMessage>,
): boolean {
  if (block.type !== "toolCall" || !SUBAGENT_DISPLAY_TOOLS.has(block.toolName)) return false;
  if (block.displayOrigin === SUBAGENT_DISPLAY_ORIGIN) return true;
  const details = results?.get(block.toolCallId)?.details;
  return isRecord(details) && (details.kind === "pi-subagents" || details.kind === "pi-desktop-subagent");
}

export function isSubagentInternalMessage(message: { role?: string; customType?: string; details?: unknown }): boolean {
  if (message.role !== "custom" || !isRecord(message.details)) return false;
  const details = message.details;
  // Retired workflow results no longer have a live inspector; keep their text readable.
  if (message.customType === "subagent-notification" && typeof details.id === "string"
    && details.id.startsWith("wf_")) return false;
  if (details.displayOrigin === SUBAGENT_DISPLAY_ORIGIN
    && (message.customType === "subagent-notification" || message.customType === "subagent-task-state")) return true;
  if (message.customType !== "subagent-notification") return false;
  // Older native notifications had this structured payload, but no origin tag.
  // Never hide an arbitrary extension message just because its type matches.
  return typeof details.id === "string" && typeof details.description === "string"
    && typeof details.status === "string" && typeof details.toolUses === "number"
    && typeof details.durationMs === "number" && typeof details.resultPreview === "string";
}
