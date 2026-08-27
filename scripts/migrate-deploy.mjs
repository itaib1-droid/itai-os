// Runs `prisma migrate deploy` with DATABASE_URL swapped to DIRECT_URL for
// just this process. Supabase's transaction-mode pooler (what DATABASE_URL
// normally points at, for the app's runtime queries) doesn't support the
// statements migrations use — DIRECT_URL (session-mode pooler) does.
import "dotenv/config";
import { spawnSync } from "node:child_process";

if (!process.env.DIRECT_URL) {
  console.error("DIRECT_URL is not set (check .env) — can't run migrations.");
  process.exit(1);
}

const result = spawnSync("npx", ["prisma", "migrate", "deploy"], {
  stdio: "inherit",
  env: { ...process.env, DATABASE_URL: process.env.DIRECT_URL },
});

process.exit(result.status ?? 1);
