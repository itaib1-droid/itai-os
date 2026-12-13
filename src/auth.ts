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
  // Google Sheets, for the two-way sync with the job-hunt tracker sheet
  // (src/lib/job-tracker.ts): it reads every job and writes back the status
  // set here. Changing a scope means signing in once more, so Google issues a
  // token that carries it.
  "https://www.googleapis.com/auth/spreadsheets",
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
    async signIn({ user, account }) {
      if (user.email !== process.env.OWNER_EMAIL) return false;

      // Auth.js writes OAuth tokens through the adapter's linkAccount, which
      // only runs the first time an account is linked. On every later sign-in
      // the fresh tokens are discarded and the stored ones kept — so once a
      // refresh token expired, signing in again could never repair it. Persist
      // them explicitly here instead.
      if (account?.provider === "google" && account.providerAccountId) {
        await prisma.account.updateMany({
          where: { provider: "google", providerAccountId: account.providerAccountId },
          data: {
            // Google only returns a refresh token when it re-prompts for
            // consent, so keep the existing one if this sign-in didn't carry one.
            ...(account.refresh_token ? { refresh_token: account.refresh_token } : {}),
            access_token: account.access_token,
            expires_at: typeof account.expires_at === "number" ? account.expires_at : null,
            scope: account.scope,
            id_token: account.id_token,
            token_type: account.token_type,
          },
        });
      }
      return true;
    },
  },
});
