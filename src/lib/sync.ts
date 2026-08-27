import * as ical from "node-ical";
import { prisma } from "@/lib/prisma";
import { listGoogleEvents } from "@/lib/google-calendar";
import { categorizeFromTitle } from "@/lib/categorize";

// Core sync routines, deliberately free of any session check so they can run
// from two callers with different trust models: the signed-in UI (server
// actions, which check the session) and the scheduled job (an API route,
// which checks a shared secret). Neither is allowed to skip its own check.

/** Strips Moodle's course-code prefix ("0368217006 - Logic…") to the name. */
function cleanCourseName(raw: string): string {
  return raw.replace(/^\s*\d+\s*-\s*/, "").trim() || raw;
}

export async function importMoodleIcs(icsText: string) {
  const parsed = ical.sync.parseICS(icsText);

  type Row = { uid: string; title: string; dueAt: Date; courseName: string | null };
  const rows: Row[] = [];
  let skipped = 0;

  for (const key of Object.keys(parsed)) {
    const raw = parsed[key];
    if (!raw || raw.type !== "VEVENT") continue;
    const ev = raw as ical.VEvent;

    const uid = ev.uid;
    const title = ev.summary ? String(ev.summary) : null;
    const start = ev.start ? new Date(ev.start as unknown as string) : null;
    if (!uid || !title || !start || Number.isNaN(start.getTime())) {
      skipped++;
      continue;
    }
    const categories = Array.isArray(ev.categories) ? ev.categories : [];
    rows.push({
      uid: String(uid),
      title,
      dueAt: start,
      courseName: categories.length > 0 ? cleanCourseName(String(categories[0])) : null,
    });
  }

  // Same batching rationale as runGoogleSync: read once, then write only what
  // genuinely differs.
  const existing = await prisma.task.findMany({
    where: { moodleUid: { in: rows.map((r) => r.uid) } },
    select: { id: true, moodleUid: true, title: true, dueAt: true, courseName: true },
  });
  const byUid = new Map(existing.filter((t) => t.moodleUid).map((t) => [t.moodleUid as string, t]));

  const toCreate = rows.filter((r) => !byUid.has(r.uid));
  const toUpdate = rows.filter((r) => {
    const cur = byUid.get(r.uid);
    if (!cur) return false;
    return (
      cur.title !== r.title ||
      cur.dueAt?.getTime() !== r.dueAt.getTime() ||
      cur.courseName !== r.courseName
    );
  });

  if (toCreate.length > 0) {
    await prisma.task.createMany({
      data: toCreate.map((r) => ({
        title: r.title,
        dueAt: r.dueAt,
        courseName: r.courseName,
        source: "tau" as const,
        moodleUid: r.uid,
      })),
      skipDuplicates: true,
    });
  }
  for (const r of toUpdate) {
    // `done` is deliberately untouched: re-importing must never un-tick
    // something already completed.
    await prisma.task.update({
      where: { moodleUid: r.uid },
      data: { title: r.title, dueAt: r.dueAt, courseName: r.courseName },
    });
  }

  return { imported: toCreate.length, updated: toUpdate.length, skipped };
}

/** Fetches the private Moodle calendar feed and imports it. */
export async function syncMoodleFromUrl() {
  const url = process.env.MOODLE_ICS_URL;
  if (!url) throw new Error("MOODLE_ICS_URL is not configured");

  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) throw new Error(`Moodle feed returned ${res.status}`);

  const text = await res.text();
  if (!text.includes("BEGIN:VCALENDAR")) {
    // An expired or revoked token yields an HTML error page, not an error
    // status — so check the payload actually looks like a calendar.
    throw new Error("Moodle feed did not return a calendar (token may have been reset)");
  }
  return importMoodleIcs(text);
}

