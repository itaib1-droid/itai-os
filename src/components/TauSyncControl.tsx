"use client";

import { useRef, useState, useTransition } from "react";
import { importTauTasks } from "@/app/actions";
import SyncBar from "@/components/ui/SyncBar";

export default function TauSyncControl() {
  const inputRef = useRef<HTMLInputElement>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function handleFile(file: File) {
    const reader = new FileReader();
    reader.onload = () => {
      const text = String(reader.result ?? "");
      startTransition(async () => {
        const result = await importTauTasks(text);
        if (!result.ok) {
          setStatus(result.error);
          return;
        }
        const parts: string[] = [];
        if (result.imported) parts.push(`${result.imported} new`);
        if (result.updated) parts.push(`${result.updated} updated`);
        if (result.skipped) parts.push(`${result.skipped} skipped`);
        setStatus(parts.length > 0 ? parts.join(", ") : "No tasks found in that file");
      });
    };
    reader.readAsText(file);
  }

  return (
    <button
      type="button"
      className="syncChip"
      style={{ border: "1px solid var(--border-soft)", cursor: "pointer" }}
      onClick={() => inputRef.current?.click()}
      disabled={pending}
    >
      <SyncBar pending={pending} />
      <span className="syncDot" />
      <input
        ref={inputRef}
        type="file"
        accept=".ics"
        style={{ display: "none" }}
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) handleFile(file);
          e.target.value = "";
        }}
      />
      {pending
        ? "Importing…"
        : status
          ? `Moodle import: ${status}`
          : "Import deadlines from Moodle — upload .ics export"}
    </button>
  );
}
