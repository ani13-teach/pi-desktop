import { SessionManager } from "@earendil-works/pi-coding-agent";
import { existsSync, writeFileSync } from "node:fs";
import { cacheSessionPath, invalidateSessionListCache } from "./session-reader";

export function forkSessionHistory(sessionManager: SessionManager, sessionFile: string | undefined, entryId: string) {
  if (!sessionManager.isPersisted()) return { cancelled: true as const };
  if (!sessionFile) throw new Error("Persisted session is missing a session file");
  const entry = sessionManager.getEntry(entryId);
  if (!entry) throw new Error("Invalid entry ID for forking");

  const sessionDir = sessionManager.getSessionDir();
  let forkedManager: SessionManager;
  let newSessionFile: string;
  if (!entry.parentId) {
    forkedManager = SessionManager.create(sessionManager.getCwd(), sessionDir, { parentSession: sessionFile });
    newSessionFile = forkedManager.getSessionFile()!;
  } else {
    forkedManager = SessionManager.open(sessionFile, sessionDir);
    const forkedPath = forkedManager.createBranchedSession(entry.parentId);
    if (!forkedPath) throw new Error("Failed to create forked session");
    newSessionFile = forkedPath;
  }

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
