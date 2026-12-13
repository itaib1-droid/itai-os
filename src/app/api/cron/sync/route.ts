import { NextResponse } from "next/server";
import { revalidatePath } from "next/cache";
import { runGoogleSync, syncMoodleFromUrl } from "@/lib/sync";
import { syncApplicationsFromSheet } from "@/lib/job-tracker";

// Scheduled sync. There's no session here, so access is gated by a shared
// secret instead — this route sits outside the middleware's auth matcher and
// would otherwise be world-callable.
export const dynamic = "force-dynamic";
export const maxDuration = 60;

function isAuthorized(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;

  const header = req.headers.get("authorization") ?? "";
  const provided = header.startsWith("Bearer ") ? header.slice(7) : "";

  // Constant-time-ish compare: bail on length first, then OR every byte
  // difference together so the loop can't exit early on the first mismatch.
  if (provided.length !== secret.length) return false;
  let diff = 0;
  for (let i = 0; i < secret.length; i++) diff |= provided.charCodeAt(i) ^ secret.charCodeAt(i);
  return diff === 0;
}

export async function GET(req: Request) {
  if (!isAuthorized(req)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  // Each source is settled independently so one failing provider still lets
  // the other through — a Google outage shouldn't block Moodle deadlines.
  const [google, moodle, applications] = await Promise.allSettled([
    runGoogleSync(),
    syncMoodleFromUrl(),
    syncApplicationsFromSheet(),
  ]);

  const body = {
    ranAt: new Date().toISOString(),
    google:
      google.status === "fulfilled"
        ? google.value
        : { error: google.reason instanceof Error ? google.reason.message : "failed" },
    moodle:
      moodle.status === "fulfilled"
        ? moodle.value
        : { error: moodle.reason instanceof Error ? moodle.reason.message : "failed" },
    applications:
      applications.status === "fulfilled"
        ? applications.value
        : { error: applications.reason instanceof Error ? applications.reason.message : "failed" },
  };

  revalidatePath("/");

  // Report non-OK if *any* source failed, not only if both did. Returning 200
  // on a partial failure let a broken Google token go unnoticed for days while
  // the scheduled job kept reporting success. The sources still run
  // independently above — this only affects how the outcome is reported, so a
  // failing provider is visible instead of silent.
  const failed = [
    google.status === "rejected" ? "google" : null,
    moodle.status === "rejected" ? "moodle" : null,
    applications.status === "rejected" ? "applications" : null,
  ].filter(Boolean);

  return NextResponse.json(
    { ...body, failed },
    { status: failed.length > 0 ? 502 : 200 }
  );
}
