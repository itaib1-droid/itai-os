import { prisma } from "@/lib/prisma";
import { getAccessToken } from "@/lib/google-calendar";

// Two-way sync between the job-hunt tracker (a Google Sheet) and Application.
//
// Like the other syncs in src/lib/sync.ts, this has no session check of its
// own: the signed-in UI and the cron route each check their own credential
// before calling it.
//
// The sheet stays the source of truth for the job itself. What flows where:
//   • Sheet → site: every row scored at least JOB_TRACKER_MIN_SCORE (default
//     7), plus any row that is already an application (applied, assignment,
//     interview, rejected, offer). Rows still being considered (new, cv ready)
//     arrive as "target", i.e. under "Not applied yet".
//   • Site → sheet: only the status (column G), and when an application is
//     marked applied, "הגשתי DD/MM" added to the notes (column H). No other
//     column is ever written, and day-header and blank rows are never touched.
//
// Who wins when both sides differ: if the sheet's status changed since the
// last sync, the sheet wins; otherwise the site's status is written back.
// Applications added by hand on the site (no sheetKey) are never touched, and
// nothing is ever deleted on either side. Rows marked "skipped" in the sheet
// are never imported and never written to.

// Full Sheets access, because the site writes the status back. The read-only
// scope requested by the first version is not enough for that.
export const SHEETS_SCOPE = "https://www.googleapis.com/auth/spreadsheets";

const SHEETS_BASE = "https://sheets.googleapis.com/v4/spreadsheets";

type SiteStatus = "target" | "applied" | "interview" | "offer" | "rejected";

// Tracker status → site status. Anything not listed (skipped, or a value the
// sheet may gain later) is left alone in both directions.
const STATUS_MAP: Record<string, SiteStatus> = {
  new: "target",
  "cv ready": "target",
  applied: "applied",
  // A home assignment is a stage of the interview process, which is the
  // closest status the site has.
  assignment: "interview",
  interview: "interview",
  rejected: "rejected",
  offer: "offer",
};

// Site status → the value written to the sheet's status column. Only written
// when the sheet's own value maps to something else, so a sheet at "cv ready"
// or "assignment" keeps that finer value while the site agrees with it.
const SHEET_VALUE: Record<SiteStatus, string> = {
  target: "new",
  applied: "applied",
  interview: "interview",
  offer: "offer",
  rejected: "rejected",
};

// Order of the stages, used only to avoid stepping a status backwards when
// the site was moved further along by hand than the sheet now reports.
// A rejection or an offer can follow any stage.
const RANK: Record<string, number> = { target: 0, applied: 1, interview: 2, offer: 3, rejected: 3 };

export type SheetRow = {
  /** 1-based row number in the sheet, for writing back. */
  rowNumber: number;
  key: string;
  foundAt: Date | null;
  company: string;
  role: string;
  link: string | null;
  score: number | null;
  sheetStatus: string;
  notes: string;
};

type Cell = { ref: string; value: string };

// ---- Config ----------------------------------------------------------------

function sheetConfig() {
  const sheetId = process.env.JOB_TRACKER_SHEET_ID;
  if (!sheetId) throw new Error("JOB_TRACKER_SHEET_ID is not configured");
  // Header row excluded; columns A–H are date, company, role, link, score,
  // why it fits, status, notes.
  const range = process.env.JOB_TRACKER_SHEET_RANGE || "משרות!A2:H";
  const bang = range.lastIndexOf("!");
  const tab = bang >= 0 ? range.slice(0, bang).replace(/^'(.*)'$/, "$1").replace(/''/g, "'") : "";
  const startRow = Number(range.slice(bang + 1).match(/^[A-Za-z]+(\d+)/)?.[1] ?? 1);
  const minScore = Number(process.env.JOB_TRACKER_MIN_SCORE || 7);
  return { sheetId, range, tab, startRow, minScore: Number.isFinite(minScore) ? minScore : 7 };
}

