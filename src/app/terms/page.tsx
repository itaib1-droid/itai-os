import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Terms of Service — Itai.os",
  description: "Terms for Itai.os.",
};

export default function TermsPage() {
  return (
    <main className="legalPage">
      <h1>Terms of Service</h1>
      <p className="legalMeta">Last updated: 11 September 2026</p>

      <h2>Scope</h2>
      <p>
        Itai.os is a personal project built and used by one person, Itai Ben Shahar. It is not
        offered as a service to anyone else, accounts cannot be created, and sign-in is restricted to
        a single owner account.
      </p>

      <h2>Access</h2>
      <p>
        Only the owner may sign in. Any other Google account is rejected at sign-in. There is no
        public content and no shared access.
      </p>

      <h2>No warranty</h2>
      <p>
        The app is provided as-is, with no guarantee of availability or accuracy. It depends on
        third-party services — Google Calendar, Moodle, Supabase, and Vercel — any of which may be
        unavailable at times. It should not be relied on as the only record of anything important.
      </p>

      <h2>Changes</h2>
      <p>
        The app changes often, and features may be added or removed at any time without notice.
      </p>

      <h2>Contact</h2>
      <p>itaiben001@gmail.com</p>

      <p className="legalBack">
        <Link href="/">← Back to Itai.os</Link>
      </p>
    </main>
  );
}
