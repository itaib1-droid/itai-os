import type { NextAuthConfig } from "next-auth";

// Edge-safe half of the auth setup: no Prisma import here. Middleware runs
// on the Edge runtime, which can't load Prisma's Node-only generated client
// — so this config (used only for the `authorized` gate) stays completely
// separate from the full config in `auth.ts` (which has the adapter and
// providers, and runs in Route Handlers / Server Components instead).
export const authConfig = {
  pages: {
    signIn: "/sign-in",
  },
  providers: [],
  callbacks: {
    authorized({ auth }) {
      return Boolean(auth?.user);
    },
  },
} satisfies NextAuthConfig;