/** A1 reference to one cell, with the tab name quoted the way Sheets wants. */
function cellRef(tab: string, column: string, row: number) {
  return tab ? `'${tab.replace(/'/g, "''")}'!${column}${row}` : `${column}${row}`;
}

// ---- Parsing ---------------------------------------------------------------

/** "12/12/2026" (DD/MM/YYYY, as the tracker writes it) → a UTC date. */
function parseSheetDate(raw: string): Date | null {
  const m = raw.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!m) return null;
  const [, d, mo, y] = m.map(Number);
  const date = new Date(Date.UTC(y, mo - 1, d));
  return Number.isNaN(date.getTime()) ? null : date;
}

// The tracker records when an application was sent in its notes, as
// "הגשתי 13/12" (or the older "הוגש 12/12").
const APPLIED_NOTE_RE = /(?:הגשתי|הוגש)\s+(\d{1,2})\/(\d{1,2})/;

/** The applied date from the notes; the year comes from the found date. */
function appliedDateFromNotes(notes: string, foundAt: Date | null): Date | null {
  const m = notes.match(APPLIED_NOTE_RE);
  if (!m) return null;
  const year = (foundAt ?? new Date()).getUTCFullYear();
  const date = new Date(Date.UTC(year, Number(m[2]) - 1, Number(m[1])));
  return Number.isNaN(date.getTime()) ? null : date;
}

function rowKey(company: string, role: string, link: string | null): string {
  // The posting link is the most stable identity a row has; the role is added
  // because a few boards reuse one generic careers-page link for every job.
  const norm = (s: string) => s.trim().toLowerCase();
  return link ? `${norm(link)}|${norm(role)}` : `${norm(company)}|${norm(role)}`;
}

/** Every job row of the tracker, with its row number. Headers and gaps skipped. */
export function parseTrackerRows(values: string[][], startRow = 2): SheetRow[] {
  const rows: SheetRow[] = [];
  values.forEach((raw, i) => {
    const cell = (c: number) => String(raw[c] ?? "").trim();
    const [dateRaw, company, role, linkRaw, scoreRaw, , statusRaw, notes] = [0, 1, 2, 3, 4, 5, 6, 7].map(cell);

    // Day header rows ("יום ראשון 13/12/2026 · 3 משרות") have column A empty,
    // and the gaps between days are fully empty — neither is a job.
    if (!dateRaw || !company) return;

    const score = Number.parseFloat(scoreRaw);
    const link = /^https?:\/\//i.test(linkRaw) ? linkRaw : null;
    rows.push({
      rowNumber: startRow + i,
      key: rowKey(company, role, link),
      foundAt: parseSheetDate(dateRaw),
      company,
      role,
      link,
      score: Number.isFinite(score) ? score : null,
      sheetStatus: statusRaw.toLowerCase(),
      notes,
    });
  });
  return rows;
}

/** Whether a sheet row belongs on the site. */
export function isWanted(r: SheetRow, minScore: number): boolean {
  const status = STATUS_MAP[r.sheetStatus];
  if (!status) return false; // skipped, or unknown
  if (status !== "target") return true; // already an application
  return r.score !== null && r.score >= minScore;
}

/** Today's day and month in the owner's time zone, as "DD/MM". */
function todayDayMonth(now = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: process.env.JOB_TRACKER_TIMEZONE || "Asia/Jerusalem",
    day: "2-digit",
    month: "2-digit",
  }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return `${get("day")}/${get("month")}`;
}

/**
 * The cells to write so a sheet row shows `status`: the status cell, plus
 * "הגשתי DD/MM" appended to the notes the first time it becomes applied.
 */
export function cellsForStatus(row: SheetRow, status: SiteStatus, tab: string, now = new Date()) {
  const value = SHEET_VALUE[status];
  const cells: Cell[] = [{ ref: cellRef(tab, "G", row.rowNumber), value }];

  if (status === "applied" && !APPLIED_NOTE_RE.test(row.notes)) {
    const note = `הגשתי ${todayDayMonth(now)}`;
    const notes = row.notes ? `${row.notes.replace(/[.\s]+$/, "")}. ${note}` : note;
    cells.push({ ref: cellRef(tab, "H", row.rowNumber), value: notes });
  }
  return { cells, sheetStatus: value };
}

