import { Console } from "node:console";
import { existsSync } from "node:fs";
import { delimiter, dirname, join } from "node:path";

export const MAX_NATIVE_FRAME = 16 * 1024 * 1024;

/** The same system-locale date/time rules as MessageView.formatTime. */
export function formatNativeMessageTimes(params: unknown, now = new Date()): { timestamp: number; label: string }[] {
  const values = (params as { timestamps?: unknown })?.timestamps;
  const locale = (params as { locale?: unknown })?.locale;
  if (locale !== undefined && (typeof locale !== "string" || locale.length > 85 || !locale.length)) throw new Error("Invalid timestamp locale");
  const locales = typeof locale === "string" ? [locale] : [];
  if (!Array.isArray(values) || values.length > 1000) throw new Error("Invalid timestamp batch");
  return values.map(timestamp => {
    if (typeof timestamp !== "number" || !Number.isSafeInteger(timestamp) || Math.abs(timestamp) > 8.64e15) throw new Error("Invalid message timestamp");
    if (!timestamp) return { timestamp, label: "" };
    const d = new Date(timestamp);
    const time = d.toLocaleTimeString(locales, { hour: "2-digit", minute: "2-digit" });
    const today = d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth() && d.getDate() === now.getDate();
    const date = today ? "" : d.toLocaleDateString(locales, { month: "short", day: "numeric", year: d.getFullYear() !== now.getFullYear() ? "numeric" : undefined });
    return { timestamp, label: today ? time : `${date} ${time}` };
  });
}

/** Length-prefixed JSON; bounded before allocation and unaffected by embedded newlines. */
export class NativeFrameDecoder {
  private pending = Buffer.alloc(0);
  private expected = 0;
  private readonly receive: (message: unknown) => void;
  constructor(receive: (message: unknown) => void) { this.receive = receive; }

  push(chunk: Buffer): void {
    let input = chunk;
    while (input.length) {
      const needed = (this.expected || 4) - this.pending.length;
      const part = input.subarray(0, needed);
      this.pending = this.pending.length ? Buffer.concat([this.pending, part]) : Buffer.from(part);
      input = input.subarray(part.length);
      if (this.pending.length !== (this.expected || 4)) continue;
      if (!this.expected) {
        this.expected = this.pending.readUInt32LE();
        this.pending = Buffer.alloc(0);
        if (!this.expected || this.expected > MAX_NATIVE_FRAME) throw new Error("Invalid native frame length");
      } else {
        const message: unknown = JSON.parse(this.pending.toString("utf8"));
        this.expected = 0;
        this.pending = Buffer.alloc(0);
        this.receive(message);
      }
    }
  }

  end(): void {
    if (this.expected || this.pending.length) throw new Error("Truncated native frame");
  }
}

export function encodeNativeFrame(message: unknown): Buffer {
  const body = Buffer.from(JSON.stringify(message), "utf8");
  if (!body.length || body.length > MAX_NATIVE_FRAME) throw new Error("Native frame exceeds limit");
  const header = Buffer.alloc(4);
  header.writeUInt32LE(body.length);
  return Buffer.concat([header, body]);
}

/** Reuses the backend's message lifecycle without a second Node bridge process. */
export async function installNativeTransport(): Promise<void> {
  if (process.env.PI_NATIVE_TRANSPORT !== "stdio") return;
  const output = process.stdout.write.bind(process.stdout);
  const runtime = dirname(process.execPath);
  if (existsSync(join(runtime, "node_modules", "npm", "bin", "npm-cli.js"))) {
    const prefix = [runtime];
    const identity = (value: string) => process.platform === "win32" ? value.toLowerCase() : value;
    const ownPaths = new Set(prefix.map(identity));
    process.env.PATH = [...prefix, ...(process.env.PATH ?? "").split(delimiter).filter(value => value && !ownPaths.has(identity(value)))].join(delimiter);
  }
  // The pinned SDK also redirects child-process inherited stdout when its guard is active.
  const guard = await import(new URL("./core/output-guard.js", import.meta.resolve("@earendil-works/pi-coding-agent")).href);
  guard.takeOverStdout();
  globalThis.console = new Console({ stdout: process.stderr, stderr: process.stderr });
  let queued = 0;
  process.send = ((message: unknown) => {
    const frame = encodeNativeFrame(message);
    queued += frame.length;
    if (queued > MAX_NATIVE_FRAME * 2) throw new Error("Native output queue exceeds limit");
    return output(frame, () => { queued -= frame.length; });
  }) as typeof process.send;
  const decoder = new NativeFrameDecoder(message => process.emit("message", message as never, undefined));
  const fail = (error: unknown) => {
    console.error("[native] transport failed", error);
    process.stdin.destroy();
    process.emit("disconnect");
  };
  process.stdin.on("data", (chunk: Buffer) => {
    try { decoder.push(chunk); } catch (error) { fail(error); }
  });
  process.stdin.once("end", () => {
    try { decoder.end(); } catch (error) { console.error("[native]", error); }
    process.emit("disconnect");
  });
  process.stdin.once("error", fail);
  process.stdout.once("error", fail);
}
