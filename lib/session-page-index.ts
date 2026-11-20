import { closeSync, fstatSync, openSync, readSync } from "node:fs";
import { CURRENT_SESSION_VERSION, SessionManager, type FileEntry, type SessionEntry, type SessionHeader } from "@earendil-works/pi-coding-agent";

interface Location { offset: number; length: number; index: number }
interface PageIndex {
  header: SessionHeader;
  entries: SessionEntry[];
  locations: Map<string, Location>;
  firstUserId?: string;
}

// Only the last large, dormant transcript stays indexed. Small files and legacy
// formats use the SDK's normal loader, including its version migrations.
let cached: { path: string; stamp: string; index: PageIndex } | undefined;

function compact(entry: SessionEntry): SessionEntry {
  if (entry.type === "compaction" || entry.type === "branch_summary") return { ...entry, summary: "", details: undefined };
  if (entry.type === "custom_message") return { ...entry, content: "", details: undefined };
  if (entry.type !== "message") return entry;
  const msg = entry.message;
  if (msg.role === "bashExecution") return { ...entry, message: { ...msg, command: "", output: "" } };
  if (!("content" in msg)) return entry;
  // Copy prefixes out of potentially multi-MiB strings: V8 substring views
  // can otherwise pin the entire original text in the index.
  const prefix = (s: string) => Buffer.from(s.slice(0, 320)).toString();
  const content = typeof msg.content === "string" ? prefix(msg.content) : Array.isArray(msg.content)
    ? msg.content.map(block => block.type === "text" ? { type: "text", text: prefix(block.text) } : { type: block.type }) : [];
  return { ...entry, message: { role: msg.role, timestamp: msg.timestamp, content,
    ...("usage" in msg ? { usage: msg.usage } : {}), ...("model" in msg ? { model: msg.model, provider: msg.provider } : {}) } } as SessionEntry;
}

function scan(fd: number): PageIndex | undefined {
  let header: SessionHeader | undefined;
  const entries: SessionEntry[] = [];
  const locations = new Map<string, Location>();
  let firstUserId: string | undefined;
  let offset = 0;
  const consume = (line: Buffer) => {
    const start = offset;
    offset += line.length + 1;
    let entry: FileEntry;
    try { entry = JSON.parse(line.toString("utf8")); } catch { return; }
    if (!entry || typeof entry.id !== "string") return;
    if (entry.type === "session") { header ??= entry; return; }
    locations.set(entry.id, { offset: start, length: line.length, index: entries.length });
    if (!firstUserId && entry.type === "message" && entry.message.role === "user") firstUserId = entry.id;
    entries.push(compact(entry));
  };
  let parts: Buffer[] = [];
  for (;;) {
    const chunk = Buffer.allocUnsafe(64 * 1024);
    const count = readSync(fd, chunk, 0, chunk.length, null);
    if (!count) break;
    const data = chunk.subarray(0, count);
    let start = 0;
    for (let end = data.indexOf(10); end >= 0; end = data.indexOf(10, start)) {
      const piece = data.subarray(start, end);
      consume(parts.length ? Buffer.concat([...parts, piece]) : piece);
      parts = [];
      if (!header || header.version !== CURRENT_SESSION_VERSION) return undefined;
      start = end + 1;
    }
    if (start < count) parts.push(data.subarray(start));
  }
  if (parts.length) consume(Buffer.concat(parts));
  return header?.version === CURRENT_SESSION_VERSION ? { header, entries, locations, firstUserId } : undefined;
}

export function openSessionPage(path: string, tail: number, leaf?: string, before?: string, includeFirstUser = false): SessionManager {
  const fd = openSync(path, "r");
  try {
    const stat = fstatSync(fd);
    if (stat.size < 1024 * 1024) return SessionManager.open(path);
    const stamp = `${stat.dev}:${stat.ino}:${stat.size}:${stat.mtimeMs}:${stat.ctimeMs}`;
    const index = cached?.path === path && cached.stamp === stamp ? cached.index : scan(fd);
    if (!index) return SessionManager.open(path);
    cached = { path, stamp, index };
    const entries = index.entries.slice();
    const load = (id: string) => {
      const loc = index.locations.get(id);
      if (!loc) return;
      const buf = Buffer.allocUnsafe(loc.length);
      let received = 0;
      while (received < buf.length) {
        const n = readSync(fd, buf, received, buf.length - received, loc.offset + received);
        if (!n) throw new Error("Session changed while reading history");
        received += n;
      }
      const full = JSON.parse(buf.toString("utf8"));
      if (full.id !== id) throw new Error("Session changed while reading history");
      entries[loc.index] = full;
      return full.parentId as string | null;
    };
    const beforeLoc = before ? index.locations.get(before) : undefined;
    let id = before ? (beforeLoc && entries[beforeLoc.index].parentId) : leaf ?? entries.at(-1)?.id;
    const loaded = new Set<string>();
    while (id && loaded.size < tail && !loaded.has(id)) {
      loaded.add(id);
      id = load(id);
    }
    if (includeFirstUser && index.firstUserId && !loaded.has(index.firstUserId)) load(index.firstUserId);
    return SessionManager.inMemory(index.header.cwd, undefined, [index.header, ...entries]);
  } finally { closeSync(fd); }
}
