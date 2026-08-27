"use server";

import { revalidatePath } from "next/cache";
import * as ical from "node-ical";
import { prisma } from "@/lib/prisma";
import { auth } from "@/auth";
import {
  createGoogleEvent,
  deleteGoogleEvent,
  listGoogleEvents,
  updateGoogleEvent,
} from "@/lib/google-calendar";

// Every action re-checks the session server-side — the middleware gates
// page navigation, but Server Actions are their own entry point and are
// not covered by it, so each one must assert a session on its own.
async function requireOwner() {
  const session = await auth();
  if (!session?.user) throw new Error("Not signed in");
}

function refresh() {
  revalidatePath("/");
}

// ---- Tasks ----

export async function addTask(formData: FormData) {
  await requireOwner();
  const title = String(formData.get("title") ?? "").trim();
  if (!title) return;
  const source = String(formData.get("source") ?? "personal") as "tau" | "personal";
  const courseName = String(formData.get("courseName") ?? "").trim() || null;
  const dueAtRaw = String(formData.get("dueAt") ?? "");
  const dueAt = dueAtRaw ? new Date(dueAtRaw) : null;

  await prisma.task.create({ data: { title, source, courseName, dueAt } });
  refresh();
}

export async function toggleTask(id: string, done: boolean) {
  await requireOwner();
  await prisma.task.update({ where: { id }, data: { done } });
  refresh();
}

export async function updateTask(id: string, formData: FormData) {
  await requireOwner();
  const title = String(formData.get("title") ?? "").trim();
  if (!title) return;
  const source = String(formData.get("source") ?? "personal") as "tau" | "personal";
  const courseName = String(formData.get("courseName") ?? "").trim() || null;
  const dueAtRaw = String(formData.get("dueAt") ?? "");
  const dueAt = dueAtRaw ? new Date(dueAtRaw) : null;

  await prisma.task.update({ where: { id }, data: { title, source, courseName, dueAt } });
  refresh();
}

export async function deleteTask(id: string) {
  await requireOwner();
  await prisma.task.delete({ where: { id } });
  refresh();
}

// Strips Moodle's leading course-code prefix ("0368217006 - Logic...") down
// to just the course name, when the category string matches that shape.
function cleanCourseName(raw: string): string {
  return raw.replace(/^\s*\d+\s*-\s*/, "").trim() || raw;
}

export async function importTauTasks(icsText: string) {
  await requireOwner();

  const parsed = ical.sync.parseICS(icsText);
  let imported = 0;
  let updated = 0;
  let skipped = 0;

  for (const key of Object.keys(parsed)) {
    const raw = parsed[key];
    if (!raw || raw.type !== "VEVENT") continue;
    // node-ical's CalendarResponse index signature is typed as
    // `CalendarComponent | VCalendar`, which doesn't narrow cleanly on
    // `type === "VEVENT"` — safe to assert since we just checked it above.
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
      update: { title, dueAt: start, courseName },
      create: { title, dueAt: start, courseName, source: "tau", moodleUid: String(uid) },
    });
    if (existing) updated++;
    else imported++;
  }

  refresh();
  return { imported, updated, skipped };
}

// ---- Events ----

type EventCategoryValue =
  | "lecture"
  | "tutorial"
  | "workout"
  | "meal"
  | "friends"
  | "partner"
  | "other";

function readEventForm(formData: FormData) {
  const title = String(formData.get("title") ?? "").trim();
  const startsAtRaw = String(formData.get("startsAt") ?? "");
  const endsAtRaw = String(formData.get("endsAt") ?? "");
  if (!title || !startsAtRaw || !endsAtRaw) return null;
  return {
    title,
    category: String(formData.get("category") ?? "other") as EventCategoryValue,
    startsAt: new Date(startsAtRaw),
    endsAt: new Date(endsAtRaw),
  };
}

// Google pushes are best-effort: a Calendar outage (or the API not being
// enabled yet) must never make the local edit fail or get rolled back. The
// local database stays the source of truth; a later "Sync now" reconciles.
async function tryPushToGoogle<T>(op: () => Promise<T>): Promise<T | null> {
  try {
    return await op();
  } catch (err) {
    console.error("Google Calendar push failed (local change kept):", err);
    return null;
  }
}

export async function addEvent(formData: FormData) {
  await requireOwner();
  const input = readEventForm(formData);
  if (!input) return;

  const googleEventId = await tryPushToGoogle(() => createGoogleEvent(input));

  await prisma.event.create({
    data: { ...input, source: "manual", googleEventId },
  });
  refresh();
}

export async function deleteEvent(id: string) {
  await requireOwner();
  const existing = await prisma.event.findUnique({ where: { id } });
  if (existing?.googleEventId) {
    await tryPushToGoogle(() => deleteGoogleEvent(existing.googleEventId!));
  }
  await prisma.event.delete({ where: { id } });
  refresh();
}

