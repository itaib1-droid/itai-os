"use client";

import { useRef, useState, useTransition } from "react";
import { deleteDocument, getDocumentUrl, setDocumentUrl, uploadDocument } from "@/app/actions";
import type { Document as Doc } from "@/generated/prisma/client";
import HoldButton from "@/components/ui/HoldButton";
import SyncBar from "@/components/ui/SyncBar";

const FILE_ICON = (
  <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7">
    <path d="M7 3h7l5 5v13H7z" />
    <path d="M14 3v5h5M9 13h6M9 17h6" />
  </svg>
);

export default function DocumentSlot({
  kind,
  label,
  doc,
  applicationId,
  compact = false,
}: {
  kind: "resume" | "transcript" | "job_description";
  label: string;
  doc: Doc | undefined;
  applicationId?: string;
  compact?: boolean;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [showLink, setShowLink] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function upload(file: File) {
    const fd = new FormData();
    fd.set("kind", kind);
    fd.set("file", file);
    if (applicationId) fd.set("applicationId", applicationId);
    startTransition(async () => {
      try {
        setError(null);
        await uploadDocument(fd);
      } catch (e) {
        setError(e instanceof Error ? e.message : "Upload failed");
      }
    });
  }

  // Signed URLs are short-lived, so mint one at click time rather than
  // embedding it in the page.
  function open() {
    if (!doc) return;
    startTransition(async () => {
      const url = await getDocumentUrl(doc.id);
      if (url) window.open(url, "_blank", "noopener");
      else setError("Could not open the file");
    });
  }

  const hiddenInput = (
    <input
      ref={fileRef}
      type="file"
      accept=".pdf,.doc,.docx,.png,.jpg,.jpeg"
      style={{ display: "none" }}
      onChange={(e) => {
        const f = e.target.files?.[0];
        if (f) upload(f);
        e.target.value = "";
      }}
    />
  );

  if (compact) {
    return (
      <div className="docCompact">
        {hiddenInput}
        {doc ? (
          <>
            <button className="docCompactLink" onClick={open} disabled={pending} title={doc.fileName ?? "Open"}>
              📎 {doc.fileName ?? "Job description"}
            </button>
            <HoldButton
              className="cardIconBtn danger"
              label="Remove job description"
              onConfirm={() => startTransition(() => deleteDocument(doc.id))}
              disabled={pending}
            >
              ×
            </HoldButton>
          </>
        ) : (
          <button className="docCompactAdd" onClick={() => fileRef.current?.click()} disabled={pending} style={{ position: "relative", overflow: "hidden" }}>
            <SyncBar pending={pending} />
            <span style={{ position: "relative" }}>{pending ? "Uploading…" : "+ Job description"}</span>
          </button>
        )}
        {error && <div className="docError">{error}</div>}
      </div>
    );
  }

  return (
    <div className="docCard" style={{ flexDirection: "column", alignItems: "stretch", gap: 10 }}>
      {hiddenInput}
      <div style={{ display: "flex", alignItems: "center", gap: 13 }}>
        <div className="docIcon">{FILE_ICON}</div>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div className="docName">{label}</div>
          <div className="docMeta">
            {doc
              ? `${doc.fileName ?? "Linked file"} · updated ${doc.updatedAt.toLocaleDateString()}`
              : "Nothing uploaded yet"}
          </div>
        </div>
        {doc && (
          <button className="btn btnGhost btnSmall" onClick={open} disabled={pending}>
            Open ↗
          </button>
        )}
      </div>

      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <button className="btn btnSolid btnSmall" onClick={() => fileRef.current?.click()} disabled={pending}>
          <SyncBar pending={pending} />
          <span style={{ position: "relative" }}>{pending ? "Working…" : doc ? "Replace file" : "Upload file"}</span>
        </button>
        <button className="btn btnGhost btnSmall" onClick={() => setShowLink((v) => !v)} disabled={pending}>
          Use a link
        </button>
        {doc && (
          <HoldButton
            className="btn btnGhost btnSmall"
            label={`Remove ${label}`}
            onConfirm={() => startTransition(() => deleteDocument(doc.id))}
            disabled={pending}
          >
            Remove
          </HoldButton>
        )}
      </div>

      {showLink && (
        <form
          style={{ display: "flex", gap: 8 }}
          action={(fd) => {
            if (applicationId) fd.set("applicationId", applicationId);
            startTransition(async () => {
              await setDocumentUrl(kind, fd);
              setShowLink(false);
            });
          }}
        >
          <input
            type="url"
            name="fileUrl"
            placeholder="Paste a link (Drive, Dropbox…)"
            required
            disabled={pending}
            style={{
              flex: 1,
              background: "var(--surface-2)",
              border: "1px solid var(--border-soft)",
              borderRadius: 8,
              color: "#fff",
              fontSize: 12.5,
              padding: "8px 10px",
            }}
          />
          <button type="submit" className="btn btnSolid btnSmall" disabled={pending}>
            Save
          </button>
        </form>
      )}

      {error && <div className="docError">{error}</div>}
    </div>
  );
}
