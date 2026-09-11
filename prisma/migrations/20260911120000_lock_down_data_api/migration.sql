-- Lock the tables against Supabase's Data API (PostgREST).
--
-- Supabase exposes every table in `public` over HTTPS to the `anon` and
-- `authenticated` roles, and the anon key is public by design. With RLS off
-- and full grants, anyone holding that key could read or delete everything —
-- including Account, which stores the Google OAuth refresh token.
--
-- This app never uses the Data API: it talks to Postgres directly through
-- Prisma as the `postgres` role, which has rolbypassrls, so enabling RLS
-- costs it nothing. No policies are created deliberately — with RLS on and no
-- policy, the default is deny, which is exactly what those roles should get.

ALTER TABLE "User" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Account" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Session" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "VerificationToken" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Task" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Event" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Project" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Application" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "Document" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "SyncState" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "_prisma_migrations" ENABLE ROW LEVEL SECURITY;

-- Belt and braces: remove the grants as well, so the tables are unreachable
-- for those roles even if RLS were ever switched off again.
REVOKE ALL ON ALL TABLES IN SCHEMA "public" FROM anon, authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA "public" FROM anon, authenticated;
REVOKE ALL ON SCHEMA "public" FROM anon, authenticated;

-- And stop future tables from inheriting those grants automatically.
ALTER DEFAULT PRIVILEGES IN SCHEMA "public" REVOKE ALL ON TABLES FROM anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA "public" REVOKE ALL ON SEQUENCES FROM anon, authenticated;