// ---- Google Sheets I/O -----------------------------------------------------

async function grantedScopes(): Promise<string[] | null> {
  const account = await prisma.account.findFirst({
    where: { provider: "google" },
    select: { scope: true },
  });
  return account?.scope ? account.scope.split(/[\s,]+/) : null;
}

async function readTracker(): Promise<SheetRow[]> {
  const { sheetId, range, startRow } = sheetConfig();

  // The Calendar-only grant from before this feature can't read Sheets, and
  // Google's own error for that is cryptic — say what to do instead. Either
  // Sheets scope is enough to read.
  const scopes = await grantedScopes();
  if (scopes && !scopes.some((s) => s.startsWith(SHEETS_SCOPE))) {
    throw new Error("Google access doesn't include Sheets yet — sign out and sign in again to grant it.");
  }

  const token = await getAccessToken();
  const res = await fetch(
    `${SHEETS_BASE}/${encodeURIComponent(sheetId)}/values/${encodeURIComponent(range)}`,
    { headers: { Authorization: `Bearer ${token}` }, cache: "no-store" }
  );
  if (!res.ok) {
    const detail = await res.text();
    throw new Error(`Google Sheets API ${res.status}: ${detail.slice(0, 300)}`);
  }
  const data = (await res.json()) as { values?: string[][] };
  return parseTrackerRows(data.values ?? [], startRow);
}

async function writeCells(cells: Cell[]) {
  if (cells.length === 0) return;
  const { sheetId } = sheetConfig();

  // Writing needs the full scope; the first version only asked for read-only.
  const scopes = await grantedScopes();
  if (scopes && !scopes.includes(SHEETS_SCOPE)) {
    throw new Error(
      "Google access to Sheets is read-only — sign out and sign in again to let the site update the tracker."
    );
  }

  const token = await getAccessToken();
  const res = await fetch(`${SHEETS_BASE}/${encodeURIComponent(sheetId)}/values:batchUpdate`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      // RAW so a status and a note are stored exactly as the text given.
      valueInputOption: "RAW",
      data: cells.map((c) => ({ range: c.ref, values: [[c.value]] })),
    }),
  });
  if (!res.ok) {
    const detail = await res.text();
    throw new Error(`Google Sheets API ${res.status}: ${detail.slice(0, 300)}`);
  }
}

// ---- Sync ------------------------------------------------------------------

