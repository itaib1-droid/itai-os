import { prisma } from "@/lib/prisma";
import { getAccessToken } from "@/lib/google-calendar";

// One-way import from the job-hunt tracker (a Google Sheet) into Application.
//
// Like the other syncs in src/lib/sync.ts, this has no session check of its
// own: the signed-in UI and the cron route each check their own credential
// before calling it.
//
// Ownership rules, so the sheet and hand edits on the site can coexist:
//   • Only rows the sheet itself produced (sheetKey set) are ever written.
//     Applications added by hand on the site are never updated or deleted.
//   • A row that disappears from the sheet, or drops back to an earlier
//     status, is left alone here — the site never loses an application.
//   • `status` follows the sheet only when the sheet's value changes. A status
//     changed by hand on the site is kept until the sheet moves again.
//   • Company, role and notes are set when the row is first imported and then
//     left to the site, so edits made here stick.

export const SHEETS_SCOPE = "https://www.googleapis.com/auth/spreadsheets.readonly";

const SHEETS_BASE = "https://sheets.googleapis.com/v4/spreadsheets";

type AppStatus = "applied" | "interview" | "offer" | "rejected";

// Tracker statuses that mean an application exists. new, cv ready and skipped
// are only leads, so they stay out of the site. The sheet's "assignment"
// (home assignment) is a stage of the interview process, which is the
// closest status the site has.
const STATUS_MAP: Record<string, AppStatus> = {
  applied: "applied",
  assignment: "interview",
  interview: "interview",
  rejected: "rejected",
  offer: "offer",
};

// Order of the stages, used only to avoid stepping a status backwards when
// the site was moved further along by hand than the sheet now reports.
// A rejection or an offer can follow any stage.
const RANK: Record<string, number> = { target: 0, applied: 1, interview: 2, offer: 3, rejected: 3 };

type SheetRow = {
  key: string;
  foundAt: Date | null;
  company: string;
  role: string;
  link: string | null;
  sheetStatus: string;
  status: AppStatus;
  notes: string | null;
};

/** "12/12/2026" (DD/MM/YYYY, as the tracker writes it) → a UTC date. */
function parseSheetDate(raw: string): Date | null {
  const m = raw.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!m) return null;
  const [, d, mo, y] = m.map(Number);
  const date = new Date(Date.UTC(y, mo - 1, d));
  return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * The tracker's notes often say when the application was sent ("הוגש 12/12").
 * Prefer that over the date the job was found; the year comes from the found
 * date, since the note leaves it out.
 */
function appliedDateFromNotes(notes: string, foundAt: Date | null): Date | null {
  const m = notes.match(/הוגש\s+(\d{1,2})\/(\d{1,2})/);
  if (!m || !foundAt) return null;
  const date = new Date(Date.UTC(foundAt.getUTCFullYear(), Number(m[2]) - 1, Number(m[1])));
  return Number.isNaN(date.getTime()) ? null : date;
}

function rowKey(company: string, role: string, link: string | null): string {
  // The posting link is the most stable identity a row has; the role is added
  // because a few boards reuse one generic careers-page link for every job.
  const norm = (s: string) => s.trim().toLowerCase();
  return link ? `${norm(link)}|${norm(role)}` : `${norm(company)}|${norm(role)}`;
}

/** Reads the tracker and returns only rows that represent an application. */
export function parseTrackerRows(values: string[][]): SheetRow[] {
  const rows: SheetRow[] = [];
  for (const raw of values) {
    const cell = (i: number) => String(raw[i] ?? "").trim();
    const [dateRaw, company, role, linkRaw, , , statusRaw, notesRaw] = [0, 1, 2, 3, 4, 5, 6, 7].map(cell);

    // Day header rows ("יום ראשון 13/12/2026 · 3 משרות") have column A empty,
    // and the gaps between days are fully empty — both are skipped here.
    if (!dateRaw || !company) continue;

    const sheetStatus = statusRaw.toLowerCase();
    const status = STATUS_MAP[sheetStatus];
    if (!status) continue;

    const link = /^https?:\/\//i.test(linkRaw) ? linkRaw : null;
    rows.push({
      key: rowKey(company, role, link),
      foundAt: parseSheetDate(dateRaw),
      company,
      role,
      link,
      sheetStatus,
      status,
      notes: notesRaw || null,
    });
  }
  return rows;
}

async function readTrackerValues(): Promise<string[][]> {
  const sheetId = process.env.JOB_TRACKER_SHEET_ID;
  if (!sheetId) throw new Error("JOB_TRACKER_SHEET_ID is not configured");
  // Header row excluded; columns A–H are date, company, role, link, score,
  // why it fits, status, notes.
  const range = process.env.JOB_TRACKER_SHEET_RANGE || "משרות!A2:H";

  // The Calendar-only grant from before this feature can't read Sheets, and
  // Google's own error for that is cryptic — say what to do instead.
  const account = await prisma.account.findFirst({
    where: { provider: "google" },
    select: { scope: true },
  });
  if (account?.scope && !account.scope.includes(SHEETS_SCOPE)) {
    throw new Error(
      "Google access doesn't include Sheets yet — sign out and sign in again to grant it."
    );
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
  return data.values ?? [];
}

export async function syncApplicationsFromSheet() {
  const rows = parseTrackerRows(await readTrackerValues());

  // A key can appear twice if the same posting was logged on two days; the
  // later row is the more current one.
  const byKey = new Map<string, SheetRow>();
  for (const r of rows) byKey.set(r.key, r);

  const existing = await prisma.application.findMany({
    select: { id: true, companyName: true, role: true, status: true, sheetKey: true, sheetStatus: true, jobUrl: true },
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

  for (const r of byKey.values()) {
    const cur = synced.get(r.key);

    if (!cur) {
      if (manual.some((a) => sameJob(a, r))) {
        skippedManual++;
        continue;
      }
      await prisma.application.create({
        data: {
          companyName: r.company,
          role: r.role || null,
          status: r.status,
          appliedAt: appliedDateFromNotes(r.notes ?? "", r.foundAt) ?? r.foundAt ?? new Date(),
          notes: r.notes ? r.notes.slice(0, 500) : null,
          jobUrl: r.link,
          sheetKey: r.key,
          sheetStatus: r.sheetStatus,
        },
      });
      imported++;
      continue;
    }

    const data: { status?: AppStatus; sheetStatus?: string; jobUrl?: string } = {};
    if (cur.sheetStatus !== r.sheetStatus) {
      data.sheetStatus = r.sheetStatus;
      // The sheet moved on since the last sync, so its status wins — unless it
      // would step backwards from a stage reached here (e.g. the sheet still
      // says "assignment" while the site already shows an offer).
      if ((RANK[r.status] ?? 0) >= (RANK[cur.status] ?? 0)) {
        data.status = r.status;
      }
    }
    if (r.link && cur.jobUrl !== r.link) data.jobUrl = r.link;

    if (Object.keys(data).length > 0) {
      await prisma.application.update({ where: { id: cur.id }, data });
      updated++;
    }
  }

  return { imported, updated, skippedManual };
}
