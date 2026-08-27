"use client";

import { useEffect, useRef } from "react";
import { autoSyncIfStale } from "@/app/actions";

/**
 * Kicks off a throttled sync shortly after the page settles, and again on a
 * timer while the tab stays open. Renders nothing: this is a background
 * refresh, and the server action throttles itself, so there's no spinner to
 * show and a failure should stay silent rather than interrupt the page.
 */
export default function AutoSync() {
  const started = useRef(false);

  useEffect(() => {
    // React 18 StrictMode mounts effects twice in dev; without this guard that
    // fires two syncs on every load.
    if (started.current) return;
    started.current = true;

    const run = () => {
      autoSyncIfStale().catch((err) => console.error("Background sync failed:", err));
    };

    // Let the first paint finish before doing network work.
    const initial = setTimeout(run, 1500);
    const interval = setInterval(run, 15 * 60 * 1000);

    // Coming back to a tab left open overnight should refresh promptly.
    const onVisible = () => {
      if (document.visibilityState === "visible") run();
    };
    document.addEventListener("visibilitychange", onVisible);

    return () => {
      clearTimeout(initial);
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  return null;
}
