import { useCallback, useEffect, useLayoutEffect, useRef, type RefObject } from "react";
import { captureChatViewport, getChatViewportTarget, type ViewportSnapshot } from "@/lib/chat-viewport";
import { isScrollAtTail } from "@/lib/chat-lazy-load";

interface Options {
  containerRef: RefObject<HTMLDivElement | null>;
  contentRef: RefObject<HTMLDivElement | null>;
  scope: string;
  enabled: boolean;
  navigationRevisionRef: RefObject<number>;
  suspendedRef: RefObject<boolean>;
  restoreViewport: (top: number, following: boolean) => void;
  isFollowingTail: () => boolean;
  applyScrollCompensation: (top: number) => void;
}

export function useChatViewportAnchor(options: Options) {
  const latest = useRef(options);
  latest.current = options;
  const snapshot = useRef<ViewportSnapshot | null>(null);
  const inactiveSnapshot = useRef<ViewportSnapshot | null>(null);
  const historyPending = useRef(false);
  const historyAtTail = useRef(false);

  const capture = useCallback(() => {
    const o = latest.current;
    if (o.suspendedRef.current) return;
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
    if (o.suspendedRef.current) return;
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

  useEffect(() => {
    let frame: number | null = null;
    const cancelFrame = () => {
      if (frame !== null) cancelAnimationFrame(frame);
      frame = null;
    };
    const suspend = () => {
      cancelFrame();
      const o = latest.current;
      if (o.suspendedRef.current) return;
      capture();
      inactiveSnapshot.current = snapshot.current;
      o.suspendedRef.current = true;
    };
    const restore = () => {
      const o = latest.current;
      const saved = inactiveSnapshot.current;
      const container = o.containerRef.current;
      const content = o.contentRef.current;
      if (saved && o.enabled && container && content
        && saved.scope === o.scope && saved.navigation === o.navigationRevisionRef.current) {
        o.restoreViewport(saved.following
          ? container.scrollHeight - container.clientHeight
          : getChatViewportTarget(saved, container, content), saved.following);
      }
    };
    const release = () => {
      cancelFrame();
      inactiveSnapshot.current = null;
      latest.current.suspendedRef.current = false;
      historyPending.current = false;
      capture();
    };
    const resume = () => {
      if (document.visibilityState === "hidden" || !latest.current.suspendedRef.current) return;
      cancelFrame();
      restore();
      // Chromium can restore the focused element's scroll position after focus.
      // Reconcile once more after layout, unless the user starts navigating.
      frame = requestAnimationFrame(() => {
        restore();
        release();
      });
    };
    const visibilityChanged = () => {
      if (document.visibilityState === "hidden") suspend();
      else resume();
    };
    const userNavigation = (event: Event) => {
      if (!document.hasFocus() || document.visibilityState === "hidden") return;
      if (event instanceof KeyboardEvent
        && !["ArrowUp", "ArrowDown", "PageUp", "PageDown", "Home", "End", " "].includes(event.key)) return;
      if (latest.current.suspendedRef.current) release();
    };
    window.addEventListener("blur", suspend);
    window.addEventListener("focus", resume);
    document.addEventListener("visibilitychange", visibilityChanged);
    window.addEventListener("wheel", userNavigation, { capture: true, passive: true });
    window.addEventListener("pointerdown", userNavigation, true);
    window.addEventListener("keydown", userNavigation, true);
    return () => {
      cancelFrame();
      latest.current.suspendedRef.current = false;
      inactiveSnapshot.current = null;
      window.removeEventListener("blur", suspend);
      window.removeEventListener("focus", resume);
      document.removeEventListener("visibilitychange", visibilityChanged);
      window.removeEventListener("wheel", userNavigation, true);
      window.removeEventListener("pointerdown", userNavigation, true);
      window.removeEventListener("keydown", userNavigation, true);
    };
  }, [capture]);

  return { capture, beforeHistoryPrepend, reconcile };
}
