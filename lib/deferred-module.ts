import { useEffect, useState } from "react";

/** Share one in-flight import; a failed attempt can be retried on the next mount. */
export function createDeferredModule<T>(load: () => Promise<T>) {
  let value: T | undefined;
  let pending: Promise<T> | undefined;
  return {
    peek: () => value,
    load: () => pending ??= load().then(
      result => { value = result; return result; },
      error => { pending = undefined; throw error; },
    ),
  };
}

export function useDeferredModule<T>(module: ReturnType<typeof createDeferredModule<T>>, enabled = true) {
  const [value, setValue] = useState(() => module.peek());
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    setFailed(false);
    module.load().then(
      result => { if (!cancelled) setValue(() => result); },
      () => { if (!cancelled) setFailed(true); },
    );
    return () => { cancelled = true; };
  }, [module, enabled, attempt]);
  return { value, failed, retry: () => setAttempt(current => current + 1) };
}
