import { SessionManager } from "@earendil-works/pi-coding-agent";
import { existsSync, writeFileSync } from "node:fs";
import { cacheSessionPath, invalidateSessionListCache } from "./session-reader";

export function forkSessionHistory(sessionManager: SessionManager, sessionFile: string | undefined, entryId: string) {
  if (!sessionManager.isPersisted()) return { cancelled: true as const };
  if (!sessionFile) throw new Error("Persisted session is missing a session file");
  const entry = sessionManager.getEntry(entryId);
  if (!entry) throw new Error("Invalid entry ID for forking");

  const sessionDir = sessionManager.getSessionDir();
  const branch = sessionManager.getBranch();
  const selectedIndex = branch.findIndex(candidate => candidate.id === entryId);
  let leafId = entryId;
  // A prompt's fork includes its complete turn, stopping before the next prompt.
  // Walk the active path so answers on abandoned branches cannot be copied.
  if (selectedIndex >= 0 && (entry.type === "custom_message" || (entry.type === "message" && entry.message.role === "user"))) {
    for (const candidate of branch.slice(selectedIndex + 1)) {
      if (candidate.type === "message" && candidate.message.role === "user") break;
      leafId = candidate.id;
    }
  }
  // A tool call and all its results must travel together when continuing a chat.
  // While a tool is running, copy the history just before that unfinished batch.
  const path = sessionManager.getBranch(leafId);
  const pendingTools = new Map<string, number>();
  for (const [index, candidate] of path.entries()) {
    if (candidate.type !== "message") continue;
    if (candidate.message.role === "assistant") {
      for (const block of candidate.message.content) {
        if (block.type === "toolCall") pendingTools.set(block.id, index);
      }
    } else if (candidate.message.role === "toolResult") {
      pendingTools.delete(candidate.message.toolCallId);
    }
  }
  if (pendingTools.size > 0) {
    const firstPendingIndex = Math.min(...pendingTools.values());
    leafId = path[firstPendingIndex - 1]?.id ?? entryId;
  }
  const forkedManager = SessionManager.open(sessionFile, sessionDir);
  const newSessionFile = forkedManager.createBranchedSession(leafId);
  if (!newSessionFile) throw new Error("Failed to create forked session");

  // The SDK defers writing branches without conversation messages.
  if (!existsSync(newSessionFile)) {
    const header = forkedManager.getHeader();
    if (!header) throw new Error("Forked session is missing a session header");
    const content = [header, ...forkedManager.getEntries()].map(entry => JSON.stringify(entry)).join("\n") + "\n";
    writeFileSync(newSessionFile, content, { encoding: "utf8", flag: "wx" });
  }
  const newSessionId = forkedManager.getSessionId();
  cacheSessionPath(newSessionId, newSessionFile);
  invalidateSessionListCache();
  return { cancelled: false as const, newSessionId };
}

export function persistSessionNavigation(sessionManager: SessionManager): void {
  // A bare branch() only moves an in-memory cursor. An append-only metadata
  // entry retains that position on reopen without adding model-visible content.
  sessionManager.appendCustomEntry("pi-desktop:branch-navigation", { version: 1 });
  invalidateSessionListCache();
}

export function navigateSessionHistory(sessionManager: SessionManager, targetId: string) {
  const entry = sessionManager.getEntry(targetId);
  if (!entry) throw new Error("Invalid entry ID for navigation");
  const editMessage = entry.type === "custom_message" || (entry.type === "message" && entry.message.role === "user");
  const leafId = editMessage ? entry.parentId : entry.id;
  if (!editMessage && leafId === sessionManager.getLeafId()) return { cancelled: false };
  if (leafId === null) sessionManager.resetLeaf();
  else sessionManager.branch(leafId);
  persistSessionNavigation(sessionManager);
  return { cancelled: false };
}
