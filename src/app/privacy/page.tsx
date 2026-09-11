import type { Metadata } from "next";
import Link from "next/link";

export const metadata: Metadata = {
  title: "Privacy Policy — Itai.os",
  description: "How Itai.os handles data.",
};

// Public page: Google's OAuth consent screen requires a reachable privacy
// policy before an app can be published, and it must be readable without
// signing in — so this route is excluded from the auth middleware.
export default function PrivacyPage() {
  return (
    <main className="legalPage">
      <h1>Privacy Policy</h1>
      <p className="legalMeta">Last updated: 11 September 2026</p>

      <h2>What this is</h2>
      <p>
        Itai.os is a personal dashboard built and used by one person, Itai Ben Shahar. It is not a
        product offered to other people, and it has no other users. This policy describes how it
        handles that one person&apos;s data.
      </p>

      <h2>What it accesses</h2>
      <p>With your permission through Google sign-in, the app accesses:</p>
      <ul>
        <li>
          <strong>Your basic Google profile</strong> (name, email address) — used only to confirm
          that the person signing in is the account owner. Nobody else can sign in.
        </li>
        <li>
          <strong>Your Google Calendar</strong> — read to display your schedule, and written to when
          you add, edit, or delete an event in the app.
        </li>
      </ul>
      <p>
        It also reads a private calendar feed from Moodle to import university deadlines, and stores
        tasks, projects, job applications, and files that you enter yourself.
      </p>

      <h2>Where it is stored</h2>
      <p>
        Data is stored in a private Postgres database and a private file store, both hosted on
        Supabase, and the app runs on Vercel. Uploaded files are never publicly readable; they are
        served only through short-lived links generated on request.
      </p>

      <h2>What it is not used for</h2>
      <p>
        Your data is not sold, shared, or transferred to anyone. It is not used for advertising or
        analytics, and it is not used to train any model. No third party is given access to it.
      </p>

      <h2>Deleting your data</h2>
      <p>
        You can delete any task, event, project, application, or file from within the app at any
        time. Revoking the app&apos;s access at{" "}
        <a href="https://myaccount.google.com/permissions" target="_blank" rel="noreferrer">
          your Google account permissions
        </a>{" "}
        immediately stops all calendar access.
      </p>

      <h2>Contact</h2>
      <p>itaiben001@gmail.com</p>

      <p className="legalBack">
        <Link href="/">← Back to Itai.os</Link>
      </p>
    </main>
  );
}
