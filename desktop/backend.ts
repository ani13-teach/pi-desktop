/**
 * Backend process: hosts the ported pi-desktop server code.
 *
 * Nothing is exposed over the network. The renderer sends HTTP-shaped requests
 * over Electron IPC, this process runs the original App Router handler, and the
 * response travels back the same way. Streaming responses are pulled chunk by
 * chunk, so a slow window applies real backpressure instead of buffering.
 */
import { randomUUID } from "node:crypto";
import { installNativeTransport } from "./native-transport";
import { limitNativeStream, nativeBufferedStream } from "./native-stream";
import type { RouterRequest } from "../services/http-router";
import { killTerminal } from "../lib/terminal-manager";
import { stopNpxProcesses } from "../lib/npx";
import { configureOutboundNetworking, handleProxyMessage } from "./system-proxy";
import { BackendTaskBarrier, isPassiveEventRead, runtimeResourcesBusy } from "./backend-lifecycle";
import type { ParamsOf } from "../shared/contract";

// Outbound networking is configured before the routes are loaded, because a
// route module may hold settings that were read at import time. Loading them
// afterwards keeps that order visible instead of relying on it by accident.
// Proxy environment variables win; otherwise the process asks the main process
// for the system's proxy decision per request.
await installNativeTransport();
configureOutboundNetworking();

const { handleRequest } = await import("../services/http-router");

const AGENT_DIR = await import("../lib/session-reader").then((m) => m.getAgentDir());

type PendingRequest = {
  controller: AbortController;
  mutating: boolean;
  eventStream?: boolean;
  url: string;
  reader?: ReadableStreamDefaultReader<Uint8Array>;
  pendingRead?: Promise<ReadableStreamReadResult<Uint8Array>>;
  timer?: NodeJS.Timeout;
};

// Register before entering the route, so cancellation also covers a handler
// that has not returned response headers yet.
const requests = new Map<string, PendingRequest>();
const maintenance = new BackendTaskBarrier();
let localCleanupActive = false;
const STREAM_IDLE_MS = 5 * 60 * 1000;
let shutdownPromise: Promise<{ closed: boolean }> | undefined;
const runtimeBusy = () => maintenance.busy || [...requests.values()].some(entry => entry.mutating || !entry.reader) || runtimeResourcesBusy(
  globalThis.__piSessions?.values() ?? [], globalThis.__piDesktopTerminals?.size ?? 0,
  globalThis.__piStartLocks?.size ?? 0,
);

function disposeRequest(id: string): Promise<void> {
  return maintenance.track(() => disposeRequestTransport(id));
}

async function disposeRequestTransport(id: string): Promise<void> {
  const entry = requests.get(id);
  if (!entry) return;
  requests.delete(id);
  clearTimeout(entry.timer);
  // Some upstream routes watch the signal; file watches clean up in cancel().
  // Both paths must run, including when a reader.read() is still pending.
  entry.controller.abort();
  try {
    await entry.reader?.cancel();
  } catch {
    // An errored stream is already closed, but still holds its reader lock.
  } finally {
    entry.reader?.releaseLock();
  }
}

function renewLease(id: string, entry: PendingRequest, ms = STREAM_IDLE_MS): void {
  clearTimeout(entry.timer);
  entry.timer = setTimeout(() => { void disposeRequest(id); }, ms);
  entry.timer.unref?.();
}

export type BackendRequest = {
  url: string;
  method: string;
  headers?: Record<string, string>;
  bodyBase64?: string;
  bodyBytes?: Uint8Array;
  bodyStream?: ReadableStream<Uint8Array>;
  streamResponse?: boolean;
  streamId?: string;
};

function request(input: BackendRequest) {
  maintenance.assertOpen();
  if (localCleanupActive) throw new Error("Local cleanup in progress");
  // Keep the full request alive independently of the cancellable transport map.
  return maintenance.track(() => runRequest(input));
}

