import NextAuth from "next-auth";
import { authConfig } from "@/auth.config";

// The whole site is private — this is personal data (tasks, calendar, job
// applications), not just something where only *editing* needs to be locked
// down. Every route redirects to /sign-in unless there's a session. Uses the
// Edge-safe config (see auth.config.ts) — no Prisma import in this file.
export default NextAuth(authConfig).auth;

// api/cron is excluded because the scheduled job has no session to present —
// it authenticates with a shared secret inside the route itself instead.
// privacy and terms must be publicly readable: Google's OAuth consent screen
// fetches them while reviewing the app, and would see the sign-in redirect
// instead. They contain no personal data, only policy text.
export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|sign-in|privacy|terms|api/auth|api/cron).*)",
  ],
};
