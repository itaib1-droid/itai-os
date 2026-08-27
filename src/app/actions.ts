"use server";

import { revalidatePath } from "next/cache";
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

export async function deleteTask(id: string) {
  await requireOwner();
  await prisma.task.delete({ where: { id } });
  refresh();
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
