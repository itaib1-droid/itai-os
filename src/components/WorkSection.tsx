"use client";

import { useState, useTransition } from "react";
import {
  addApplication,
  deleteApplication,
  setDocumentUrl,
  updateApplication,
  updateApplicationStatus,
} from "@/app/actions";
import type { Application, Document as Doc } from "@/generated/prisma/client";

const STATUS_CLASS: Record<string, string> = {
  target: "statusTarget",
  applied: "statusApplied",
  interview: "statusInterview",
  offer: "statusOffer",
  rejected: "statusRejected",
};

function initial(name: string) {
  return name.trim().charAt(0).toUpperCase() || "?";
}

function DocCard({ kind, label, doc }: { kind: "resume" | "transcript"; label: string; doc: Doc | undefined }) {
  const [editing, setEditing] = useState(false);
  const [pending, startTransition] = useTransition();

  const icon = (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7">
      <path d="M7 3h7l5 5v13H7z" />
      <path d="M14 3v5h5M9 13h6M9 17h6" />
    </svg>
  );

  if (editing || !doc) {
    return (
      <form
        className="docCard"
        style={{ flexDirection: "column", alignItems: "stretch", gap: 8 }}
        action={(formData) => {
          startTransition(async () => {
            await setDocumentUrl(kind, formData);
            setEditing(false);
          });
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 13 }}>
          <div className="docIcon">{icon}</div>
          <div className="docName">{label}</div>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <input
            type="url"
            name="fileUrl"
            placeholder="Paste a link (Drive, Dropbox…)"
            defaultValue={doc?.fileUrl ?? ""}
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
          {doc && (
            <button type="button" className="btn btnGhost btnSmall" onClick={() => setEditing(false)}>
              Cancel
            </button>
          )}
        </div>
      </form>
    );
  }

  return (
    <div className="docCard" onClick={() => setEditing(true)} style={{ cursor: "pointer" }}>
      <div className="docIcon">{icon}</div>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div className="docName">{label}</div>
        <div className="docMeta">Updated {doc.updatedAt.toLocaleDateString()}</div>
      </div>
      <a
        href={doc.fileUrl}
        target="_blank"
        rel="noreferrer"
        onClick={(e) => e.stopPropagation()}
        style={{ color: "var(--muted)", fontSize: 12 }}
      >
        Open ↗
      </a>
    </div>
  );
}

function ApplicationForm({ app, onDone }: { app?: Application; onDone: () => void }) {
  const [pending, startTransition] = useTransition();

  return (
    <form
      className="addForm"
      style={{ marginTop: 0, marginBottom: 0 }}
      action={(formData) => {
        startTransition(async () => {
          if (app) await updateApplication(app.id, formData);
          else await addApplication(formData);
          onDone();
        });
      }}
    >
      <input
        type="text"
        name="companyName"
        placeholder="Company"
        required
        autoFocus
        disabled={pending}
        defaultValue={app?.companyName}
      />
      <input type="text" name="role" placeholder="Role (optional)" disabled={pending} defaultValue={app?.role ?? ""} />
      <input
        type="text"
        name="notes"
        placeholder="Notes (optional)"
        disabled={pending}
        defaultValue={app?.notes ?? ""}
      />
      {!app && (
        <select name="status" defaultValue="target" disabled={pending}>
          <option value="target">Target (not applied)</option>
          <option value="applied">Applied</option>
          <option value="interview">Interview</option>
          <option value="offer">Offer</option>
          <option value="rejected">Rejected</option>
        </select>
      )}
      <button type="submit" className="btn btnSolid btnSmall" disabled={pending}>
        {app ? "Save" : "Add"}
      </button>
      <button type="button" className="btn btnGhost btnSmall" onClick={onDone} disabled={pending}>
        Cancel
      </button>
    </form>
  );
}

function CompanyCard({ app }: { app: Application }) {
  const [pending, startTransition] = useTransition();
  const [editing, setEditing] = useState(false);

  if (editing) {
    return (
      <div className={`companyCard${app.status === "target" ? " isTarget" : ""}`}>
        <ApplicationForm app={app} onDone={() => setEditing(false)} />
      </div>
    );
  }

  return (
    <div className={`companyCard${app.status === "target" ? " isTarget" : ""}`} style={{ opacity: pending ? 0.5 : undefined }}>
      <div className="companyMark">{initial(app.companyName)}</div>
      <div className="companyInfo">
        <div className="companyNameRow">
          <div className="companyName">{app.companyName}</div>
          <div className="cardTopActions">
            <button className="cardIconBtn" aria-label="Edit application" onClick={() => setEditing(true)}>
              ✎
            </button>
            <button
              className="cardIconBtn danger"
              aria-label="Delete application"
              onClick={() => startTransition(() => deleteApplication(app.id))}
            >
              ×
            </button>
          </div>
        </div>
        <div className="companyRole">{app.role || "No matching role found yet"}</div>
        <select
          className={`statusPill ${STATUS_CLASS[app.status]}`}
          value={app.status}
          disabled={pending}
          style={{ border: "none", cursor: "pointer" }}
          onChange={(e) =>
            startTransition(() =>
              updateApplicationStatus(
                app.id,
                e.target.value as "target" | "applied" | "interview" | "offer" | "rejected"
              )
            )
          }
        >
          <option value="target">Target</option>
          <option value="applied">Applied</option>
          <option value="interview">Interview</option>
          <option value="offer">Offer</option>
          <option value="rejected">Rejected</option>
        </select>
        {app.notes && <div className="companyDate">{app.notes}</div>}
        {app.appliedAt && <div className="companyDate">Applied {app.appliedAt.toLocaleDateString()}</div>}
      </div>
    </div>
  );
}

function AddApplicationForm() {
  const [open, setOpen] = useState(false);

  if (!open) {
    return (
      <button className="btn btnGhost btnSmall" onClick={() => setOpen(true)} style={{ marginTop: 4 }}>
        + Add company
      </button>
    );
  }

  return (
    <div style={{ marginBottom: 20 }}>
      <ApplicationForm onDone={() => setOpen(false)} />
    </div>
  );
}

export default function WorkSection({
  applications,
  documents,
}: {
  applications: Application[];
  documents: Doc[];
}) {
  const applied = applications.filter((a) => a.status !== "target");
  const targets = applications.filter((a) => a.status === "target");
  const resume = documents.find((d) => d.kind === "resume");
  const transcript = documents.find((d) => d.kind === "transcript");

  return (
    <div>
      <div className="docRow">
        <DocCard kind="resume" label="Resume" doc={resume} />
        <DocCard kind="transcript" label="TAU Transcript" doc={transcript} />
      </div>

      <div className="workGroup">
        <div className="taskGroupH">Applied</div>
        {applied.length === 0 ? (
          <p style={{ color: "var(--muted)", fontSize: 14, marginBottom: 12 }}>Nothing logged yet.</p>
        ) : (
          <div className="companyGrid">
            {applied.map((a) => (
              <CompanyCard key={a.id} app={a} />
            ))}
          </div>
        )}
      </div>

      <div className="workGroup" style={{ marginTop: 32 }}>
        <div className="taskGroupH">Not applied yet</div>
        {targets.length === 0 ? (
          <p style={{ color: "var(--muted)", fontSize: 14, marginBottom: 12 }}>
            No target companies logged — add one below to track where you still need to apply.
          </p>
        ) : (
          <div className="companyGrid">
            {targets.map((a) => (
              <CompanyCard key={a.id} app={a} />
            ))}
          </div>
        )}
      </div>

      <AddApplicationForm />
    </div>
  );
}