async function runRequest(input: BackendRequest) {
  if (shutdownPromise) throw new Error("backend is shutting down");
  const id = input.streamId ?? randomUUID();
  if (requests.has(id)) throw new Error(`Request ${id} is already open`);
  const entry: PendingRequest = { url: input.url, controller: new AbortController(), mutating: !["GET", "HEAD", "OPTIONS"].includes(input.method.toUpperCase()) };
  requests.set(id, entry);
  renewLease(id, entry, 120_000);
  let streamed = false;
  try {
    const params: RouterRequest = { ...input, streamResponse: process.env.PI_NATIVE_TRANSPORT === "stdio" && input.streamResponse === true, signal: entry.controller.signal };
    // A route may ignore abort while awaiting a body, SDK startup or disk work.
    const result = await maintenance.track(() => handleRequest(params));
    const native = process.env.PI_NATIVE_TRANSPORT === "stdio";
    const largeBuffered = native && input.streamId && result.kind === "buffered" && result.bodyBase64.length > 4 * 1024 * 1024;
    if (result.kind === "stream" || largeBuffered) {
      const body = result.kind === "stream" ? result.body : nativeBufferedStream(result.bodyBase64);
      entry.eventStream = result.headers.some(([key,value]) => key.toLowerCase() === "content-type" && value.toLowerCase().includes("text/event-stream"));
      entry.reader = (native ? limitNativeStream(body) : body).getReader();
      if (entry.controller.signal.aborted || !input.streamId) {
        try {
          await entry.reader.cancel();
        } finally {
          entry.reader.releaseLock();
          entry.reader = undefined;
        }
        throw new Error(entry.controller.signal.aborted ? "Request cancelled" : "Streaming responses require a streamId");
      }
      renewLease(id, entry);
      streamed = true;
    }
    if (entry.controller.signal.aborted) throw new Error("Request cancelled");
    return {
      status: result.status,
      statusText: result.statusText,
      headers: result.headers,
      bodyBase64: result.kind === "buffered" && !streamed ? result.bodyBase64 : "",
      streamed,
    };
  } finally {
    if (!streamed) await disposeRequest(id);
  }
}

function pullStream(id: string): Promise<{ done: boolean; chunkBase64?: string }> {
  maintenance.assertOpen();
  return maintenance.track(() => readStream(id), isPassiveEventRead(requests.get(id)) ? "passive" : "blocking");
}

async function readStream(id: string): Promise<{ done: boolean; chunkBase64?: string }> {
  const entry = requests.get(id);
  if (!entry?.reader) return { done: true };
  // Keep a lease even while read() is pending. A window that disappears must
  // not leave an unbounded read in the backend.
  renewLease(id, entry);
  let heartbeat: NodeJS.Timeout | undefined;
  try {
    // OAuth can wait silently while the user finishes browser authorization.
    // A comment keeps the IPC pull alive without adding application events.
    entry.pendingRead ??= entry.reader.read();
    const result = await Promise.race([
      entry.pendingRead,
      new Promise<null>((resolve) => { heartbeat = setTimeout(() => resolve(null), 25_000); }),
    ]);
    if (result === null) return { done: false, chunkBase64: entry.eventStream ? Buffer.from(": keepalive\n\n").toString("base64") : "" };
    entry.pendingRead = undefined;
    const { value, done } = result;
    if (done) {
      await disposeRequest(id);
      return { done: true };
    }
    return { done: false, chunkBase64: Buffer.from(value).toString("base64") };
  } catch (error) {
    await disposeRequest(id);
    throw error;
  } finally {
    clearTimeout(heartbeat);
  }
}

function shutdown(): Promise<{ closed: boolean }> {
  if (shutdownPromise) return shutdownPromise;
  maintenance.seal();
  // Both admission gates close synchronously, before cleanup or drain awaits.
  const closing = Promise.allSettled([
    stopNpxProcesses(), ...[...requests.keys()].map((id) => disposeRequest(id)),
  ]);
  shutdownPromise = (async () => {
    const results: PromiseSettledResult<unknown>[] = await closing;
    const cleanedSessions = new Set<unknown>(), cleanedTerminals = new Set<string>();
    for (;;) {
      // Abort does not prove a route ended. A cancelled route can still finish
      // starting a session; enumerate only after that work has actually settled.
      await maintenance.waitUntilSettled();
      const starting = [...(globalThis.__piStartLocks?.values() ?? [])];
      if (starting.length) { await Promise.allSettled(starting); continue; }
      const terminals = [...(globalThis.__piDesktopTerminals?.keys() ?? [])].filter(id => !cleanedTerminals.has(id));
      const sessions = [...(globalThis.__piSessions?.values() ?? [])].filter(session => !cleanedSessions.has(session));
      if (!terminals.length && !sessions.length) break;
      terminals.forEach(id => cleanedTerminals.add(id));
      sessions.forEach(session => cleanedSessions.add(session));
      results.push(...await Promise.allSettled([
        ...terminals.map((id) => Promise.resolve().then(() => killTerminal(id, true))),
        ...sessions.map((session) => Promise.resolve().then(() => session.shutdown())),
      ]));
    }
    const { getCacheDiagnostics } = await import("../lib/cache-diagnostics");
    await getCacheDiagnostics(AGENT_DIR).flush();
    const failures = results.filter((result) => result.status === "rejected");
    for (const failure of failures) console.error("[backend] shutdown cleanup failed:", failure.reason);
    return { closed: failures.length === 0 };
  })();
  return shutdownPromise;
}