export async function runGoogleSync() {
  const timeMin = new Date();
  timeMin.setDate(timeMin.getDate() - 60);
  const timeMax = new Date();
  timeMax.setDate(timeMax.getDate() + 180);

  const googleEvents = await listGoogleEvents(timeMin, timeMax);

  // Load the whole local window in one query and diff in memory. Doing a
  // findUnique + update per event instead meant ~2 round trips x hundreds of
  // events; with the database in another region that alone blew past the
  // function timeout. Routine syncs now issue a couple of queries, because
  // almost nothing actually changes between runs.
  const localEvents = await prisma.event.findMany({
    where: { source: "google", startsAt: { gte: timeMin, lte: timeMax } },
    select: { id: true, googleEventId: true, title: true, startsAt: true, endsAt: true, allDay: true },
  });
  const localByGoogleId = new Map(
    localEvents.filter((e) => e.googleEventId).map((e) => [e.googleEventId as string, e])
  );

  type NewEvent = {
    title: string;
    startsAt: Date;
    endsAt: Date;
    allDay: boolean;
    category: ReturnType<typeof categorizeFromTitle>;
    source: "google";
    googleEventId: string;
  };
  const toCreate: NewEvent[] = [];
  const toUpdate: Array<{ id: string; title: string; startsAt: Date; endsAt: Date; allDay: boolean }> = [];
  const seen = new Set<string>();

  for (const g of googleEvents) {
    if (!g.id || g.status === "cancelled") continue;

    const allDay = !g.start?.dateTime;
    const startRaw = g.start?.dateTime ?? g.start?.date;
    const endRaw = g.end?.dateTime ?? g.end?.date;
    if (!startRaw || !endRaw) continue;

    // An all-day event is a calendar *date*, not an instant, so it must not be
    // subject to timezone conversion: anchor both ends at UTC midnight and read
    // them back with getUTC* in the UI. Storing a local midnight (or an
    // end-of-day 23:59:59) instead makes the day shift when the reader's offset
    // differs from the writer's — which put every all-day event on two days.
    const toUtcMidnight = (raw: string) => {
      const [y, m, d] = raw.split("-").map(Number);
      return new Date(Date.UTC(y, (m ?? 1) - 1, d ?? 1));
    };

    const startsAt = allDay ? toUtcMidnight(startRaw) : new Date(startRaw);
    let endsAt = allDay ? toUtcMidnight(endRaw) : new Date(endRaw);
    if (Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime())) continue;
    // Google's all-day end date is exclusive; step back a whole day so endsAt
    // is the last day the event actually covers, still at UTC midnight.
    if (allDay) endsAt = new Date(endsAt.getTime() - 86_400_000);

    seen.add(g.id);
    const title = g.summary?.trim() || "(no title)";
    const existing = localByGoogleId.get(g.id);

    if (!existing) {
      toCreate.push({
        title,
        startsAt,
        endsAt,
        allDay,
        category: categorizeFromTitle(title),
        source: "google",
        googleEventId: g.id,
      });
      continue;
    }

    // Only write when something actually differs — the common case is that
    // nothing has, and skipping those writes is what keeps the job fast.
    // Category is deliberately excluded: Google has no such field, and a value
    // chosen by hand here must survive every later sync.
    const changed =
      existing.title !== title ||
      existing.startsAt.getTime() !== startsAt.getTime() ||
      existing.endsAt.getTime() !== endsAt.getTime() ||
      existing.allDay !== allDay;
    if (changed) toUpdate.push({ id: existing.id, title, startsAt, endsAt, allDay });
  }

  // Events that vanished from Google. Only source=google rows are considered,
  // so an event created here is never removed by a pull.
  const staleIds = localEvents
    .filter((e) => e.googleEventId && !seen.has(e.googleEventId))
    .map((e) => e.id);

  if (toCreate.length > 0) {
    await prisma.event.createMany({ data: toCreate, skipDuplicates: true });
  }
  if (staleIds.length > 0) {
    await prisma.event.deleteMany({ where: { id: { in: staleIds } } });
  }
  // Each changed row needs its own values, so these can't collapse into one
  // statement — but there are normally very few of them.
  for (const u of toUpdate) {
    const { id, ...data } = u;
    await prisma.event.update({ where: { id }, data });
  }

  return { imported: toCreate.length, updated: toUpdate.length, removed: staleIds.length };
}
