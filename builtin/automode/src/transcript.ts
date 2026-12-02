import type { ExtensionContext } from "@earendil-works/pi-coding-agent";
import { resolve } from "node:path";
import { branchStates, ENTRY as GRILL_ENTRY, validateSnapshot } from "../../pi-grill-me/src/state.ts";
import { truncateMiddle } from "./utils.ts";
const CHARS_PER_APPROX_TOKEN = 4;

type TranscriptEntry = {
  index: number;
  order: number;
  kind: "user" | "tool";
  clarification?: boolean;
  text: string;
};

export type ClassifierTranscriptBudgets = {
  maxUserTokens: number;
  maxToolTokens: number;
};

function flattenUserContent(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .filter(
      (block): block is { type: string; text?: string } =>
        !!block && typeof block === "object" && "type" in block,
    )
    .filter((block) => block.type === "text" && typeof block.text === "string")
    .map((block) => block.text ?? "")
    .join("\n");
}

function collectAssistantToolCalls(content: unknown): Array<{
  name: string;
  input: unknown;
}> {
  if (!Array.isArray(content)) return [];
  return content
    .filter(
      (
        block,
      ): block is {
        type: string;
        name?: string;
        arguments?: unknown;
        input?: unknown;
      } => !!block && typeof block === "object" && "type" in block,
    )
    .filter((block) => block.type === "toolCall" || block.type === "tool_use")
    .map((block) => ({
      name: String(block.name ?? "tool"),
      input: "arguments" in block ? block.arguments : block.input,
    }));
}

export function approximateTokenCount(text: string): number {
  return Math.ceil(text.length / CHARS_PER_APPROX_TOKEN);
}

function truncateToTokenCap(
  text: string,
  maxTokens: number,
): { text: string; truncated: boolean } {
  if (approximateTokenCount(text) <= maxTokens) {
    return { text, truncated: false };
  }
  const maxCharacters = Math.max(1, maxTokens * CHARS_PER_APPROX_TOKEN);
  const omittedTokens = Math.max(
    1,
    approximateTokenCount(text) - maxTokens,
  );
  const marker = `<truncated approx_tokens="${omittedTokens}" />`;
  if (marker.length >= maxCharacters) {
    return { text: marker.slice(0, maxCharacters), truncated: true };
  }

  const retainedCharacters = maxCharacters - marker.length;
  const prefixCharacters = Math.ceil(retainedCharacters * 0.65);
  const suffixCharacters = retainedCharacters - prefixCharacters;
  return {
    text: `${text.slice(0, prefixCharacters)}${marker}${
      suffixCharacters > 0 ? text.slice(-suffixCharacters) : ""
    }`,
    truncated: true,
  };
}

function collectClarificationEntries(ctx: ExtensionContext): TranscriptEntry[] {
  const branch = ctx.sessionManager.getBranch();
  const index = branch.findLastIndex((entry) =>
    entry.type === "custom" && entry.customType === GRILL_ENTRY
  );
  const entry = branch[index];
  if (!entry || entry.type !== "custom") return [];

  try {
    const snapshot = validateSnapshot(entry.data);
    if (
      snapshot.owner.sessionId !== ctx.sessionManager.getSessionId() ||
      snapshot.owner.workspace !== resolve(ctx.cwd) ||
      (snapshot.status !== "completed" && snapshot.status !== "settled")
    ) return [];

    const states = branchStates(snapshot);
    const answers = snapshot.questions
      .filter((question) => states[question.id] === "active" && question.answer !== undefined)
      .map((question) => ({ question: question.question, answer: question.answer }));
    const feedback = (snapshot.feedback ?? []).map((item) => item.text);
    if (answers.length === 0 && feedback.length === 0) return [];
    // Keep answers and restrictions atomic so a budget cannot retain consent
    // while silently discarding another answer that limits it.
    return [{
      index,
      order: 0,
      kind: "user",
      clarification: true,
      text: `User clarification: ${JSON.stringify({ task: snapshot.query, answers, feedback })}`,
    }];
  } catch {
    // Invalid latest state must not revive an older authorization.
    return [];
  }
}

function collectTranscriptEntries(ctx: ExtensionContext): TranscriptEntry[] {
  const entries: TranscriptEntry[] = [];
  const sessionManager = ctx.sessionManager as typeof ctx.sessionManager & {
    buildContextEntries?: () => ReturnType<typeof ctx.sessionManager.getBranch>;
  };
  const branch = sessionManager.getBranch();
  const branchIndices = new Map(branch.map((entry, index) => [entry.id, index]));
  const contextEntries = sessionManager.buildContextEntries?.() ?? branch;

  for (const [contextIndex, entry] of contextEntries.entries()) {
    const index = entry.id ? branchIndices.get(entry.id) ?? contextIndex : contextIndex;
    if (entry.type !== "message") continue;
    const message = entry.message as { role?: string; content?: unknown };
    if (message.role === "user") {
      const text = flattenUserContent(message.content).trim();
      if (text) entries.push({ index, order: 0, kind: "user", text });
      continue;
    }
    if (message.role !== "assistant") continue;

    for (const [order, toolCall] of collectAssistantToolCalls(
      message.content,
    ).entries()) {
      entries.push({
        index,
        order,
        kind: "tool",
        text: `${toolCall.name}: ${JSON.stringify(toolCall.input)}`,
      });
    }
  }

  entries.push(...collectClarificationEntries(ctx));
  return entries.sort((left, right) => left.index - right.index || left.order - right.order);
}

