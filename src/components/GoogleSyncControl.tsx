"use client";

import { useState, useTransition } from "react";
import { syncGoogleCalendar } from "@/app/actions";
import SyncBar from "@/components/ui/SyncBar";

export default function GoogleSyncControl() {
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const [pending, startTransition] = useTransition();

  function run() {
    startTransition(async () => {
      // The action returns failures instead of throwing: a thrown Server
      // Action error is masked in production, which previously surfaced here
      // as an unreadable minified React error rather than the real cause.
      const r = await syncGoogleCalendar();
      if (!r.ok) {
        setError(true);
        setStatus(r.error);
        return;
      }
      const parts: string[] = [];
      if (r.imported) parts.push(`${r.imported} new`);
      if (r.updated) parts.push(`${r.updated} updated`);
      if (r.removed) parts.push(`${r.removed} removed`);
      setError(false);
      setStatus(parts.length > 0 ? parts.join(", ") : "already up to date");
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
      <SyncBar pending={pending} />
      <span className="syncDot" style={error ? { background: "var(--st-rejected)", boxShadow: "none" } : undefined} />
      {pending
        ? "Syncing with Google Calendar…"
        : status
          ? `Google Calendar: ${status}`
          : "Sync with Google Calendar now"}
    </button>
  );
}
