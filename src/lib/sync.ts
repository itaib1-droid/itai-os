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
  let imported = 0;
  let updated = 0;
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
    const courseName = categories.length > 0 ? cleanCourseName(String(categories[0])) : null;

    const existing = await prisma.task.findUnique({ where: { moodleUid: String(uid) } });
    await prisma.task.upsert({
      where: { moodleUid: String(uid) },
      // `done` is intentionally not touched: re-importing must never un-tick
      // something already completed.
      update: { title, dueAt: start, courseName },
      create: { title, dueAt: start, courseName, source: "tau", moodleUid: String(uid) },
    });
    if (existing) updated++;
    else imported++;
  }

  return { imported, updated, skipped };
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

  let imported = 0;
  let updated = 0;
  let removed = 0;
  const seen = new Set<string>();

  for (const g of googleEvents) {
    if (!g.id || g.status === "cancelled") continue;

    const allDay = !g.start?.dateTime;
    const startRaw = g.start?.dateTime ?? g.start?.date;
    const endRaw = g.end?.dateTime ?? g.end?.date;
    if (!startRaw || !endRaw) continue;

    // A date-only value parses as UTC midnight, which lands on the previous
    // day in a positive-offset timezone — build it as a local date instead.
    const toDate = (raw: string) => {
      if (!allDay) return new Date(raw);
      const [y, m, d] = raw.split("-").map(Number);
      return new Date(y, (m ?? 1) - 1, d ?? 1);
    };

    const startsAt = toDate(startRaw);
    let endsAt = toDate(endRaw);
    if (Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime())) continue;
    // Google's all-day end date is exclusive.
    if (allDay) endsAt = new Date(endsAt.getTime() - 1);

    seen.add(g.id);
    const title = g.summary?.trim() || "(no title)";
    const existing = await prisma.event.findUnique({ where: { googleEventId: g.id } });

    if (existing) {
      // Category is left alone — Google has no such field, and a value chosen
      // by hand here must survive every later sync.
      await prisma.event.update({
        where: { googleEventId: g.id },
        data: { title, startsAt, endsAt, allDay },
      });
      updated++;
    } else {
      await prisma.event.create({
        data: {
          title,
          startsAt,
          endsAt,
          allDay,
          category: categorizeFromTitle(title),
          source: "google",
          googleEventId: g.id,
        },
      });
      imported++;
    }
  }

  // Mirror Google-side deletions, but only for events that came from Google —
  // never one created here.
  const localGoogleEvents = await prisma.event.findMany({
    where: { source: "google", startsAt: { gte: timeMin, lte: timeMax } },
  });
  for (const local of localGoogleEvents) {
    if (local.googleEventId && !seen.has(local.googleEventId)) {
      await prisma.event.delete({ where: { id: local.id } });
      removed++;
    }
  }

  return { imported, updated, removed };
}
