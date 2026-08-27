"use client";

import { useState, useTransition } from "react";
import { syncGoogleCalendar } from "@/app/actions";

export default function GoogleSyncControl() {
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const [pending, startTransition] = useTransition();

  function run() {
    startTransition(async () => {
      try {
        const r = await syncGoogleCalendar();
        const parts: string[] = [];
        if (r.imported) parts.push(`${r.imported} new`);
        if (r.updated) parts.push(`${r.updated} updated`);
        if (r.removed) parts.push(`${r.removed} removed`);
        setError(false);
        setStatus(parts.length > 0 ? parts.join(", ") : "already up to date");
      } catch (e) {
        setError(true);
        setStatus(e instanceof Error ? e.message.slice(0, 120) : "sync failed");
      }
    });
  }

  return (
    <button
      type="button"
      className="syncChip"
      style={{ cursor: pending ? "default" : "pointer" }}
      onClick={run}
      disabled={pending}
    >
      <span className="syncDot" style={error ? { background: "var(--st-rejected)", boxShadow: "none" } : undefined} />
      {pending
        ? "Syncing with Google Calendar…"
        : status
          ? `Google Calendar: ${status}`
          : "Sync with Google Calendar now"}
    </button>
  );
}