export async function updateEvent(id: string, formData: FormData) {
  await requireOwner();
  const input = readEventForm(formData);
  if (!input) return;

  const existing = await prisma.event.findUnique({ where: { id } });
  let googleEventId = existing?.googleEventId ?? null;

  if (googleEventId) {
    await tryPushToGoogle(() => updateGoogleEvent(googleEventId!, input));
  } else {
    // Locally-created while Google was unreachable — adopt it into Google now.
    googleEventId = await tryPushToGoogle(() => createGoogleEvent(input));
  }

  await prisma.event.update({ where: { id }, data: { ...input, googleEventId } });
  refresh();
}

/**
 * Pulls Google Calendar into the local Event table for a window around today.
 * Deletions on Google are mirrored locally for google-sourced events only, so
 * an event you created here is never silently removed by a pull.
 */
export async function syncGoogleCalendar() {
  await requireOwner();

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
    // All-day events expose `date` rather than `dateTime`; the weekly grid is
    // time-based, so skip them rather than rendering a bogus midnight block.
    const startRaw = g.start?.dateTime;
    const endRaw = g.end?.dateTime;
    if (!g.id || g.status === "cancelled" || !startRaw || !endRaw) continue;

    const startsAt = new Date(startRaw);
    const endsAt = new Date(endRaw);
    if (Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime())) continue;

    seen.add(g.id);
    const title = g.summary?.trim() || "(no title)";
    const existing = await prisma.event.findUnique({ where: { googleEventId: g.id } });

    if (existing) {
      // Keep whatever category was set locally — Google has no equivalent field.
      await prisma.event.update({
        where: { googleEventId: g.id },
        data: { title, startsAt, endsAt },
      });
      updated++;
    } else {
      await prisma.event.create({
        data: { title, startsAt, endsAt, category: "other", source: "google", googleEventId: g.id },
      });
      imported++;
    }
  }

  const staleGoogleEvents = await prisma.event.findMany({
    where: { source: "google", startsAt: { gte: timeMin, lte: timeMax } },
  });
  for (const local of staleGoogleEvents) {
    if (local.googleEventId && !seen.has(local.googleEventId)) {
      await prisma.event.delete({ where: { id: local.id } });
      removed++;
    }
  }

  refresh();
  return { imported, updated, removed };
}

// ---- Projects ----

export async function addProject(formData: FormData) {
  await requireOwner();
  const name = String(formData.get("name") ?? "").trim();
  if (!name) return;
  const pitch = String(formData.get("pitch") ?? "").trim();
  const tagsRaw = String(formData.get("tags") ?? "");
  const tags = tagsRaw
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean);

  await prisma.project.create({ data: { name, pitch, tags } });
  refresh();
}

export async function updateProjectStatus(
  id: string,
  status: "idea" | "building" | "shipped" | "paused"
) {
  await requireOwner();
  await prisma.project.update({ where: { id }, data: { status, touchedAt: new Date() } });
  refresh();
}

export async function deleteProject(id: string) {
  await requireOwner();
  await prisma.project.delete({ where: { id } });
  refresh();
}

export async function updateProject(id: string, formData: FormData) {
  await requireOwner();
  const name = String(formData.get("name") ?? "").trim();
  if (!name) return;
  const pitch = String(formData.get("pitch") ?? "").trim();
  const tagsRaw = String(formData.get("tags") ?? "");
  const tags = tagsRaw
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean);

  await prisma.project.update({ where: { id }, data: { name, pitch, tags, touchedAt: new Date() } });
  refresh();
}

// ---- Applications ----

export async function addApplication(formData: FormData) {
  await requireOwner();
  const companyName = String(formData.get("companyName") ?? "").trim();
  if (!companyName) return;
  const role = String(formData.get("role") ?? "").trim() || null;
  const status = String(formData.get("status") ?? "target") as
    | "target"
    | "applied"
    | "interview"
    | "offer"
    | "rejected";

  await prisma.application.create({
    data: {
      companyName,
      role,
      status,
      appliedAt: status === "target" ? null : new Date(),
    },
  });
  refresh();
}

export async function updateApplicationStatus(
  id: string,
  status: "target" | "applied" | "interview" | "offer" | "rejected"
) {
  await requireOwner();
  await prisma.application.update({
    where: { id },
    data: { status, appliedAt: status === "target" ? null : new Date() },
  });
  refresh();
}

export async function deleteApplication(id: string) {
  await requireOwner();
  await prisma.application.delete({ where: { id } });
  refresh();
}

export async function updateApplication(id: string, formData: FormData) {
  await requireOwner();
  const companyName = String(formData.get("companyName") ?? "").trim();
  if (!companyName) return;
  const role = String(formData.get("role") ?? "").trim() || null;
  const notes = String(formData.get("notes") ?? "").trim() || null;

  await prisma.application.update({ where: { id }, data: { companyName, role, notes } });
  refresh();
}

// ---- Documents (resume / transcript — stored as a link for now; real file
// upload via Supabase Storage can replace this once that's wired up) ----

export async function setDocumentUrl(kind: "resume" | "transcript", formData: FormData) {
  await requireOwner();
  const fileUrl = String(formData.get("fileUrl") ?? "").trim();
  if (!fileUrl) return;
  await prisma.document.upsert({
    where: { kind },
    update: { fileUrl },
    create: { kind, fileUrl },
  });
  refresh();
}
