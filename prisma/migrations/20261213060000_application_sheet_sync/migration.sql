-- Job tracker sheet sync: link to the posting, the sheet row's stable key and
-- the status the sheet last reported. All nullable, so existing hand-added
-- applications are unaffected.
--
-- Written with IF NOT EXISTS so it is safe to run twice: once by pasting it
-- into the Supabase SQL editor, and again later through `prisma migrate
-- deploy`, which then only records it as applied.
ALTER TABLE "Application" ADD COLUMN IF NOT EXISTS "jobUrl" TEXT;
ALTER TABLE "Application" ADD COLUMN IF NOT EXISTS "sheetKey" TEXT;
ALTER TABLE "Application" ADD COLUMN IF NOT EXISTS "sheetStatus" TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS "Application_sheetKey_key" ON "Application"("sheetKey");
