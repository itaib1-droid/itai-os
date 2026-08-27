"use server";

import { revalidatePath } from "next/cache";
import * as ical from "node-ical";
import { prisma } from "@/lib/prisma";
import { auth } from "@/auth";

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

export async function addEvent(formData: FormData) {
  await requireOwner();
  const title = String(formData.get("title") ?? "").trim();
  const startsAtRaw = String(formData.get("startsAt") ?? "");
  const endsAtRaw = String(formData.get("endsAt") ?? "");
  if (!title || !startsAtRaw || !endsAtRaw) return;
  const category = String(formData.get("category") ?? "other") as
    | "lecture"
    | "tutorial"
    | "workout"
    | "meal"
    | "friends"
    | "partner"
    | "other";

  await prisma.event.create({
    data: {
      title,
      category,
      startsAt: new Date(startsAtRaw),
      endsAt: new Date(endsAtRaw),
      source: "manual",
    },
  });
  refresh();
}

export async function deleteEvent(id: string) {
  await requireOwner();
  await prisma.event.delete({ where: { id } });
  refresh();
}

export async function updateEvent(id: string, formData: FormData) {
  await requireOwner();
  const title = String(formData.get("title") ?? "").trim();
  const startsAtRaw = String(formData.get("startsAt") ?? "");
  const endsAtRaw = String(formData.get("endsAt") ?? "");
  if (!title || !startsAtRaw || !endsAtRaw) return;
  const category = String(formData.get("category") ?? "other") as
    | "lecture"
    | "tutorial"
    | "workout"
    | "meal"
    | "friends"
    | "partner"
    | "other";

  await prisma.event.update({
    where: { id },
    data: { title, category, startsAt: new Date(startsAtRaw), endsAt: new Date(endsAtRaw) },
  });
  refresh();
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
