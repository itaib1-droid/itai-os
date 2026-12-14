"use server";

import { revalidatePath } from "next/cache";
import { prisma } from "@/lib/prisma";
import { auth } from "@/auth";
import { createGoogleEvent, deleteGoogleEvent, updateGoogleEvent } from "@/lib/google-calendar";
import { importMoodleIcs, runGoogleSync, syncMoodleFromUrl } from "@/lib/sync";
import { pushApplicationStatus, syncApplicationsFromSheet } from "@/lib/job-tracker";
import { getSignedUrl, removeFile, uploadFile } from "@/lib/storage";
import { type EventCategoryValue } from "@/lib/categorize";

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

export type ImportOutcome =
  | { ok: true; imported: number; updated: number; skipped: number }
  | { ok: false; error: string };

export async function importTauTasks(icsText: string): Promise<ImportOutcome> {
  await requireOwner();
  try {
    const result = await importMoodleIcs(icsText);
    refresh();
    return { ok: true, ...result };
  } catch (err) {
    console.error("Moodle import failed:", err);
    return { ok: false, error: err instanceof Error ? err.message.slice(0, 160) : "Import failed" };
  }
}

/** Pulls the Moodle feed directly, for the "sync now" button. */
export async function syncMoodleNow(): Promise<ImportOutcome> {
  await requireOwner();
  try {
    const result = await syncMoodleFromUrl();
    refresh();
    return { ok: true, ...result };
  } catch (err) {
    console.error("Moodle sync failed:", err);
    return { ok: false, error: err instanceof Error ? err.message.slice(0, 160) : "Sync failed" };
  }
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

// Server Action errors are deliberately masked in production — the browser
// receives an opaque digest, not the real message — so a thrown error surfaced
// to the user as "Minified React error #441" instead of anything useful.
// These sync actions therefore *return* failures as values, which serialize
// intact, so the UI can show the actual reason.
export type SyncOutcome =
  | { ok: true; imported: number; updated: number; removed: number }
  | { ok: false; error: string };

export async function syncGoogleCalendar(): Promise<SyncOutcome> {
  await requireOwner();
  try {
    const result = await runGoogleSync();
    await prisma.syncState.upsert({
      where: { id: "singleton" },
      update: { lastSyncedAt: new Date() },
      create: { id: "singleton" },
    });
    refresh();
    return { ok: true, ...result };
  } catch (err) {
    console.error("Google sync failed:", err);
    const raw = err instanceof Error ? err.message : String(err);
    // Turn Google's raw OAuth failure into something actionable.
    const friendly = /invalid_grant|expired or revoked/i.test(raw)
      ? "Google access expired — sign out and sign in again to reconnect."
      : raw.slice(0, 160);
    return { ok: false, error: friendly };
  }
}

const AUTO_SYNC_INTERVAL_MS = 15 * 60 * 1000;

/**
 * Runs a sync on page load, but only if one hasn't run recently. The scheduled
 * job can only be as frequent as the free tier allows, so this closes the gap:
 * whenever the page is actually open, the data is at most 15 minutes stale.
 * Returns null when the throttle skips it, so the UI can stay quiet.
 */
export async function autoSyncIfStale() {
  await requireOwner();

  const state = await prisma.syncState.findUnique({ where: { id: "singleton" } });
  if (state && Date.now() - state.lastSyncedAt.getTime() < AUTO_SYNC_INTERVAL_MS) {
    return null;
  }

  // Claim the slot before doing the work, so two tabs opening together don't
  // both kick off a full sync.
  await prisma.syncState.upsert({
    where: { id: "singleton" },
    update: { lastSyncedAt: new Date() },
    create: { id: "singleton" },
  });

  const [google, moodle, applications] = await Promise.allSettled([
    runGoogleSync(),
    syncMoodleFromUrl(),
    syncApplicationsFromSheet(),
  ]);
  refresh();

  return {
    google: google.status === "fulfilled" ? google.value : null,
    moodle: moodle.status === "fulfilled" ? moodle.value : null,
    applications: applications.status === "fulfilled" ? applications.value : null,
  };
}

export type TrackerSyncOutcome =
  | {
      ok: true;
      imported: number;
      updated: number;
      skippedManual: number;
      written: number;
      writeError: string | null;
    }
  | { ok: false; error: string };

/** Syncs with the job tracker sheet now, for the chip in the Work section. */
export async function syncJobTracker(): Promise<TrackerSyncOutcome> {
  await requireOwner();
  try {
    const result = await syncApplicationsFromSheet();
    refresh();
    return { ok: true, ...result };
  } catch (err) {
    console.error("Job tracker sync failed:", err);
    const raw = err instanceof Error ? err.message : String(err);
    const friendly = /invalid_grant|expired or revoked/i.test(raw)
      ? "Google access expired — sign out and sign in again to reconnect."
      : raw.slice(0, 160);
    return { ok: false, error: friendly };
  }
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
  // Keep the original applied date when a card moves on (applied → interview →
  // rejected), so it stays filed under the month it was applied in.
  const current = await prisma.application.findUnique({ where: { id }, select: { appliedAt: true } });
  await prisma.application.update({
    where: { id },
    data: { status, appliedAt: status === "target" ? null : (current?.appliedAt ?? new Date()) },
  });

  // Applications that came from the job tracker get their new status written
  // back to the sheet. Best-effort: the change here stands either way, and a
  // write that fails is retried by the next sync.
  try {
    await pushApplicationStatus(id);
  } catch (err) {
    console.error("Writing the status back to the job tracker failed (will retry on sync):", err);
  }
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
