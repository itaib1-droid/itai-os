import { prisma } from "@/lib/prisma";
import { signOut } from "@/auth";
import SiteChrome from "@/components/SiteChrome";
import HeroWave from "@/components/HeroWave";
import Reveal from "@/components/Reveal";
import TaskList from "@/components/TaskList";
import TauSyncControl from "@/components/TauSyncControl";
import GoogleSyncControl from "@/components/GoogleSyncControl";
import AutoSync from "@/components/AutoSync";
import ScheduleGrid from "@/components/ScheduleGrid";
import ProjectGrid from "@/components/ProjectGrid";
import WorkSection from "@/components/WorkSection";
import Apartment from "@/components/Apartment";

export const dynamic = "force-dynamic";

export default async function Home() {
  const [tasks, events, projects, applications, documents] = await Promise.all([
    prisma.task.findMany({ orderBy: { dueAt: "asc" } }),
    prisma.event.findMany({ orderBy: { startsAt: "asc" } }),
    prisma.project.findMany({ orderBy: { touchedAt: "desc" } }),
    prisma.application.findMany({ orderBy: { createdAt: "desc" } }),
    prisma.document.findMany(),
  ]);

  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const weekOut = new Date(startOfToday);
  weekOut.setDate(weekOut.getDate() + 7);

  const openTasks = tasks.filter((t) => !t.done);
  const dueToday = openTasks.filter((t) => {
    if (!t.dueAt) return false;
    return (
      t.dueAt.getFullYear() === now.getFullYear() &&
      t.dueAt.getMonth() === now.getMonth() &&
      t.dueAt.getDate() === now.getDate()
    );
  }).length;
  const eventsThisWeek = events.filter((e) => e.startsAt >= startOfToday && e.startsAt < weekOut).length;
  const applicationsInFlight = applications.filter(
    (a) => a.status === "applied" || a.status === "interview"
  ).length;

  return (
    <>
      <AutoSync />
      <div className="grain" />
      <div className="bgVignette" />
      <SiteChrome />
      <Apartment tasks={tasks} events={events} projects={projects} applications={applications} />

      <main className="main">
        <section className="hero" id="top">
          <HeroWave />
          <div className="heroFade" aria-hidden="true" />
          <div className="heroScrim" aria-hidden="true" />
          <div className="heroCopy">
            <span className="badge">
              <svg viewBox="0 0 24 24" fill="white" aria-hidden="true">
                <path d="M12 2.6C12.55 2.6 12.88 3.15 13.08 4.7c.62 4.7 1.52 5.6 6.22 6.22 1.55.2 2.1.53 2.1 1.08s-.55.88-2.1 1.08c-4.7.62-5.6 1.52-6.22 6.22-.2 1.55-.53 2.1-1.08 2.1s-.88-.55-1.08-2.1c-.62-4.7-1.52-5.6-6.22-6.22C3.15 12.88 2.6 12.55 2.6 12s.55-.88 2.1-1.08c4.7-.62 5.6-1.52 6.22-6.22C11.12 3.15 11.45 2.6 12 2.6Z" />
              </svg>
              Personal Operating System
            </span>

            <h1 className="heroH1">
              One place for classes, life,
              <br />
              and everything <em>you&apos;re building</em>.
            </h1>

            <p className="lede">
              Tasks synced from Tel Aviv University, a weekly schedule synced with Google Calendar,
              side projects, and the job hunt — one calm home for all of it.
            </p>

            <div className="heroActions">
              <a className="btn btnSolid" href="#tasks">
                Start with today
              </a>
              <a className="btn btnGhost" href="#schedule">
                See this week
              </a>
            </div>

            <div className="quickstats">
              <div className="qstat">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
                  <path d="M5 6h14M5 12h14M5 18h9" />
                </svg>
                <span>
                  <b>{openTasks.length}</b> open task{openTasks.length === 1 ? "" : "s"} ·{" "}
                  <b>{dueToday}</b> due today
                </span>
              </div>
              <div className="qstat">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round">
                  <rect x="3.5" y="5" width="17" height="15" rx="2.5" />
                  <path d="M8 3v4M16 3v4M3.5 10h17" />
                </svg>
                <span>
                  <b>{eventsThisWeek}</b> event{eventsThisWeek === 1 ? "" : "s"} this week
                </span>
              </div>
              <div className="qstat">
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.7"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <rect x="3" y="7.5" width="18" height="12" rx="2" />
                  <path d="M8 7.5V6a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v1.5M3 12.5h18" />
                </svg>
                <span>
                  <b>{applicationsInFlight}</b> application{applicationsInFlight === 1 ? "" : "s"} in flight
                </span>
              </div>
            </div>
          </div>
        </section>

        <section className="hub" id="tasks">
          <Reveal>
            <div className="hubIntro">
              <div className="hubEyebrow">01 — Tasks</div>
              <h2 className="hubTitle">
                Nothing slips <em>through</em>.
              </h2>
              <p className="hubSub">
                Synced from TAU Moodle, plus everything personal you add yourself — one sorted list.
              </p>
              <TauSyncControl />
            </div>
          </Reveal>
          <Reveal delayed>
            <TaskList tasks={tasks} />
          </Reveal>
        </section>

        <section className="hub" id="schedule">
          <Reveal>
            <div className="hubIntro">
              <div className="hubEyebrow">02 — Schedule</div>
              <h2 className="hubTitle">
                Your week, <em>at a glance</em>.
              </h2>
              <p className="hubSub">
                Two-way sync with Google Calendar — edit it here or there, it stays in sync automatically.
              </p>
              <GoogleSyncControl />
            </div>
          </Reveal>
          <Reveal delayed>
            <ScheduleGrid events={events} />
          </Reveal>
        </section>

        <section className="hub" id="projects">
          <Reveal>
            <div className="hubIntro">
              <div className="hubEyebrow">03 — Projects</div>
              <h2 className="hubTitle">
                Things you&apos;re <em>building</em>.
              </h2>
              <p className="hubSub">The stuff you start because you want to, not because it&apos;s due.</p>
            </div>
          </Reveal>
          <Reveal delayed>
            <ProjectGrid projects={projects} />
          </Reveal>
        </section>

        <section className="hub" id="work">
          <Reveal>
            <div className="hubIntro">
              <div className="hubEyebrow">04 — Work</div>
              <h2 className="hubTitle">
                The <em>hunt</em>, organized.
              </h2>
              <p className="hubSub">Resume, transcript, and every company you&apos;ve applied to — or still need to.</p>
            </div>
          </Reveal>
          <Reveal delayed>
            <WorkSection applications={applications} documents={documents} />
          </Reveal>
        </section>
      </main>

      <footer className="sitefoot">
        <span>Itai.os — a personal operating system.</span>
        <form
          action={async () => {
            "use server";
            await signOut({ redirectTo: "/sign-in" });
          }}
        >
          <button type="submit" className="btn btnGhost btnSmall">
            Sign out
          </button>
        </form>
      </footer>
    </>
  );
}
