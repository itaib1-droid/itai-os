# Itai.os

A personal command-center: tasks, weekly schedule, side projects, and the job
hunt, gated behind Google sign-in restricted to one owner account.

Stack: Next.js (App Router) · Prisma + Postgres (Supabase) · Auth.js (Google) · Vercel.

## Status

**Phase 1** (this checkout): full CRUD for all four sections, working against
a real database, behind a real login. Google Calendar and TAU sync are not
wired up yet — those are Phase 2 and Phase 3 (see `/Users/itaibs7/.claude/plans/luminous-booping-blum.md`
for the full plan and why they're sequenced this way).

## Setup checklist

Three things need your own accounts before this runs for real — I can't create
these for you.

### 1. Supabase (database)

1. Sign up at [supabase.com](https://supabase.com) (free tier) and create a new project.
2. Project Settings → Database → Connection string → copy the **URI** under
   "Session pooler" mode (this works from serverless/Vercel; the direct
   connection string doesn't, on the free tier).
3. Paste it into `.env` as `DATABASE_URL`.

### 2. Google Cloud (sign-in + future Calendar sync)

1. Go to [console.cloud.google.com](https://console.cloud.google.com), create a project.
2. APIs & Services → OAuth consent screen → External → fill in the minimum
   (app name, your email) → Save. You'll be the only test user, so it can
   stay in "Testing" mode indefinitely.
3. APIs & Services → Credentials → Create Credentials → OAuth client ID →
   Web application.
   - Authorized redirect URI: `http://localhost:3000/api/auth/callback/google`
     (add the Vercel production URL's equivalent once deployed).
4. Copy the Client ID and Client Secret into `.env` as `AUTH_GOOGLE_ID` /
   `AUTH_GOOGLE_SECRET`.
5. Set `OWNER_EMAIL` in `.env` to the exact Google account you'll sign in
   with — anyone else is rejected at the sign-in step.

### 3. Vercel (hosting)

1. Sign up at [vercel.com](https://vercel.com) with your GitHub account (one click).
2. Import this repo once it's pushed to GitHub.
3. Add the same environment variables from `.env` in the Vercel project
   settings (Environment Variables) before the first deploy.

## Local development

```bash
npm install
npx prisma migrate dev   # applies the schema to your Supabase database
npm run dev
```

Then open `http://localhost:3000` — you'll be redirected to sign in with
Google, and only `OWNER_EMAIL` will be let through.

## Database schema

See `prisma/schema.prisma`. Five app models (`Task`, `Event`, `Project`,
`Application`, `Document`) plus the standard Auth.js adapter tables
(`User`, `Account`, `Session`, `VerificationToken`) — the `Account` row is
where the Google refresh token lands, ready for Phase 2's Calendar sync to
read directly.
