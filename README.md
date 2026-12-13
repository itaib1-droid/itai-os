# Itai.os

A personal command center that I built for my own life as a computer
science student: tasks, my weekly schedule, side projects and job
applications in one place, behind a Google sign-in that only lets in a single
owner account.

Stack: Next.js (App Router) · TypeScript · Prisma + Postgres (Supabase) ·
Auth.js (Google) · Supabase Storage · Vercel.

## What it does

- **Tasks** with due dates, including course deadlines imported from the
  university's Moodle calendar (`.ics` upload or a private feed URL).
- **Weekly schedule** with two-way Google Calendar sync: events created or
  edited here are written back to Google, and changes in Google flow in. The
  app syncs on load and on a timer while the tab is open.
- **Automatic categories** for calendar events (lecture, tutorial, exam and
  so on), matched from Hebrew and English event titles. Changing one event's
  category can apply to every event with the same title.
- **Projects and job applications** trackers with status changes. Job
  applications sync both ways with my job-hunt tracker (a Google Sheet): every
  job scored 7 or higher, and every job I've applied to, shows up here, and a
  status changed on either side shows up on the other.
- **Documents** (such as a CV) uploaded to a private storage bucket and opened
  through short-lived signed URLs.

## How it's built

- **Single-owner auth.** Auth.js with Google; any account other than
  `OWNER_EMAIL` is rejected at sign-in. The Google refresh token is stored on
  the Auth.js `Account` row, so calendar sync needs no second consent screen.
- **Two trust paths into one sync core.** `src/lib/sync.ts` has no session
  check of its own; the signed-in UI calls it through server actions that
  check the session, and the scheduled job calls it through an API route that
  checks a shared secret (`CRON_SECRET`).
- **Database locked down.** Tables are closed to the Supabase Data API, so the
  only way in is through the app's server code.
- **Serverless-friendly Prisma.** A pooled connection for the app at runtime
  and a direct one for migrations; the Vercel function is pinned to the same
  region as the database.

## Setup checklist

It needs three accounts of your own before it runs for real.

### 1. Supabase (database)

1. Sign up at [supabase.com](https://supabase.com) (free tier) and create a new project.
2. Click the green **Connect** button on the project dashboard → ORMs / Prisma tab.
   It shows two connection strings — copy both into `.env`:
   - `DATABASE_URL` — transaction-mode pooler (port 6543, `?pgbouncer=true`) —
     what the app itself uses at runtime, serverless-friendly.
   - `DIRECT_URL` — session-mode pooler (port 5432) — used to run migrations
     (the transaction pooler doesn't support the statements those need; see
     "Local development" below for the exact command).
3. Fill in your real database password in both (Project Settings → Database
   → "Reset database password" if you don't remember it).

### 2. Google Cloud (sign-in + Calendar sync)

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
npm run migrate:deploy   # applies the schema to your Supabase database
npm run dev
```

Then open `http://localhost:3000` — you'll be redirected to sign in with
Google, and only `OWNER_EMAIL` will be let through.

### Optional settings

- `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` turn on document uploads
  (a private Storage bucket named `documents`). Server-side only; never expose
  the service-role key to the browser.
- `MOODLE_ICS_URL` is your private Moodle calendar export link, for automatic
  deadline imports. Without it you can still upload an `.ics` file by hand.
- `JOB_TRACKER_SHEET_ID` (and optionally `JOB_TRACKER_SHEET_RANGE`,
  `JOB_TRACKER_MIN_SCORE`, `JOB_TRACKER_TIMEZONE`) turns on the two-way sync
  with the job tracker sheet. It uses the signed-in Google account, which
  needs the Google Sheets API enabled in the Google Cloud project and the
  `spreadsheets` scope (requested at sign-in). Only the status column and the
  "הגשתי DD/MM" note are ever written to the sheet, and applications added by
  hand on the site are never changed by it.
- `CRON_SECRET` protects `/api/cron/sync`. `.github/workflows/sync.yml` calls
  it with `CRON_SECRET` and `SYNC_URL` repo secrets; the schedule is currently
  off and the workflow runs only by hand.

## Database schema

See `prisma/schema.prisma`. Six app models (`Task`, `Event`, `Project`,
`Application`, `Document`, `SyncState`) plus the standard Auth.js adapter tables
(`User`, `Account`, `Session`, `VerificationToken`) — the `Account` row is
where the Google refresh token lands for Calendar sync. `SyncState` records
when each sync last ran, which the app uses to throttle automatic syncs.
