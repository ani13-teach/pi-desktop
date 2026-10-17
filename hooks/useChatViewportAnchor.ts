import { useCallback, useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import { captureChatViewport, getChatViewportTarget, type ViewportSnapshot } from "@/lib/chat-viewport";
import { isScrollAtTail } from "@/lib/chat-lazy-load";

interface Options {
  containerRef: RefObject<HTMLDivElement | null>;
  contentRef: RefObject<HTMLDivElement | null>;
  scope: string;
  enabled: boolean;
  navigationRevisionRef: RefObject<number>;
  isFollowingTail: () => boolean;
  applyScrollCompensation: (top: number) => void;
}

export function useChatViewportAnchor(options: Options) {
  const latest = useRef(options);
  latest.current = options;
  const snapshot = useRef<ViewportSnapshot | null>(null);
  const historyPending = useRef(false);
  const historyAtTail = useRef(false);

  const capture = useCallback(() => {
    const o = latest.current;
    const container = o.containerRef.current;
    const content = o.contentRef.current;
    if (!o.enabled || !container || !content) {
      snapshot.current = null;
      return;
    }
    snapshot.current = captureChatViewport(container, content, o.scope, o.navigationRevisionRef.current, o.isFollowingTail());
  }, []);

  const beforeHistoryPrepend = useCallback(() => {
    capture();
    const container = latest.current.containerRef.current;
    historyPending.current = true;
    historyAtTail.current = Boolean(container && isScrollAtTail(container.scrollTop, container.clientHeight, container.scrollHeight));
  }, [capture]);

  const reconcile = useCallback(() => {
    const o = latest.current;
    const container = o.containerRef.current;
    const content = o.contentRef.current;
    const previous = snapshot.current;
    if (o.enabled && container && content && previous
      && previous.scope === o.scope && previous.navigation === o.navigationRevisionRef.current) {
      if (!previous.following || !o.isFollowingTail()) {
        const target = getChatViewportTarget(previous, container, content);
        if (Math.abs(target - container.scrollTop) > 0.5) o.applyScrollCompensation(target);
      } else if (historyPending.current && historyAtTail.current) {
        o.applyScrollCompensation(container.scrollHeight - container.clientHeight);
      }
    }
    historyPending.current = false;
    capture();
  }, [capture]);

  // This runs after the actual message DOM commit, even when the render limit did not change.
  useLayoutEffect(reconcile);

  useEffect(() => {
    const container = options.containerRef.current;
    if (!container || !options.enabled) return;
    let active = true;
    const onScroll = () => {
      // Let the session's follow handler process the same scroll first.
      queueMicrotask(() => { if (active) capture(); });
    };
    container.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      active = false;
      container.removeEventListener("scroll", onScroll);
    };
  }, [capture, options.containerRef, options.enabled]);

  return { capture, beforeHistoryPrepend, reconcile };
}
