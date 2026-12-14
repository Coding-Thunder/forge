"use client";

import { useEffect, useEffectEvent, useSyncExternalStore } from "react";

function subscribeToVisibility(onChange: () => void): () => void {
  document.addEventListener("visibilitychange", onChange);
  return () => document.removeEventListener("visibilitychange", onChange);
}

/** Whether this tab is in front (false while rendering on the server). */
export function useDocumentVisible(): boolean {
  return useSyncExternalStore(
    subscribeToVisibility,
    () => document.visibilityState === "visible",
    () => false,
  );
}

/**
 * Runs `task` every `intervalMs` while `enabled` and the tab is visible, and
 * once right away whenever the tab comes back to the front. Runs never
 * overlap; unmounting aborts the one in flight.
 */
export function usePolling(task: (signal: AbortSignal) => Promise<void>, intervalMs: number, enabled: boolean): void {
  const runTask = useEffectEvent((signal: AbortSignal) => task(signal));

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    let timer: number | null = null;
    let running = false;

    const run = () => {
      if (running || document.visibilityState !== "visible") return;
      running = true;
      runTask(controller.signal)
        .catch(() => undefined)
        .finally(() => {
          running = false;
        });
    };
    const stop = () => {
      if (timer !== null) window.clearInterval(timer);
      timer = null;
    };
    const start = () => {
      stop();
      timer = window.setInterval(run, intervalMs);
    };
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        run();
        start();
      } else {
        stop();
      }
    };

    if (document.visibilityState === "visible") start();
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      stop();
      controller.abort();
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [enabled, intervalMs]);
}