function selectUserEntries(
  entries: TranscriptEntry[],
  maxTokens: number,
): { selected: TranscriptEntry[]; omitted: boolean } {
  const users = entries.filter((entry) => entry.kind === "user");
  if (users.length === 0) return { selected: [], omitted: false };

  const rendered = users.map((entry) => ({ ...entry, text: `User: ${entry.text}` }));
  const clarificationIndex = rendered.findLastIndex((entry) => entry.clarification);
  const latestChatIndex = rendered.findLastIndex((entry) => !entry.clarification);
  const anchors = [...new Set([latestChatIndex, 0])]
    .filter((index) => index >= 0 && !rendered[index].clarification);
  const selected = new Map<number, TranscriptEntry>();
  let usedTokens = 0;
  let truncatedAny = false;

  const include = (index: number, cap: number): void => {
    if (selected.has(index) || cap <= 0) return;
    const entry = rendered[index];
    if (!entry) return;
    // Partial clarification records must never become authorization evidence.
    if (entry.clarification && approximateTokenCount(entry.text) > cap) return;
    const truncated = truncateToTokenCap(entry.text, cap);
    selected.set(index, { ...entry, text: truncated.text });
    usedTokens += approximateTokenCount(truncated.text);
    truncatedAny ||= truncated.truncated;
  };

  // Reserve the complete current clarification first, while keeping room for
  // newer chat restrictions. Split the remaining budget between intent anchors.
  if (clarificationIndex >= 0) {
    const chatReserve = latestChatIndex < 0 ? 0 : Math.min(
      approximateTokenCount(rendered[latestChatIndex].text),
      Math.max(1, Math.floor(maxTokens / 3)),
    );
    include(clarificationIndex, maxTokens - chatReserve);
  }
  const anchorBudget = Math.max(1, Math.floor((maxTokens - usedTokens) / Math.max(1, anchors.length)));
  for (const [position, index] of anchors.entries()) {
    const reserved = anchors.slice(position + 1).reduce((total, next) =>
      total + Math.min(approximateTokenCount(rendered[next].text), anchorBudget), 0);
    include(index, maxTokens - usedTokens - reserved);
  }
  for (let index = rendered.length - 1; index >= 0; index -= 1) {
    include(index, maxTokens - usedTokens);
  }

  return {
    selected: [...selected.entries()].sort(([left], [right]) => left - right).map(([, entry]) => entry),
    omitted: selected.size < users.length || truncatedAny,
  };
}

function selectToolEntries(
  entries: TranscriptEntry[],
  maxTokens: number,
): { selected: TranscriptEntry[]; omitted: boolean } {
  const tools = entries.filter((entry) => entry.kind === "tool");
  const selected: TranscriptEntry[] = [];
  let usedTokens = 0;

  for (let index = tools.length - 1; index >= 0; index -= 1) {
    const entry = tools[index];
    if (!entry) continue;
    const truncated = truncateToTokenCap(
      `ToolCall ${entry.text}`,
      maxTokens,
    );
    const tokens = approximateTokenCount(truncated.text);
    if (usedTokens + tokens > maxTokens) continue;
    selected.push({ ...entry, text: truncated.text });
    usedTokens += tokens;
  }

  selected.reverse();
  return {
    selected,
    omitted: selected.length < tools.length || tools.some((entry) =>
      approximateTokenCount(`ToolCall ${entry.text}`) >
        maxTokens
    ),
  };
}

/** Build evidence from user text, saved clarification answers, and tool-call payloads. */
export function buildClassifierTranscript(
  ctx: ExtensionContext,
  budgets: ClassifierTranscriptBudgets,
): string {
  const entries = collectTranscriptEntries(ctx);
  const users = selectUserEntries(entries, budgets.maxUserTokens);
  const tools = selectToolEntries(entries, budgets.maxToolTokens);
  const selected = [...users.selected, ...tools.selected].sort(
    (left, right) => left.index - right.index || left.order - right.order,
  );
  if (users.omitted) {
    selected.push({
      index: Number.MAX_SAFE_INTEGER, order: 0, kind: "user",
      text: "<user_evidence_incomplete />",
    });
  }
  if (users.omitted || tools.omitted) {
    selected.push({
      index: Number.MAX_SAFE_INTEGER,
      order: 0,
      kind: "tool",
      text: "<transcript_entries_omitted />",
    });
  }
  return selected.map((entry) => entry.text).join("\n");
}

export function loadedContextFromSystemPromptOptions(options: unknown): string {
  const contextFiles = (
    options as
      | { contextFiles?: Array<{ path?: string; content?: string }> }
      | undefined
  )?.contextFiles;
  if (!Array.isArray(contextFiles)) return "";
  return contextFiles
    .map(
      (file) =>
        `# ${file.path ?? "context"}\n${
          truncateMiddle(file.content ?? "", 4000)
        }`,
    )
    .join("\n\n");
}
