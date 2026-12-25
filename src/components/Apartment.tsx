"use client";

// Turns the home page into a walk through a 3D apartment. The page's sections
// stay the real, editable UI: in 3D mode each one is pinned over its room's
// wall board while the camera stands there. Without WebGL, or with "reduce
// motion" on, nothing here runs and the page stays a normal scrolling page.
import { useEffect, useMemo, useRef, useState } from "react";
import type { Application, Event, Project, Task } from "@/generated/prisma/client";
import { formatDue, groupTasks } from "@/components/TaskList";
import type { Apartment as Scene, AptData } from "@/lib/apartment/scene";

const ROOM_IDS = ["top", "tasks", "schedule", "projects", "work", "overview"];
// Mirrors HOLDS / T_END in scene.ts, so scrolling to a room works before the
// 3D module has loaded.
const T_END = 12.5;
const HOLDS: [number, number][] = [
  [0, 0.4],
  [2.0, 2.9],
  [4.6, 5.5],
  [7.2, 8.1],
  [9.8, 10.6],
  [12.0, 12.5],
];
const holdMid = (i: number) => (HOLDS[i][0] + HOLDS[i][1]) / 2;
const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const lin = (t: number, a: number, b: number) => clamp((t - a) / (b - a));
const ease = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);

function canUse3D() {
  if (typeof window === "undefined") return false;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return false;
  try {
    const c = document.createElement("canvas");
    return Boolean(c.getContext("webgl2") || c.getContext("webgl"));
  } catch {
    return false;
  }
}

function buildData(tasks: Task[], events: Event[], projects: Project[], applications: Application[]): AptData {
  const { today, thisWeek, later, noDate, done } = groupTasks(tasks);
  const toApt = (t: Task) => {
    const d = formatDue(t.dueAt);
    return { title: t.title, course: t.source === "tau" ? t.courseName || "TAU" : null, due: d.label, urgent: d.urgent, done: t.done };
  };
  const now = new Date();
  const sunday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - now.getDay());
  const nextSunday = new Date(sunday);
  nextSunday.setDate(sunday.getDate() + 7);
  const week = events.filter((e) => !e.allDay && e.startsAt >= sunday && e.startsAt < nextSunday);
  const hours = (d: Date) => d.getHours() + d.getMinutes() / 60;
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const weekOut = new Date(startOfToday);
  weekOut.setDate(weekOut.getDate() + 7);
  const sortedApps = [...applications].sort(
    (a, b) => (b.appliedAt ?? b.createdAt).getTime() - (a.appliedAt ?? a.createdAt).getTime()
  );
  return {
    ready: true,
    groups: [
      { name: "Today", tasks: today.map(toApt) },
      { name: "This week", tasks: thisWeek.map(toApt) },
      { name: "Later", tasks: later.map(toApt) },
      { name: "No date", tasks: noDate.map(toApt) },
    ],
    events: week.map((e) => ({
      day: e.startsAt.getDay(),
      start: hours(e.startsAt),
      end: e.endsAt.getDate() === e.startsAt.getDate() ? hours(e.endsAt) : 24,
      title: e.title,
      category: e.category,
    })),
    projects: projects.map((p) => ({ name: p.name, pitch: p.pitch, status: p.status, tags: p.tags })),
    apps: sortedApps.map((a) => ({
      company: a.companyName,
      role: a.role ?? "",
      status: a.status,
      date: a.appliedAt ? a.appliedAt.toLocaleDateString("en", { month: "short", day: "numeric" }) : "",
    })),
    stats: {
      open: tasks.length - done.length,
      today: today.length,
      events: events.filter((e) => e.startsAt >= startOfToday && e.startsAt < weekOut).length,
      flight: applications.filter((a) => a.status === "applied" || a.status === "interview").length,
    },
    month: now.toLocaleString("en", { month: "long", year: "numeric" }),
  };
}

