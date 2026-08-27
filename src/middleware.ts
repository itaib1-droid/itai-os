import NextAuth from "next-auth";
import { authConfig } from "@/auth.config";

// The whole site is private — this is personal data (tasks, calendar, job
// applications), not just something where only *editing* needs to be locked
// down. Every route redirects to /sign-in unless there's a session. Uses the
// Edge-safe config (see auth.config.ts) — no Prisma import in this file.
export default NextAuth(authConfig).auth;

// api/cron is excluded because the scheduled job has no session to present —
// it authenticates with a shared secret inside the route itself instead.
export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|sign-in|api/auth|api/cron).*)"],
};
