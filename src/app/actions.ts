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
import { getSignedUrl, removeFile, uploadFile } from "@/lib/storage";
import { categorizeFromTitle, type EventCategoryValue } from "@/lib/categorize";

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

  // Recurring course events arrive as many separate rows sharing one title, so
  // fixing the category one occurrence at a time would be unusable. Matching is
  // on the *original* title, since the edit may also have renamed this one.
  // Only the category is propagated — never times, which differ per occurrence.
  if (formData.get("applyToAll") === "on" && existing) {
    await prisma.event.updateMany({
      where: { title: existing.title, id: { not: id } },
      data: { category: input.category },
    });
  }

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
    if (!g.id || g.status === "cancelled") continue;

    // Timed events carry `dateTime`; all-day events carry a plain `date`
    // instead. Both are imported — all-day ones render in their own row above
    // the hour grid rather than being forced into a midnight slot.
    const allDay = !g.start?.dateTime;
    const startRaw = g.start?.dateTime ?? g.start?.date;
    const endRaw = g.end?.dateTime ?? g.end?.date;
    if (!startRaw || !endRaw) continue;

    // A date-only value parses as UTC midnight, which can land on the previous
    // day in a positive-offset timezone — build it as a local date instead.
    const toDate = (raw: string) => {
      if (!allDay) return new Date(raw);
      const [y, m, d] = raw.split("-").map(Number);
      return new Date(y, (m ?? 1) - 1, d ?? 1);
    };

    const startsAt = toDate(startRaw);
    let endsAt = toDate(endRaw);
    if (Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime())) continue;
    // Google's all-day end date is exclusive; step back so a one-day event
    // doesn't appear to span into the next day.
    if (allDay) endsAt = new Date(endsAt.getTime() - 1);

    seen.add(g.id);
    const title = g.summary?.trim() || "(no title)";
    const existing = await prisma.event.findUnique({ where: { googleEventId: g.id } });

    if (existing) {
      // Keep whatever category was set locally — Google has no equivalent field.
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
          // Google has no category field, so infer one from the title. Only
          // on create — a category set by hand here must survive later syncs.
          category: categorizeFromTitle(title),
          source: "google",
          googleEventId: g.id,
        },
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

// ---- Documents ----
//
// Two flavours, both represented by the same row shape:
//   • an uploaded file living in private Supabase Storage (storagePath set)
//   • an external link the user pasted (fileUrl set, storagePath null)
//
// resume/transcript are singletons (applicationId null); job_description rows
// are scoped to one application. The singleton rule is enforced here rather
// than by a DB constraint, since it only applies to the null-application rows.

type DocKind = "resume" | "transcript" | "job_description";

async function findExistingDoc(kind: DocKind, applicationId: string | null) {
  return prisma.document.findFirst({
    where: { kind, applicationId },
    orderBy: { updatedAt: "desc" },
  });
}

/** Replaces whatever document currently occupies this slot. */
async function replaceDoc(
  kind: DocKind,
  applicationId: string | null,
  data: { fileUrl: string; fileName: string | null; storagePath: string | null }
) {
  const existing = await findExistingDoc(kind, applicationId);

  if (existing) {
    // Drop the old blob so the bucket doesn't accumulate orphans.
    if (existing.storagePath && existing.storagePath !== data.storagePath) {
      await removeFile(existing.storagePath);
    }
    await prisma.document.update({ where: { id: existing.id }, data });
  } else {
    await prisma.document.create({ data: { kind, applicationId, ...data } });
  }
}

export async function setDocumentUrl(kind: DocKind, formData: FormData) {
  await requireOwner();
  const fileUrl = String(formData.get("fileUrl") ?? "").trim();
  const applicationId = String(formData.get("applicationId") ?? "") || null;
  if (!fileUrl) return;

  await replaceDoc(kind, applicationId, { fileUrl, fileName: null, storagePath: null });
  refresh();
}

export async function uploadDocument(formData: FormData) {
  await requireOwner();

  const kind = String(formData.get("kind") ?? "") as DocKind;
  if (!["resume", "transcript", "job_description"].includes(kind)) {
    throw new Error("Unknown document type");
  }
  const applicationId = String(formData.get("applicationId") ?? "") || null;

  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) throw new Error("No file selected");
  if (file.size > 20 * 1024 * 1024) throw new Error("File is larger than 20MB");

  const prefix = applicationId ? `applications/${applicationId}` : kind;
  const { storagePath, fileName } = await uploadFile(prefix, file);

  await replaceDoc(kind, applicationId, { fileUrl: "", fileName, storagePath });
  refresh();
}

export async function deleteDocument(id: string) {
  await requireOwner();
  const doc = await prisma.document.findUnique({ where: { id } });
  if (!doc) return;
  if (doc.storagePath) await removeFile(doc.storagePath);
  await prisma.document.delete({ where: { id } });
  refresh();
}

/**
 * Mints a short-lived signed URL on demand. Signed URLs expire, so they're
 * generated at click time rather than baked into the rendered page.
 */
export async function getDocumentUrl(id: string): Promise<string | null> {
  await requireOwner();
  const doc = await prisma.document.findUnique({ where: { id } });
  if (!doc) return null;
  if (doc.storagePath) return getSignedUrl(doc.storagePath);
  return doc.fileUrl || null;
}
