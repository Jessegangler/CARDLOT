import { useCallback, useEffect, useState } from "react";

export interface Loaded<T> {
  data: T | null;
  error: string;
  loading: boolean;
  reload: () => void;
}

/** Runs `load` when the screen opens and whenever `key` changes; `reload` runs it again after a change. */
export function useLoad<T>(load: () => Promise<T>, key: string = ""): Loaded<T> {
  const [tick, setTick] = useState(0);
  const request = `${key}#${tick}`;
  const [result, setResult] = useState<{ request: string; data: T | null; error: string }>({
    request: "",
    data: null,
    error: "",
  });

  useEffect(() => {
    let current = true;
    load().then(
      (data) => current && setResult({ request, data, error: "" }),
      (reason: unknown) =>
        current &&
        setResult((previous) => ({
          request,
          data: previous.data,
          error: reason instanceof Error ? reason.message : "Could not load.",
        })),
    );
    return () => {
      current = false;
    };
    // `load` is rebuilt every render; `request` (key + reload count) says when to load again.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request]);

  const reload = useCallback(() => setTick((n) => n + 1), []);
  return { data: result.data, error: result.error, loading: result.request !== request, reload };
}

/** Wraps an action: shows its error, and runs `after` (usually a reload) when it succeeds. */
export function useAction(): {
  busy: boolean;
  error: string;
  run: (action: () => Promise<unknown>, after?: () => void) => Promise<void>;
  /** For an error that no longer holds. */
  clearError: () => void;
} {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const run = useCallback(async (action: () => Promise<unknown>, after?: () => void) => {
    setBusy(true);
    setError("");
    try {
      await action();
      after?.();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "That did not work.");
    } finally {
      setBusy(false);
    }
  }, []);
  const clearError = useCallback(() => setError(""), []);
  return { busy, error, run, clearError };
}