type Handler = (params: never) => Promise<unknown> | unknown;

const handlers: Record<string, Handler> = {
  "cleanup.run": async (params: ParamsOf<"cleanup.run">) => {
    maintenance.assertOpen();
    if (runtimeBusy() || localCleanupActive) throw new Error("Project is busy; retry cleanup when tasks and terminals are idle");
    localCleanupActive = true;
    try {
      return await maintenance.track(async () => {
        const { getAllowedFileRoots } = await import("../lib/file-access");
        const { resolve } = await import("node:path");
        const { realpath } = await import("node:fs/promises");
        const target = resolve(await realpath(params.cwd));
        const roots = await getAllowedFileRoots();
        let authorized = false;
        for (const root of roots) {
          try { if (resolve(await realpath(root)).toLowerCase() === target.toLowerCase()) authorized = true; } catch { /* stale workspace */ }
        }
        if (!authorized) throw new Error("Cleanup requires an open project directory");
        const { cleanLocalArtifacts } = await import("../lib/local-maintenance");
        return cleanLocalArtifacts(target, Date.now(), { protectedPaths: [...params.protectedPaths, AGENT_DIR] });
      });
    } finally { localCleanupActive = false; }
  },
  "app.info": () => ({
    pid: process.pid,
    nodeVersion: process.versions.node,
    electron: process.versions.electron ?? null,
    agentDir: AGENT_DIR,
    cwd: process.cwd(),
  }),

  "npx.probe": () => {
    maintenance.assertOpen();
    return maintenance.track(async () => {
      const { runNpx } = await import("../lib/npx");
      try {
        const { stdout, stderr } = await runNpx(["--version"], { timeout: 30_000 });
        const version = `${stdout}${stderr}`.trim().split("\n").pop() ?? "";
        return version ? { ok: true, version } : { ok: false, error: "npx produced no output" };
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : String(error) };
      }
    });
  },

  "http.request": request,

  "native.model-catalog-ui":async(params:unknown)=>{const{nativeModelCatalogSummary}=await import("./native-user-message");return nativeModelCatalogSummary(params);},
  "native.model-test-ui":async(params:unknown)=>{const{nativeModelTestSummary}=await import("./native-user-message");return nativeModelTestSummary(params);},
  "native.user-message":async(params:unknown)=>{const{nativeUserMessage}=await import("./native-user-message");return nativeUserMessage(params);},
  "native.markdown-ui":async(params:unknown)=>{const{nativeMarkdownUi}=await import("./native-markdown-ui");return nativeMarkdownUi(params);},
  "native.markdown-image":async(params:unknown)=>{const{nativeMarkdownImage}=await import("./native-markdown-image");return maintenance.track(()=>nativeMarkdownImage(params,async(url,signal)=>{const result=await handleRequest({url,method:"GET",streamResponse:true,signal});return new Response(result.kind==="stream"?result.body:new Uint8Array(Buffer.from(result.bodyBase64,"base64")),{status:result.status,headers:result.headers});}));},
  "native.chat-link-ui":async(params:unknown)=>{const{nativeChatLinkUi}=await import("./native-chat-links-ui");return nativeChatLinkUi(params);},
  "native.linked-ui":async(params:unknown)=>{const{nativeLinkedUi}=await import("./native-linked-ui");return nativeLinkedUi(params);},
  "native.authorize-local-file":async(params:unknown)=>{
    maintenance.assertOpen();return maintenance.track(async()=>{
      const{authorizeNativeLocalFile}=await import("./native-linked-ui");
      return authorizeNativeLocalFile(params,async(_method,input,timeout)=>{
        const id=randomUUID();let timer:ReturnType<typeof setTimeout>|undefined;
        try{return await Promise.race([request({...input,streamId:id}),new Promise<never>((_resolve,reject)=>{timer=setTimeout(()=>{void disposeRequest(id);reject(new Error("Local file authorization timed out"));},timeout);})]);}
        finally{if(timer)clearTimeout(timer);await disposeRequest(id);}
      });
    });
  },
  "native.composer-ui": async (params: unknown) => {
    const {nativeComposerUi}=await import("./native-composer-ui");
    return nativeComposerUi(params);
  },
  "native.automode-ui": async (params: unknown) => {
    const {nativeAutomodeUi}=await import("./native-automode-ui");
    return nativeAutomodeUi(params);
  },
  "native.provider-usage-format": async (params: unknown) => {
    const { formatNativeProviderUsage } = await import("./native-provider-usage");
    return formatNativeProviderUsage(params);
  },
  "native.message-times": async (params: unknown) => {
    const { formatNativeMessageTimes } = await import("./native-transport");
    return formatNativeMessageTimes(params);
  },

  "native.prompt": async (params: import("./native-agent-input").NativeAgentInput) => {
    maintenance.assertOpen();
    return maintenance.track(async () => {
      const { sendNativeAgentInput } = await import("./native-agent-input");
      return sendNativeAgentInput(params, request);
    });
  },

  "native.upload": async (params: import("./native-upload").NativeUploadInput) => {
    maintenance.assertOpen();
    return maintenance.track(async () => {
      const { uploadNativeFiles } = await import("./native-upload");
      return uploadNativeFiles(params, request);
    });
  },

  "cache.export": async (params: ParamsOf<"cache.export">) => {
    maintenance.assertOpen();
    return maintenance.track(async () => {
      const { getCacheDiagnostics } = await import("../lib/cache-diagnostics");
      return getCacheDiagnostics(AGENT_DIR).exportTo(params.filePath);
    });
  },

  "runtime.status": () => ({ busy: runtimeBusy() }),

  "http.pull": (params: { streamId: string }) => pullStream(params.streamId),

  "http.cancel": async (params: { streamId: string }) => {
    const open = requests.has(params.streamId);
    await disposeRequest(params.streamId);
    return { cancelled: open };
  },

  "backend.shutdown": shutdown,
};

