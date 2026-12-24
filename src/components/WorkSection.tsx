"use client";

import { useState, useTransition } from "react";
import PopMenu from "@/components/ui/PopMenu";
import { addApplication, deleteApplication, updateApplication, updateApplicationStatus } from "@/app/actions";
import DocumentSlot from "@/components/DocumentSlot";
import JobTrackerSyncControl from "@/components/JobTrackerSyncControl";
import NotesText from "@/components/NotesText";
import type { Application, Document as Doc } from "@/generated/prisma/client";

const APP_STATUSES: { value: "target" | "applied" | "interview" | "offer" | "rejected"; label: string; color: string }[] = [
  { value: "target", label: "Target", color: "var(--st-target)" },
  { value: "applied", label: "Applied", color: "var(--st-applied)" },
  { value: "interview", label: "Interview", color: "var(--st-interview)" },
  { value: "offer", label: "Offer", color: "var(--st-offer)" },
  { value: "rejected", label: "Rejected", color: "var(--st-rejected)" },
];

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
        <select name="status" defaultValue="applied" disabled={pending}>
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
            <PopMenu
              label={`Options for ${app.companyName}`}
              trigger="⋯"
              title={app.companyName}
              disabled={pending}
              items={[
                { label: "Edit", onSelect: () => setEditing(true) },
                ...(app.jobUrl
                  ? [
                      { label: "Open job page", href: app.jobUrl },
                      { label: "Copy link", onSelect: () => void navigator.clipboard?.writeText(app.jobUrl ?? "").catch(() => {}) },
                    ]
                  : []),
                ...(app.status === "target"
                  ? [{ label: "Mark as applied", onSelect: () => startTransition(() => updateApplicationStatus(app.id, "applied")) }]
                  : []),
                { label: "Delete", hold: true, onSelect: () => startTransition(() => deleteApplication(app.id)) },
              ]}
            />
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
        <PopMenu
          label={`Status of ${app.companyName}`}
          className={`statusPill ${STATUS_CLASS[app.status]}`}
          title="Status"
          disabled={pending}
          trigger={<>{APP_STATUSES.find((s) => s.value === app.status)?.label} ▾</>}
          items={APP_STATUSES.map((s) => ({
            label: s.label,
            dot: s.color,
            active: s.value === app.status,
            onSelect: () => startTransition(() => updateApplicationStatus(app.id, s.value)),
          }))}
        />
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

// Months are counted in Israel time on both the server and the browser, so a
// card never jumps month between the first render and hydration. Same zone the
// job tracker sync uses for its dates.
const MONTH_TZ = "Asia/Jerusalem";
const monthKeyFmt = new Intl.DateTimeFormat("en-CA", { timeZone: MONTH_TZ, year: "numeric", month: "2-digit" });

function monthKey(d: Date) {
  // en-CA gives "2026-12"
  return monthKeyFmt.format(d).slice(0, 7);
}

