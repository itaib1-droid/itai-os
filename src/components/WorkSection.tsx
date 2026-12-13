"use client";

import { useState, useTransition } from "react";
import { addApplication, deleteApplication, updateApplication, updateApplicationStatus } from "@/app/actions";
import DocumentSlot from "@/components/DocumentSlot";
import JobTrackerSyncControl from "@/components/JobTrackerSyncControl";
import NotesText from "@/components/NotesText";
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

function CompanyCard({ app, jobDoc }: { app: Application; jobDoc: Doc | undefined }) {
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
        <div className="companyRole">
          {app.role && app.jobUrl ? (
            <a href={app.jobUrl} target="_blank" rel="noopener noreferrer" style={{ color: "inherit" }}>
              {app.role} ↗
            </a>
          ) : (
            app.role || "No matching role found yet"
          )}
        </div>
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
        {app.notes && <NotesText text={app.notes} />}
        {app.appliedAt && <div className="companyDate">Applied {app.appliedAt.toLocaleDateString()}</div>}
        <DocumentSlot
          kind="job_description"
          label="Job description"
          doc={jobDoc}
          applicationId={app.id}
          compact
        />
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
  const resume = documents.find((d) => d.kind === "resume" && !d.applicationId);
  const transcript = documents.find((d) => d.kind === "transcript" && !d.applicationId);
  const jobDocFor = (appId: string) =>
    documents.find((d) => d.kind === "job_description" && d.applicationId === appId);

  return (
    <div>
      <div className="docRow">
        <DocumentSlot kind="resume" label="Resume" doc={resume} />
        <DocumentSlot kind="transcript" label="TAU Transcript" doc={transcript} />
      </div>

      <div className="workGroup">
        <div className="taskGroupH">Applied</div>
        <JobTrackerSyncControl />
        {applied.length === 0 ? (
          <p style={{ color: "var(--muted)", fontSize: 14, marginBottom: 12 }}>Nothing logged yet.</p>
        ) : (
          <div className="companyGrid">
            {applied.map((a) => (
              <CompanyCard key={a.id} app={a} jobDoc={jobDocFor(a.id)} />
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
              <CompanyCard key={a.id} app={a} jobDoc={jobDocFor(a.id)} />
            ))}
          </div>
        )}
      </div>

      <AddApplicationForm />
    </div>
  );
}
