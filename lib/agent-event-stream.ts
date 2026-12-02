import {
  isEventIncludedInSnapshot,
  toClientAgentEvent,
  type AgentEventLike,
} from "./agent-event-wire";

export interface AgentEventStreamSession {
  readonly isStreaming: boolean;
  readonly streamingMessage: unknown;
  readonly eventContext?: { messages: readonly unknown[]; entryIds?: readonly string[]; extensionStatuses?: readonly {key:string;text:string}[]; extensionWidgets?: readonly {key:string;lines:readonly string[];placement:"aboveEditor"|"belowEditor"}[] };
  readonly generationMetrics?: unknown;
  readonly nativeSubagentToolNames?: readonly string[];
  onEvent(listener: (event: AgentEventLike) => void): () => void;
}

const HEARTBEAT_INTERVAL_MS = 30_000;

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Open the SSE transport immediately, then publish the session snapshot only
 * after the agent is ready and its event listener has been installed.
 */
export function createAgentEventStream(
  req: Request,
  sessionId: string,
  sessionPromise: Promise<AgentEventStreamSession>,
): ReadableStream<Uint8Array> {
  const query = new URL(req.url).searchParams;
  const includeNativeContext = query.get("nativeContext") === "1";
  const requestedTail = Number(query.get("nativeTail") ?? 50);
  const nativeTail = Number.isInteger(requestedTail) && requestedTail >= 1 && requestedTail <= 1000 ? requestedTail : 50;
  let cancelStream: (closeController: boolean) => void = () => {};

  return new ReadableStream<Uint8Array>({
    start(controller) {
      const encoder = new TextEncoder();
      let closed = false;
      let heartbeat: ReturnType<typeof setInterval> | null = null;
      let unsubscribe: (() => void) | null = null;
      let abortHandler: (() => void) | null = null;

      const cleanup = (closeController: boolean) => {
        if (closed) return;
        closed = true;
        if (heartbeat !== null) clearInterval(heartbeat);
        unsubscribe?.();
        unsubscribe = null;
        if (abortHandler) req.signal.removeEventListener("abort", abortHandler);
        if (closeController) {
          try { controller.close(); } catch { /* stream already closed */ }
        }
      };
      cancelStream = cleanup;

      const enqueueText = (text: string) => {
        if (closed) return;
        try {
          controller.enqueue(encoder.encode(text));
        } catch {
          cleanup(false);
        }
      };
      const encode = (data: unknown) => {
        enqueueText(`data: ${JSON.stringify(data)}\n\n`);
      };
      const forwardEvent = (event: AgentEventLike, snapshot: unknown) => {
        if (event.type === "dormant") {
          encode(event);
          cleanup(true);
          return;
        }
        if (isEventIncludedInSnapshot(event, snapshot)) return;
        const clientEvent = toClientAgentEvent(event);
        if (clientEvent) encode(clientEvent);
      };

      const publishSession = async () => {
        try {
          const session = await sessionPromise;
          if (closed) return;

          const bufferedEvents: AgentEventLike[] = [];
          let snapshotPublished = false;
          const handleEvent = (event: AgentEventLike) => {
            if (!snapshotPublished) {
              bufferedEvents.push(event);
              return;
            }
            forwardEvent(event, snapshot);
          };

          const stopListening = session.onEvent(handleEvent);
          if (closed) {
            stopListening();
            return;
          }
          unsubscribe = stopListening;

          const snapshot = session.streamingMessage;
          const generationMetrics = session.generationMetrics;
          encode({
            type: "connected",
            sessionId,
            isStreaming: session.isStreaming,
          });
          if (includeNativeContext) {
            // Capture the SDK timeline and partial reply in the same turn as listener registration.
            const context = session.eventContext;
            const messages = [...(context?.messages ?? [])];
            const entryIds = [...(context?.entryIds ?? [])];
            if (snapshot !== undefined && snapshot !== null && (snapshot as { role?: unknown }).role === "assistant" && !messages.includes(snapshot)) {
              messages.push(snapshot);
              entryIds.push("");
            }
            const projected = messages.slice(-nativeTail).map(message => {
              const event = toClientAgentEvent({
                type: "message_end", message,
                ...(session.nativeSubagentToolNames?.length ? { nativeSubagentToolNames: session.nativeSubagentToolNames } : {}),
                ...(message === snapshot && generationMetrics ? { generationMetrics } : {}),
              });
              return event && "message" in event ? event.message : message;
            });
            encode({ type: "native_context", messages: projected, ...(context?.entryIds ? { entryIds: entryIds.slice(-nativeTail) } : {}), ...(context?.extensionStatuses ? { extensionStatuses: context.extensionStatuses } : {}), ...(context?.extensionWidgets ? { extensionWidgets: context.extensionWidgets } : {}), hasMore: messages.length > nativeTail, isStreaming: session.isStreaming });
          }
          for (const event of bufferedEvents) forwardEvent(event, snapshot);
          if (!includeNativeContext && snapshot !== undefined && snapshot !== null) {
            encode(toClientAgentEvent({
              type: "message_start", message: snapshot,
              ...(generationMetrics ? { generationMetrics } : {}),
              ...(session.nativeSubagentToolNames?.length ? { nativeSubagentToolNames: session.nativeSubagentToolNames } : {}),
            }));
          }
          snapshotPublished = true;
        } catch (error) {
          if (closed) return;
          encode({
            type: "startup_error",
            errorMessage: `Failed to start agent: ${errorMessage(error)}`,
          });
          cleanup(true);
        }
      };

      // Attach the rejection handler before checking the request signal. The
      // route may already have started a shared cold-start promise.
      void publishSession();

      abortHandler = () => cleanup(true);
      if (req.signal.aborted) {
        cleanup(true);
        return;
      }
      req.signal.addEventListener("abort", abortHandler, { once: true });

      heartbeat = setInterval(() => enqueueText(":\n\n"), HEARTBEAT_INTERVAL_MS);

      // Force the response headers through without claiming that the agent is
      // ready. The client waits for the later `connected` data event.
      enqueueText(":\n\n");
    },
    cancel() {
      cancelStream(false);
    },
  });
}