function shiftMonth(key: string, by: number) {
  const [y, m] = key.split("-").map(Number);
  const total = y * 12 + (m - 1) + by;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, "0")}`;
}

function monthLabel(key: string) {
  const [y, m] = key.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 15)).toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

/** The month a card is filed under: when it was applied to, else when it was added. */
function appMonth(a: Application) {
  return monthKey(a.appliedAt ?? a.createdAt);
}

function MonthNav({
  month,
  setMonth,
  min,
  max,
  count,
}: {
  month: string;
  setMonth: (m: string) => void;
  min: string;
  max: string;
  count: number;
}) {
  return (
    <div className="monthNav">
      <button
        className="btn btnGhost btnSmall monthNavBtn"
        aria-label="Previous month"
        disabled={month <= min}
        onClick={() => setMonth(shiftMonth(month, -1))}
      >
        ‹
      </button>
      <div className="monthNavLabel">
        {monthLabel(month)}
        <span className="monthNavCount">
          {count} {count === 1 ? "job" : "jobs"}
        </span>
      </div>
      <button
        className="btn btnGhost btnSmall monthNavBtn"
        aria-label="Next month"
        disabled={month >= max}
        onClick={() => setMonth(shiftMonth(month, 1))}
      >
        ›
      </button>
    </div>
  );
}

function Group({
  title,
  apps,
  jobDocFor,
  defaultOpen = true,
  hint,
}: {
  title: string;
  apps: Application[];
  jobDocFor: (id: string) => Doc | undefined;
  defaultOpen?: boolean;
  hint?: string;
}) {
  const [open, setOpen] = useState(defaultOpen);
  if (apps.length === 0) return null;
  return (
    <div className="workGroup">
      <button className="groupToggle" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <span className="taskGroupH" style={{ marginBottom: 0 }}>
          {title}
        </span>
        <span className="groupCount">{apps.length}</span>
        <span className={`groupCaret${open ? " isOpen" : ""}`} aria-hidden="true">
          ›
        </span>
      </button>
      {open && (
        <>
          {hint && <p className="groupHint">{hint}</p>}
          <div className="companyGrid">
            {apps.map((a) => (
              <CompanyCard key={a.id} app={a} jobDoc={jobDocFor(a.id)} />
            ))}
          </div>
        </>
      )}
    </div>
  );
}

const byNewest = (a: Application, b: Application) =>
  (b.appliedAt ?? b.createdAt).getTime() - (a.appliedAt ?? a.createdAt).getTime();

export default function WorkSection({
  applications,
  documents,
}: {
  applications: Application[];
  documents: Doc[];
}) {
  const resume = documents.find((d) => d.kind === "resume" && !d.applicationId);
  const transcript = documents.find((d) => d.kind === "transcript" && !d.applicationId);
  const jobDocFor = (appId: string) =>
    documents.find((d) => d.kind === "job_description" && d.applicationId === appId);

  // Interviews, assignments and offers are live whatever month they started
  // in, so they stay on top in every month. Everything else is filed by month.
  const inProcess = applications.filter((a) => a.status === "interview" || a.status === "offer").sort(byNewest);
  const filed = applications.filter((a) => a.status !== "interview" && a.status !== "offer");

  const thisMonth = monthKey(new Date());
  const months = filed.map(appMonth);
  const minMonth = months.reduce((lo, m) => (m < lo ? m : lo), thisMonth);
  const maxMonth = months.reduce((hi, m) => (m > hi ? m : hi), thisMonth);
  const [month, setMonth] = useState(thisMonth);

  const inMonth = filed.filter((a) => appMonth(a) === month).sort(byNewest);
  const applied = inMonth.filter((a) => a.status === "applied");
  const targets = inMonth.filter((a) => a.status === "target");
  const rejected = inMonth.filter((a) => a.status === "rejected");

  return (
    <div>
      <div className="docRow">
        <DocumentSlot kind="resume" label="Resume" doc={resume} />
        <DocumentSlot kind="transcript" label="TAU Transcript" doc={transcript} />
      </div>

      <JobTrackerSyncControl />

      <Group
        title="In process · interview, assignment, offer"
        apps={inProcess}
        jobDocFor={jobDocFor}
        hint="Shown in every month until they move on."
      />

      <MonthNav month={month} setMonth={setMonth} min={minMonth} max={maxMonth} count={inMonth.length} />

      {inMonth.length === 0 && (
        <p style={{ color: "var(--muted)", fontSize: 14, marginBottom: 12 }}>Nothing filed in this month.</p>
      )}

      <Group title="Applied · waiting to hear back" apps={applied} jobDocFor={jobDocFor} />
      <Group title="Not applied yet" apps={targets} jobDocFor={jobDocFor} />
      <Group title="Rejected" apps={rejected} jobDocFor={jobDocFor} defaultOpen={false} />

      <AddApplicationForm />
    </div>
  );
}