const send = (message: unknown): void => {
  process.send?.(message);
};

process.on("message", (raw: unknown) => {
  // Proxy answers share this channel; they are not backend methods.
  if (handleProxyMessage(raw)) return;

  const message = raw as { kind?: string; envelope?: { id: string; method: string; params: unknown } };
  if (message?.kind !== "request" || !message.envelope) return;
  const { id, method, params } = message.envelope;

  const handler = handlers[method];
  if (!handler) {
    send({ kind: "response", envelope: { id, ok: false, error: `Unknown backend method: ${method}` } });
    return;
  }

  Promise.resolve()
    .then(() => {
      if (shutdownPromise && method !== "backend.shutdown" && method !== "http.cancel") throw new Error("backend is shutting down");
      return handler(params as never);
    })
    .then((result) => {
      send({ kind: "response", envelope: { id, ok: true, result } });
      if (method === "backend.shutdown" && (params as { holdForExit?: boolean } | undefined)?.holdForExit !== true) {
        // Legacy callers expect self-exit; the supervisor can instead keep the
        // root alive until it has captured and terminated the backend tree.
        setTimeout(() => process.exit(0), 50);
      }
    })
    .catch((error: unknown) => {
      const text = error instanceof Error ? `${error.message}` : String(error);
      send({ kind: "response", envelope: { id, ok: false, error: text } });
    });
});

process.on("disconnect", () => {
  // No supervisor remains to enforce the deadline after an unexpected exit.
  const deadline = setTimeout(() => process.exit(1), 5_000);
  void shutdown().finally(() => {
    clearTimeout(deadline);
    process.exit(0);
  });
});

send({ kind: "push", push: { type: "backend.log", level: "info", message: `backend ready (pid ${process.pid})` } });
