import { BACKUP_RESTORED_EVENT } from "../shared/backup-preferences.ts";

const STORAGE_KEY = "pi-thinking-expanded";
const listeningWindows = new WeakSet<Window>();

function ensureRestoreListener(): void {
  if (listeningWindows.has(window)) return;
  listeningWindows.add(window);
  window.addEventListener(BACKUP_RESTORED_EVENT, (event) => {
    if (event.type === BACKUP_RESTORED_EVENT) window.dispatchEvent(new Event(THINKING_EXPANDED_EVENT));
  });
}

// Broadcast so already-mounted ThinkingBlock instances update when the
// preference changes in the settings panel.
export const THINKING_EXPANDED_EVENT = "pi-thinking-expanded-changed";

export function isThinkingExpandedByDefault(): boolean {
  if (typeof window === "undefined") return false;
  ensureRestoreListener();
  try {
    return window.localStorage.getItem(STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

export function setThinkingExpandedByDefault(expanded: boolean): void {
  window.localStorage.setItem(STORAGE_KEY, String(expanded));
  window.dispatchEvent(new Event(THINKING_EXPANDED_EVENT));
}
