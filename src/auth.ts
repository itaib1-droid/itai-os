import NextAuth from "next-auth";
import Google from "next-auth/providers/google";
import { PrismaAdapter } from "@auth/prisma-adapter";
import { prisma } from "@/lib/prisma";
import { authConfig } from "@/auth.config";

// Requesting the Calendar scope during this same sign-in (rather than a
// second consent flow later) means the refresh token the Prisma adapter
// persists to the Account row is already usable by the Phase 2 sync job.
// Session strategy is JWT (not "database") specifically so the *middleware*
// half of this config (auth.config.ts) never has to query Postgres to
// validate a session — only this full config, which runs in Node-only
// contexts (Route Handlers, Server Components/Actions), touches Prisma.
const GOOGLE_SCOPES = [
  "openid",
  "email",
  "profile",
  "https://www.googleapis.com/auth/calendar",
].join(" ");

export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  adapter: PrismaAdapter(prisma),
  session: { strategy: "jwt" },
  providers: [
    Google({
      authorization: {
        params: {
          scope: GOOGLE_SCOPES,
          access_type: "offline",
          prompt: "consent",
        },
      },
    }),
  ],
  callbacks: {
    ...authConfig.callbacks,
    // This is the entire access-control model: the app has exactly one
    // legitimate user, identified by email. Anyone else's Google account
    // is rejected at sign-in, before a session is ever created.
    async signIn({ user }) {
      return user.email === process.env.OWNER_EMAIL;
    },
  },
});
