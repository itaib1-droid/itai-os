"use client";

import { useState, useTransition } from "react";
import { syncJobTracker } from "@/app/actions";
import SyncBar from "@/components/ui/SyncBar";

// Same pattern as GoogleSyncControl: the page also syncs the tracker in the
// background, but that path stays silent on failure, so this chip is where a
// missing setting or an expired Google grant becomes visible.
export default function JobTrackerSyncControl() {
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const [pending, startTransition] = useTransition();

  function run() {
    startTransition(async () => {
      const r = await syncJobTracker();
      if (!r.ok) {
        setError(true);
        setStatus(r.error);
        return;
      }
      const parts: string[] = [];
      if (r.imported) parts.push(`${r.imported} new`);
      if (r.updated) parts.push(`${r.updated} updated`);
      if (r.written) parts.push(`${r.written} written to the sheet`);
      if (r.writeError) {
        // Reading worked but writing back didn't; say why.
        setError(true);
        setStatus([...parts, `couldn't update the sheet: ${r.writeError}`].join(", "));
        return;
      }
      setError(false);
      setStatus(parts.length > 0 ? parts.join(", ") : "already up to date");
    });
  }

  return (
    <button
      type="button"
      className="syncChip"
      style={{ cursor: pending ? "default" : "pointer", marginBottom: 16 }}
      onClick={run}
      disabled={pending}
    >
      <SyncBar pending={pending} />
      <span className="syncDot" style={error ? { background: "var(--st-rejected)", boxShadow: "none" } : undefined} />
      {pending
        ? "Syncing with the job tracker…"
        : status
          ? `Job tracker: ${status}`
          : "Sync with the job tracker"}
    </button>
  );
}