export default function Apartment({
  tasks,
  events,
  projects,
  applications,
}: {
  tasks: Task[];
  events: Event[];
  projects: Project[];
  applications: Application[];
}) {
  const [on, setOn] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const overRef = useRef<HTMLDivElement>(null);
  const hintRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<Scene | null>(null);
  const data = useMemo(() => buildData(tasks, events, projects, applications), [tasks, events, projects, applications]);
  const dataRef = useRef(data);

  // Decide once, on the client, whether to build the apartment.
  useEffect(() => {
    if (!canUse3D()) return;
    document.documentElement.classList.add("apt3d");
    const id = requestAnimationFrame(() => setOn(true));
    return () => {
      cancelAnimationFrame(id);
      document.documentElement.classList.remove("apt3d");
    };
  }, []);

  useEffect(() => {
    dataRef.current = data;
    sceneRef.current?.setData(data);
  }, [data]);

  useEffect(() => {
    if (!on) return;
    let disposed = false;
    let raf = 0;
    const canvas = canvasRef.current;
    if (!canvas) return;

    const scrollToRoom = (i: number, smooth = true) => {
      const max = document.documentElement.scrollHeight - window.innerHeight;
      window.scrollTo({ top: (holdMid(i) / T_END) * max, behavior: smooth ? "smooth" : "auto" });
    };
    // Every in-page link (#tasks, #schedule…) walks to that room instead.
    const onClick = (e: MouseEvent) => {
      const a = (e.target as HTMLElement).closest?.("a[href^='#']");
      if (!a) return;
      const i = ROOM_IDS.indexOf((a.getAttribute("href") ?? "").slice(1));
      if (i < 0) return;
      e.preventDefault();
      scrollToRoom(i);
    };
    document.addEventListener("click", onClick);
    const hashRoom = ROOM_IDS.indexOf(window.location.hash.slice(1));
    if (hashRoom > 0) requestAnimationFrame(() => scrollToRoom(hashRoom, false));

    const sections = ROOM_IDS.map((id) => document.getElementById(id));
    const foot = document.querySelector<HTMLElement>(".sitefoot");
    const css = getComputedStyle(document.documentElement);
    const head = `${css.getPropertyValue("--font-montserrat").trim() || "Montserrat"}, system-ui, sans-serif`;
    const sans = `${css.getPropertyValue("--font-outfit").trim() || "Outfit"}, system-ui, sans-serif`;
    const serif = `${css.getPropertyValue("--font-instrument-serif").trim() || "Georgia"}, Georgia, serif`;

    let target = 0;
    let p = 0;
    const readScroll = () => {
      const max = document.documentElement.scrollHeight - window.innerHeight;
      target = max > 0 ? window.scrollY / max : 0;
    };
    readScroll();
    p = target;
    window.addEventListener("scroll", readScroll, { passive: true });

    let vw = window.innerWidth;
    let vh = window.innerHeight;
    const onResize = () => {
      vw = window.innerWidth;
      vh = window.innerHeight;
      sceneRef.current?.resize(vw, vh);
    };
    window.addEventListener("resize", onResize);

    const show = (el: HTMLElement | null, o: number, transform?: string) => {
      if (!el) return;
      el.style.opacity = String(o);
      el.style.visibility = o < 0.01 ? "hidden" : "visible";
      el.style.pointerEvents = o > 0.6 ? "auto" : "none";
      if (transform !== undefined) el.style.transform = transform;
    };

    let room = -1;
    let last = performance.now();
    const frame = (t: number) => {
      const s = sceneRef.current;
      if (!s || disposed) return;
      const dt = Math.min(0.12, (t - last) / 1000);
      last = t;
      p += (target - p) * (1 - Math.exp(-dt * 7));
      const T = p * T_END;
      s.render(T, t);

      const hk = 1 - lin(T, 0.2, 0.75);
      show(sections[0], hk, `translateY(${(1 - hk) * -30}px)`);
      show(hintRef.current, 1 - lin(T, 0.05, 0.3));
      let cur = 0;
      for (let i = 1; i < 5; i++) {
        const el = sections[i];
        if (!el) continue;
        const [h0, h1] = HOLDS[i];
        const k = ease(lin(T, h0 + 0.08, h0 + 0.32)) * ease(1 - lin(T, h1 - 0.28, h1 - 0.04));
        if (T > h0 - 0.5 && T < h1 + 0.5) cur = i;
        if (k > 0.001) {
          let L: number, Tp: number, W: number, H: number;
          if (vw < 760) {
            L = 10;
            Tp = 70;
            W = vw - 20;
            H = vh - 70 - 16;
          } else {
            const r = s.boardRect(i, vw, vh);
            L = Math.max(16, r.x);
            Tp = Math.max(84, r.y);
            W = Math.min(vw - 16, r.x + r.w) - L;
            H = Math.min(vh - 16, r.y + r.h) - Tp;
            // The schedule needs room to scroll through the day, so its window
            // opens almost full screen instead of matching the wall board.
            if (i === 2) {
              W = Math.min(vw - 32, 1480);
              L = (vw - W) / 2;
              Tp = 84;
              H = vh - 84 - 16;
            }
            // Grow a short or narrow board so the live section stays usable.
            const minH = Math.min(vh - 100, vh * 0.74);
            if (H < minH) {
              Tp = Math.max(84, Math.min(vh - 16 - minH, Tp - (minH - H) / 2));
              H = minH;
            }
            const minW = Math.min(vw - 32, 900);
            if (W < minW) {
              L = Math.max(16, Math.min(vw - 16 - minW, L - (minW - W) / 2));
              W = minW;
            }
          }
          el.style.left = `${L}px`;
          el.style.top = `${Tp}px`;
          el.style.width = `${W}px`;
          el.style.height = `${H}px`;
        }
        show(el, k, `perspective(1200px) rotateY(${(1 - k) * -10}deg) scale(${0.96 + 0.04 * k})`);
      }
      if (T < 1) cur = 0;
      if (T > 11.2) cur = 5;
      if (cur !== room) {
        room = cur;
        window.dispatchEvent(new CustomEvent("apt:room", { detail: ROOM_IDS[cur] === "overview" ? "work" : ROOM_IDS[cur] }));
      }
      const ok = lin(T, 11.7, 12);
      show(overRef.current, ok, `translateX(-50%) translateY(${(1 - ok) * 20}px) scale(${1.08 - 0.08 * ok})`);
      show(foot, ok);
      raf = requestAnimationFrame(frame);
    };

    import("@/lib/apartment/scene").then(({ createApartment }) => {
      if (disposed) return;
      // /apartment.exr is Poly Haven's "Lebombo" interior HDRI (CC0), resized
      // by @pmndrs/assets; it lights the reflections in the apartment.
      // From 760px wide the welcome text is painted on the entrance wall, so
      // the page's own copy steps aside (it stays for screen readers).
      const welcome = vw >= 760;
      const scene = createApartment(canvas, { mobile: Math.min(vw, vh) < 700, head, sans, serif, envUrl: "/apartment.exr", welcome });
      if (welcome) document.documentElement.classList.add("aptWall");
      sceneRef.current = scene;
      scene.resize(vw, vh);
      Promise.all([
        document.fonts.ready,
        document.fonts.load(`400 60px ${serif}`),
        document.fonts.load(`italic 400 60px ${serif}`),
        document.fonts.load(`500 30px ${sans}`),
        document.fonts.load(`300 30px ${sans}`),
      ])
        .catch(() => undefined)
        .then(() => !disposed && scene.setData(dataRef.current));
      scene.setData(dataRef.current);
      last = performance.now();
      raf = requestAnimationFrame(frame);
      document.documentElement.classList.add("aptReady");
    });

    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      document.removeEventListener("click", onClick);
      window.removeEventListener("scroll", readScroll);
      window.removeEventListener("resize", onResize);
      document.documentElement.classList.remove("aptReady", "aptWall");
      sceneRef.current?.dispose();
      sceneRef.current = null;
    };
  }, [on]);

  if (!on) return null;
  return (
    <>
      <div className="aptStage" aria-hidden="true">
        <canvas ref={canvasRef} />
      </div>
      <div className="aptVignette" aria-hidden="true" />
      <div className="aptLoading" aria-hidden="true">
        Unlocking the front door…
      </div>
      <div ref={hintRef} className="aptHint">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
          <path d="M12 5v14M6 13l6 6 6-6" />
        </svg>
        Scroll to walk in
      </div>
      <div ref={overRef} className="aptOver" id="overview">
        <h2>
          Your whole week,
          <br />
          one apartment.
        </h2>
        <p>
          {data.stats.open} open tasks · {data.stats.today} due today · {data.stats.events} events this week ·{" "}
          {data.stats.flight} applications in flight
        </p>
        <a className="btn btnSolid" href="#top">
          Back to the door
        </a>
      </div>
      <div className="aptTrack" aria-hidden="true" />
    </>
  );
}