export async function syncApplicationsFromSheet() {
  const { minScore, tab } = sheetConfig();
  const rows = await readTracker();

  // A key can appear twice if the same posting was logged on two days; the
  // later row is the more current one.
  const byKey = new Map<string, SheetRow>();
  for (const r of rows) byKey.set(r.key, r);

  const existing = await prisma.application.findMany({
    select: {
      id: true,
      companyName: true,
      role: true,
      status: true,
      sheetKey: true,
      sheetStatus: true,
      jobUrl: true,
      appliedAt: true,
    },
  });
  const synced = new Map(existing.filter((a) => a.sheetKey).map((a) => [a.sheetKey as string, a]));

  // An application already typed in by hand for the same company and role is
  // left exactly as it is, rather than shown twice.
  const sameJob = (a: { companyName: string; role: string | null }, r: SheetRow) =>
    a.companyName.trim().toLowerCase() === r.company.toLowerCase() &&
    (a.role ?? "").trim().toLowerCase() === r.role.toLowerCase();
  const manual = existing.filter((a) => !a.sheetKey);

  let imported = 0;
  let updated = 0;
  let skippedManual = 0;
  const toWrite: Array<{ id: string; cells: Cell[]; sheetStatus: string }> = [];

  for (const r of byKey.values()) {
    const sheetSays = STATUS_MAP[r.sheetStatus];
    const cur = synced.get(r.key);

    if (!cur) {
      if (!sheetSays || !isWanted(r, minScore)) continue;
      if (manual.some((a) => sameJob(a, r))) {
        skippedManual++;
        continue;
      }
      await prisma.application.create({
        data: {
          companyName: r.company,
          role: r.role || null,
          status: sheetSays,
          appliedAt:
            sheetSays === "target"
              ? null
              : (appliedDateFromNotes(r.notes, r.foundAt) ?? r.foundAt ?? new Date()),
          notes: r.notes ? r.notes.slice(0, 500) : null,
          jobUrl: r.link,
          sheetKey: r.key,
          sheetStatus: r.sheetStatus,
        },
      });
      imported++;
      continue;
    }

    // Skipped or unknown in the sheet: leave both sides alone.
    if (!sheetSays) continue;

    const data: {
      status?: SiteStatus;
      sheetStatus?: string;
      jobUrl?: string;
      appliedAt?: Date | null;
    } = {};

    if (cur.sheetStatus !== r.sheetStatus) {
      // The sheet moved on since the last sync, so its status wins — unless it
      // would step backwards from a stage reached here (e.g. the sheet still
      // says "assignment" while the site already shows an offer).
      data.sheetStatus = r.sheetStatus;
      if (sheetSays !== cur.status && (RANK[sheetSays] ?? 0) >= (RANK[cur.status] ?? 0)) {
        data.status = sheetSays;
        if (sheetSays !== "target" && !cur.appliedAt) {
          data.appliedAt = appliedDateFromNotes(r.notes, r.foundAt) ?? new Date();
        }
      }
    } else if (sheetSays !== cur.status) {
      // The sheet hasn't changed but the site has: the status was changed
      // here (or an earlier write-back failed), so write it back now.
      const { cells, sheetStatus } = cellsForStatus(r, cur.status, tab);
      toWrite.push({ id: cur.id, cells, sheetStatus });
    }

    if (r.link && cur.jobUrl !== r.link) data.jobUrl = r.link;

    if (Object.keys(data).length > 0) {
      await prisma.application.update({ where: { id: cur.id }, data });
      updated++;
    }
  }

  // Writes go out last, in one request, right after the read they are based
  // on, so the row numbers are as fresh as they can be.
  let written = 0;
  let writeError: string | null = null;
  if (toWrite.length > 0) {
    try {
      await writeCells(toWrite.flatMap((w) => w.cells));
      for (const w of toWrite) {
        await prisma.application.update({ where: { id: w.id }, data: { sheetStatus: w.sheetStatus } });
      }
      written = toWrite.length;
    } catch (err) {
      // Reading worked, so report the write failure without failing the sync.
      // Nothing was recorded as written, so the next sync tries again.
      writeError = err instanceof Error ? err.message.slice(0, 200) : "write failed";
    }
  }

  return { imported, updated, skippedManual, written, writeError };
}

/**
 * Writes one application's status back to the sheet right away, when it is
 * changed on the site. Does nothing for applications that didn't come from
 * the sheet. On failure the stored sheet status stays as it was, so the next
 * sync retries the write.
 */
export async function pushApplicationStatus(applicationId: string) {
  const app = await prisma.application.findUnique({
    where: { id: applicationId },
    select: { id: true, status: true, sheetKey: true },
  });
  if (!app?.sheetKey) return;

  const { tab } = sheetConfig();
  const rows = await readTracker();
  // The last row with this key, matching how the sync picks it.
  const row = [...rows].reverse().find((r) => r.key === app.sheetKey);
  if (!row) throw new Error("This job is no longer in the tracker sheet");

  const sheetSays = STATUS_MAP[row.sheetStatus];
  if (!sheetSays) return; // skipped or unknown: leave the sheet alone
  if (sheetSays !== app.status) {
    await writeCells(cellsForStatus(row, app.status, tab).cells);
  }
  await prisma.application.update({
    where: { id: app.id },
    data: { sheetStatus: sheetSays === app.status ? row.sheetStatus : SHEET_VALUE[app.status] },
  });
}
