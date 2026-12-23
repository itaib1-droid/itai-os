// The 3D apartment behind the home page: five colorful rooms you walk through
// as you scroll. Each wall board shows a picture of the room's live data; when
// the camera stops at a board, the page lays the real, clickable section over
// it (see Apartment.tsx). Plain three.js, no React, so it can be loaded lazily.
import * as THREE from "three";

export type AptTask = { title: string; course: string | null; due: string; urgent: boolean; done: boolean };
export type AptEvent = { day: number; start: number; end: number; title: string; category: string };
export type AptProject = { name: string; pitch: string; status: "idea" | "building" | "shipped" | "paused"; tags: string[] };
export type AptApp = { company: string; role: string; status: "target" | "applied" | "interview" | "offer" | "rejected"; date: string };
export type AptData = {
  groups: { name: string; tasks: AptTask[] }[];
  events: AptEvent[];
  projects: AptProject[];
  apps: AptApp[];
  stats: { open: number; today: number; events: number; flight: number };
  month: string;
  ready: boolean;
};

export const T_END = 12.5;
// Reel-time windows where the camera stands still: entrance, tasks, schedule,
// projects, work, overview.
export const HOLDS: [number, number][] = [
  [0, 0.4],
  [2.0, 2.9],
  [4.6, 5.5],
  [7.2, 8.1],
  [9.8, 10.6],
  [12.0, 12.5],
];

export const CATEGORY_COLORS: Record<string, string> = {
  lecture: "#6fa0f0",
  tutorial: "#3cc4b4",
  exam: "#ff6b6b",
  study: "#a382ff",
  workout: "#5fd47f",
  meal: "#ffc94d",
  friends: "#f07ad8",
  partner: "#ff9a5c",
  personal: "#5cc0ff",
  other: "#d9c3b0",
};
const PROJECT_STATUS: Record<AptProject["status"], [string, string, string]> = {
  idea: ["Idea", "#d9c3b0", "rgba(255,235,215,.1)"],
  building: ["Building", "#E8B48A", "rgba(232,180,138,.18)"],
  shipped: ["Shipped", "#5fd47f", "rgba(95,212,127,.16)"],
  paused: ["Paused", "#ffc94d", "rgba(255,201,77,.14)"],
};
const WORK_COLUMNS: [string, (a: AptApp) => boolean][] = [
  ["In process", (a) => a.status === "interview" || a.status === "offer"],
  ["Applied", (a) => a.status === "applied"],
  ["Not applied yet", (a) => a.status === "target"],
  ["Rejected", (a) => a.status === "rejected"],
];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const H0 = 8;
const H1 = 22;

const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const lin = (t: number, a: number, b: number) => clamp((t - a) / (b - a));

type Ctx = CanvasRenderingContext2D;
type Key = { t: number; v: number[]; h: boolean };

export type Apartment = {
  setData: (d: AptData) => void;
  resize: (w: number, h: number) => void;
  render: (T: number, nowMs: number) => { y: number };
  boardRect: (room: number, vw: number, vh: number) => { x: number; y: number; w: number; h: number };
  dispose: () => void;
};

export function createApartment(
  canvas: HTMLCanvasElement,
  opts: { mobile: boolean; head: string; sans: string }
): Apartment {
  const { mobile } = opts;
  const HEAD = opts.head;
  const SANS = opts.sans;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, mobile ? 1.5 : 1.75));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#150B04");
  const camera = new THREE.PerspectiveCamera(52, 1, 0.1, 400);
  const TS = mobile ? 0.75 : 1;
  const ANI = renderer.capabilities.getMaxAnisotropy();
  const disposables: { dispose: () => void }[] = [];
  let data: AptData | null = null;

  /* ---------- canvas helpers ---------- */
  function cv(w: number, h: number): [HTMLCanvasElement, Ctx] {
    const c = document.createElement("canvas");
    c.width = Math.round(w * TS);
    c.height = Math.round(h * TS);
    const x = c.getContext("2d") as Ctx;
    x.setTransform(TS, 0, 0, TS, 0, 0);
    return [c, x];
  }
  function rr(x: Ctx, X: number, Y: number, w: number, h: number, r: number) {
    x.beginPath();
    x.moveTo(X + r, Y);
    x.arcTo(X + w, Y, X + w, Y + h, r);
    x.arcTo(X + w, Y + h, X, Y + h, r);
    x.arcTo(X, Y + h, X, Y, r);
    x.arcTo(X, Y, X + w, Y, r);
    x.closePath();
  }
  function wrap(x: Ctx, s: string, max: number) {
    const out: string[] = [];
    let l = "";
    for (const k of s.split(" ")) {
      const t = l ? l + " " + k : k;
      if (x.measureText(t).width > max && l) {
        out.push(l);
        l = k;
      } else l = t;
    }
    if (l) out.push(l);
    return out;
  }
  function clip(x: Ctx, s: string, max: number) {
    if (x.measureText(s).width <= max) return s;
    let t = s;
    while (t.length > 1 && x.measureText(t + "…").width > max) t = t.slice(0, -1);
    return t + "…";
  }
  function tex(c: HTMLCanvasElement) {
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = ANI;
    disposables.push(t);
    return t;
  }
  function head(x: Ctx, W: number, title: string, sub: string, right: string) {
    const g = x.createLinearGradient(0, 0, W, W * 0.6);
    g.addColorStop(0, "#2c170a");
    g.addColorStop(1, "#140a04");
    x.fillStyle = g;
    x.fillRect(0, 0, W, 4000);
    x.fillStyle = "#fff";
    x.font = `800 84px ${HEAD}`;
    x.textBaseline = "alphabetic";
    x.fillText(title.toUpperCase(), 70, 140);
    const tw = x.measureText(title.toUpperCase()).width;
    x.font = `500 36px ${SANS}`;
    x.fillStyle = "#E8B48A";
    x.fillText(sub, 100 + tw, 136);
    if (right) {
      x.fillStyle = "#cdb39d";
      x.textAlign = "right";
      x.fillText(right, W - 70, 136);
      x.textAlign = "left";
    }
  }

  /* ---------- board drawings, from the same data as the live sections ---------- */
  function drawSkel(x: Ctx, W: number, H: number) {
    x.fillStyle = "#1c1009";
    x.fillRect(0, 0, W, H);
    x.fillStyle = "#33200f";
    rr(x, 70, 70, 520, 80, 16);
    x.fill();
    const cw = (W - 140 - 3 * 36) / 4;
    for (let i = 0; i < 4; i++) {
      const X = 70 + i * (cw + 36);
      rr(x, X, 200, cw * 0.5, 30, 10);
      x.fill();
      for (let k = 0; k < 3 && 255 + k * 184 + 150 < H; k++) {
        rr(x, X, 255 + k * 184, cw, 150, 18);
        x.fill();
      }
    }
  }
  function drawTasks(x: Ctx, W: number, H: number, d: AptData) {
    head(x, W, "Tasks", "Nothing slips through.", `${d.stats.open} open · ${d.stats.today} due today`);
    const cw = (W - 140 - 3 * 36) / 4;
    d.groups.slice(0, 4).forEach((g, i) => {
      const X = 70 + i * (cw + 36);
      let Y = 215;
      x.font = `600 30px ${SANS}`;
      x.fillStyle = "#dcc6b4";
      x.fillText(`${g.name}  ${g.tasks.length}`, X, Y);
      Y += 24;
      for (const t of g.tasks) {
        if (Y + 170 > H - 20) {
          x.fillStyle = "#cdb39d";
          x.font = `500 26px ${SANS}`;
          x.fillText("and more…", X, Y + 30);
          break;
        }
        x.fillStyle = t.course ? "#22304a" : "#3a2416";
        rr(x, X, Y, cw, 170, 18);
        x.fill();
        x.strokeStyle = "rgba(255,255,255,.65)";
        x.lineWidth = 3;
        x.beginPath();
        x.arc(X + 38, Y + 44, 14, 0, 7);
        x.stroke();
        x.fillStyle = "#fff";
        x.font = `500 31px ${SANS}`;
        wrap(x, t.title, cw - 96)
          .slice(0, 2)
          .forEach((l, k) => x.fillText(clip(x, l, cw - 96), X + 72, Y + 56 + k * 38));
        x.font = `500 25px ${SANS}`;
        const tag = clip(x, t.course || "Personal", cw * 0.45);
        x.fillStyle = t.course ? "#8db6ff" : "#cdb39d";
        x.fillText(tag, X + 72, Y + 146);
        const tw = x.measureText(tag + "  ·  ").width;
        x.fillStyle = t.urgent ? "#ff8a7a" : "#bfa48d";
        x.fillText(clip(x, t.due || "No date", cw - 100 - tw), X + 72 + tw, Y + 146);
        Y += 184;
      }
    });
  }
  function drawSchedule(x: Ctx, W: number, H: number, d: AptData) {
    head(x, W, "Schedule", "Your week, at a glance.", "Synced with Google Calendar");
    const gx = 150, gy = 245, gw = W - gx - 70, gh = H - gy - 105, cw = gw / 7;
    const today = new Date().getDay();
    for (let h = H0; h <= H1; h += 2) {
      const y = gy + ((h - H0) / (H1 - H0)) * gh;
      x.fillStyle = "rgba(255,235,215,.1)";
      x.fillRect(gx, y, gw, 2);
      x.fillStyle = "#a5896f";
      x.font = `500 24px ${SANS}`;
      x.textAlign = "right";
      x.fillText(h + ":00", gx - 16, y + 8);
      x.textAlign = "left";
    }
    DAYS.forEach((name, i) => {
      const X = gx + i * cw;
      if (i === today) {
        x.fillStyle = "rgba(232,180,138,.16)";
        rr(x, X + 4, gy - 6, cw - 8, gh + 12, 12);
        x.fill();
      }
      x.fillStyle = i === today ? "#E8B48A" : "#dcc6b4";
      x.font = `600 30px ${SANS}`;
      x.textAlign = "center";
      x.fillText(name, X + cw / 2, gy - 24);
      x.textAlign = "left";
    });
    for (const e of d.events) {
      const s = clamp(e.start, H0, H1), en = clamp(e.end, H0, H1);
      if (en - s < 0.1) continue;
      const X = gx + e.day * cw + 8, Y = gy + ((s - H0) / (H1 - H0)) * gh + 3, h = ((en - s) / (H1 - H0)) * gh - 6;
      x.fillStyle = CATEGORY_COLORS[e.category] ?? CATEGORY_COLORS.other;
      rr(x, X, Y, cw - 16, Math.max(h, 18), 10);
      x.fill();
      x.fillStyle = "#1b0d05";
      x.font = `600 24px ${SANS}`;
      x.save();
      x.beginPath();
      x.rect(X, Y, cw - 16, h);
      x.clip();
      x.fillText(e.title, X + 12, Y + 31);
      x.restore();
    }
    const n = new Date(), nh = n.getHours() + n.getMinutes() / 60;
    if (nh >= H0 && nh <= H1) {
      const y = gy + ((nh - H0) / (H1 - H0)) * gh, X = gx + today * cw;
      x.fillStyle = "#fff";
      x.fillRect(X, y - 2, cw, 4);
      x.beginPath();
      x.arc(X + 4, y, 8, 0, 7);
      x.fill();
    }
  }
  function drawProjects(x: Ctx, W: number, H: number, d: AptData) {
    head(x, W, "Projects", "Things you're building.", d.projects.length > 4 ? `${d.projects.length} projects` : "");
    const cw = (W - 140 - 3 * 36) / 4;
    d.projects.slice(0, 4).forEach((p, i) => {
      const X = 70 + i * (cw + 36), Y = 190, s = PROJECT_STATUS[p.status];
      x.fillStyle = "#2e1a0e";
      rr(x, X, Y, cw, H - Y - 46, 20);
      x.fill();
      x.fillStyle = "#fff";
      x.font = `700 38px ${HEAD}`;
      x.fillText(clip(x, p.name, cw - 56), X + 28, Y + 66);
      x.font = `600 24px ${SANS}`;
      const pw = x.measureText(s[0]).width + 36;
      x.fillStyle = s[2];
      rr(x, X + 28, Y + 92, pw, 44, 22);
      x.fill();
      x.fillStyle = s[1];
      x.fillText(s[0], X + 46, Y + 122);
      x.fillStyle = "#f0dfd2";
      x.font = `400 27px ${SANS}`;
      wrap(x, p.pitch, cw - 56)
        .slice(0, 2)
        .forEach((l, k) => x.fillText(l, X + 28, Y + 188 + k * 36));
      x.fillStyle = "#bfa48d";
      x.font = `500 23px ${SANS}`;
      x.fillText(clip(x, p.tags.join("  ·  "), cw - 56), X + 28, H - 80);
    });
  }
  function drawWork(x: Ctx, W: number, H: number, d: AptData) {
    head(x, W, "Work", "The hunt, organized.", d.month);
    const cw = (W - 140 - 3 * 36) / 4;
    WORK_COLUMNS.forEach(([name, f], i) => {
      const X = 70 + i * (cw + 36);
      let Y = 220;
      const as = d.apps.filter(f);
      x.font = `600 30px ${SANS}`;
      x.fillStyle = "#dcc6b4";
      x.fillText(`${name}  ${as.length}`, X, Y);
      Y += 24;
      for (const a of as) {
        if (Y + 130 > H - 10) break;
        x.fillStyle = "#3a2416";
        rr(x, X, Y, cw, 130, 18);
        x.fill();
        x.fillStyle = "#E8B48A";
        rr(x, X + 20, Y + 24, 62, 62, 14);
        x.fill();
        x.fillStyle = "#2a1406";
        x.font = `800 32px ${HEAD}`;
        x.textAlign = "center";
        x.fillText((a.company[0] ?? "?").toUpperCase(), X + 51, Y + 67);
        x.textAlign = "left";
        x.fillStyle = "#fff";
        x.font = `600 29px ${SANS}`;
        x.fillText(clip(x, a.company, cw - 120), X + 102, Y + 54);
        x.font = `400 24px ${SANS}`;
        x.fillStyle = "#cdb39d";
        x.fillText(clip(x, a.role + (a.date ? " · " + a.date : ""), cw - 120), X + 102, Y + 92);
        Y += 144;
      }
    });
  }
  function drawStat(x: Ctx, W: number, H: number, n: string, label: string, col: string) {
    x.clearRect(0, 0, W, H);
    x.fillStyle = col;
    rr(x, 0, 0, W, H, 40);
    x.fill();
    x.fillStyle = "#1b0d05";
    x.font = `800 210px ${HEAD}`;
    x.fillText(n, 60, 250);
    const nw = x.measureText(n).width;
    x.font = `600 46px ${SANS}`;
    wrap(x, label, W - nw - 130).forEach((l, k) => x.fillText(l, nw + 100, 150 + k * 58));
  }

  /* ---------- materials and helpers ---------- */
  const matCache = new Map<string, THREE.MeshStandardMaterial>();
  const mat = (c: string, r = 0.85, e?: string, ei = 1) => {
    const k = `${c}|${r}|${e}|${ei}`;
    let m = matCache.get(k);
    if (!m) {
      m = new THREE.MeshStandardMaterial({ color: c, roughness: r, ...(e ? { emissive: e, emissiveIntensity: ei } : {}) });
      matCache.set(k, m);
      disposables.push(m);
    }
    return m;
  };
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, ry = 0) => {
    const o = new THREE.Mesh(geo, m);
    o.position.set(x, y, z);
    o.rotation.y = ry;
    scene.add(o);
    disposables.push(geo);
    return o;
  };
  const box = (w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number, ry = 0) =>
    add(new THREE.BoxGeometry(w, h, d), m, x, y, z, ry);
  const RH = 3.4, STUCCO = "#ecd3ab", WOOD = "#5a3420", OAK = "#a8713f", CEIL = "#f3e6d1";
  const ROOMS = [
    { n: "Entrance", x0: -5, x1: 5, z0: 0, z1: -10, c: "#7a3214", rug: ["#E8B48A", "#C06B35", "#3a1a0a"] },
    { n: "Tasks", x0: 5, x1: 15, z0: 0, z1: -10, c: "#16766f", rug: ["#f2c14e", "#e0573a", "#0e3f3b"] },
    { n: "Schedule", x0: 5, x1: 15, z0: -10, z1: -20, c: "#c65326", rug: ["#2f6fd1", "#f2c14e", "#5a1f0c"] },
    { n: "Projects", x0: 15, x1: 25, z0: -10, z1: -20, c: "#2d3f94", rug: ["#ff8a5c", "#f2c14e", "#121a45"] },
    { n: "Work", x0: 15, x1: 25, z0: -20, z1: -30, c: "#c8932c", rug: ["#16766f", "#7a3214", "#5a3d0c"] },
  ];

  /* ---------- walls: two painted layers, with doors and windows ---------- */
  const glassM = new THREE.MeshBasicMaterial({ color: 0xfff0de, transparent: true, opacity: 0.07, depthWrite: false });
  disposables.push(glassM);
  const frameM = mat(WOOD, 0.6);
  type Opening = { c: number; w: number; b: number; t: number; win?: boolean };
  function wall(axis: "x" | "z", f: number, a: number, b: number, cA: string, cB: string, opens: Opening[] = []) {
    const lo = Math.min(a, b), hi = Math.max(a, b);
    const sides: [number, THREE.Material][] = [
      [-0.05, mat(cA)],
      [0.05, mat(cB)],
    ];
    const piece = (s: number, e: number, y0: number, y1: number) => {
      if (e - s < 0.01 || y1 - y0 < 0.01) return;
      for (const [off, m] of sides) {
        const L = e - s, h = y1 - y0, c = (s + e) / 2, y = (y0 + y1) / 2;
        if (axis === "x") box(L, h, 0.1, m, c, y, f + off);
        else box(0.1, h, L, m, f + off, y, c);
      }
    };
    const fr = (s: number, e: number, y0: number, y1: number) => {
      const L = e - s, h = y1 - y0, c = (s + e) / 2, y = (y0 + y1) / 2;
      if (axis === "x") box(L, h, 0.26, frameM, c, y, f);
      else box(0.26, h, L, frameM, f, y, c);
    };
    let cur = lo;
    [...opens]
      .sort((p, q) => p.c - q.c)
      .forEach((o) => {
        const s = o.c - o.w / 2, e = o.c + o.w / 2;
        piece(cur, s, 0, RH);
        piece(s, e, 0, o.b);
        piece(s, e, o.t, RH);
        cur = e;
        fr(s - 0.06, s, o.b, o.t);
        fr(e, e + 0.06, o.b, o.t);
        fr(s - 0.06, e + 0.06, o.t, o.t + 0.06);
        if (o.win) {
          fr(s, e, o.b - 0.03, o.b);
          const n = Math.max(1, Math.round(o.w / 1.5));
          for (let k = 1; k < n; k++) {
            const m = s + (k * o.w) / n;
            fr(m - 0.025, m + 0.025, o.b, o.t);
          }
          const g = add(new THREE.PlaneGeometry(o.w, o.t - o.b), glassM, axis === "x" ? o.c : f, (o.b + o.t) / 2, axis === "x" ? f : o.c);
          if (axis === "z") g.rotation.y = Math.PI / 2;
        }
      });
    piece(cur, hi, 0, RH);
  }
  const R = (i: number) => ROOMS[i].c;
  const DOOR = (c: number): Opening => ({ c, w: 1.8, b: 0, t: 2.6 });
  const WIN = (c: number, w: number): Opening => ({ c, w, b: 0.55, t: 2.95, win: true });
  wall("x", -10, -5, 5, STUCCO, R(0));
  wall("x", 0, -5, 5, R(0), STUCCO, [WIN(0, 5)]);
  wall("z", -5, 0, -10, STUCCO, R(0), [WIN(-5, 6)]);
  wall("z", 5, 0, -10, R(0), R(1), [DOOR(-5)]);
  wall("x", 0, 5, 15, R(1), STUCCO, [WIN(10, 5)]);
  wall("z", 15, 0, -10, R(1), STUCCO);
  wall("x", -10, 5, 15, R(2), R(1), [DOOR(10)]);
  wall("z", 5, -10, -20, STUCCO, R(2), [WIN(-15, 6)]);
  wall("x", -20, 5, 15, STUCCO, R(2));
  wall("z", 15, -10, -20, R(2), R(3), [DOOR(-15)]);
  wall("x", -10, 15, 25, R(3), STUCCO, [WIN(20, 6)]);
  wall("z", 25, -10, -20, R(3), STUCCO);
  wall("x", -20, 15, 25, R(4), R(3), [DOOR(20)]);
  wall("z", 15, -20, -30, STUCCO, R(4), [WIN(-25, 5)]);
  wall("z", 25, -20, -30, R(4), STUCCO, [WIN(-25, 5)]);
  wall("x", -30, 15, 25, STUCCO, R(4));

  function plate(w: number, h: number, x: number, y: number, z: number, transparent: boolean, ry = 0) {
    const PW = 1024, PH = Math.round((PW * h) / w);
    const [c, ctx] = cv(PW, PH);
    const t = tex(c);
    const m = new THREE.MeshBasicMaterial({ map: t, transparent, toneMapped: false, depthWrite: !transparent });
    disposables.push(m);
    const mesh = add(new THREE.PlaneGeometry(w, h), m, x, y, z, ry);
    return { mesh, ctx, PW, PH, t };
  }

  /* ---------- floors, ceilings, rugs, warm lights, floor names ---------- */
  const ceilings = new THREE.Group();
  scene.add(ceilings);
  const floorLabels: THREE.MeshBasicMaterial[] = [];
  ROOMS.forEach((r) => {
    const w = r.x1 - r.x0, d = r.z0 - r.z1, cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2;
    const fl = add(new THREE.PlaneGeometry(w, d), mat(OAK, 0.55), cx, 0, cz);
    fl.rotation.x = -Math.PI / 2;
    const ceGeo = new THREE.PlaneGeometry(w, d);
    disposables.push(ceGeo);
    const ce = new THREE.Mesh(ceGeo, mat(CEIL, 1));
    ce.rotation.x = Math.PI / 2;
    ce.position.set(cx, RH, cz);
    ceilings.add(ce);
    for (const sx of [-1, 1]) {
      const g = new THREE.BoxGeometry(w - 1.2, 0.04, 0.06);
      disposables.push(g);
      const s = new THREE.Mesh(g, mat("#ffcc99", 0.5, "#ff9a4d"));
      s.position.set(cx, RH - 0.04, cz + sx * (d / 2 - 0.35));
      ceilings.add(s);
    }
    const L = new THREE.PointLight(0xffc596, 30, 0, 1.6);
    L.position.set(cx, RH - 0.5, cz);
    scene.add(L);
    const [c, x] = cv(512, 512);
    x.fillStyle = r.rug[2];
    rr(x, 0, 0, 512, 512, 40);
    x.fill();
    x.strokeStyle = r.rug[0];
    x.lineWidth = 26;
    rr(x, 34, 34, 444, 444, 26);
    x.stroke();
    x.strokeStyle = r.rug[1];
    x.lineWidth = 10;
    rr(x, 80, 80, 352, 352, 18);
    x.stroke();
    for (let k = 0; k < 5; k++) {
      x.fillStyle = k % 2 ? r.rug[0] : r.rug[1];
      x.beginPath();
      x.arc(156 + k * 50, 256, 14, 0, 7);
      x.fill();
    }
    const rugM = new THREE.MeshStandardMaterial({ map: tex(c), roughness: 1 });
    disposables.push(rugM);
    const rug = add(new THREE.PlaneGeometry(4.2, 4.2), rugM, cx, 0.012, cz);
    rug.rotation.x = -Math.PI / 2;
    const p = plate(7, 1.4, cx, 0.04, cz, true);
    p.mesh.rotation.x = -Math.PI / 2;
    p.ctx.fillStyle = "#fff";
    p.ctx.font = `800 190px ${HEAD}`;
    p.ctx.textAlign = "center";
    p.ctx.fillText(r.n.toUpperCase(), p.PW / 2, p.PH * 0.76);
    (p.mesh.material as THREE.MeshBasicMaterial).opacity = 0;
    floorLabels.push(p.mesh.material as THREE.MeshBasicMaterial);
  });
  scene.add(new THREE.HemisphereLight(0xffe6cc, 0x4a2a14, 2.0));
  const sun = new THREE.DirectionalLight(0xffa86b, 1.7);
  sun.position.set(-30, 12, 10);
  scene.add(sun);

  /* ---------- furniture: simple shapes, lots of color ---------- */
  function group(parts: [number, number, number, number, number, number, THREE.Material][], x: number, z: number, ry: number) {
    const g = new THREE.Group();
    for (const [w, h, d, px, py, pz, m] of parts) {
      const geo = new THREE.BoxGeometry(w, h, d);
      disposables.push(geo);
      const b = new THREE.Mesh(geo, m);
      b.position.set(px, py, pz);
      g.add(b);
    }
    g.position.set(x, 0, z);
    g.rotation.y = ry;
    scene.add(g);
  }
  function plant(x: number, z: number, s = 1) {
    box(0.5 * s, 0.55 * s, 0.5 * s, mat("#c4562a", 0.8), x, 0.275 * s, z);
    ([["#3f9a4f", 0.42, 1.05], ["#57b25e", 0.34, 1.45], ["#2e7d3e", 0.3, 0.8]] as [string, number, number][]).forEach(([c, r, y], k) =>
      add(new THREE.IcosahedronGeometry(r * s, 0), mat(c, 0.8), x + (k - 1) * 0.12 * s, y * s, z + (k % 2 ? 0.1 : -0.1) * s)
    );
  }
  const shadeM = new THREE.MeshStandardMaterial({ color: "#ffd6a6", emissive: "#ffb066", emissiveIntensity: 1.4, side: THREE.DoubleSide });
  disposables.push(shadeM);
  function lamp(x: number, z: number) {
    add(new THREE.CylinderGeometry(0.03, 0.03, 1.6, 8), mat("#2a1406", 0.5), x, 0.8, z);
    add(new THREE.ConeGeometry(0.28, 0.36, 20, 1, true), shadeM, x, 1.68, z);
  }
  function sofa(x: number, z: number, ry: number, c: string) {
    const m = mat(c, 0.9);
    group([[2.2, 0.45, 0.9, 0, 0.32, 0, m], [2.2, 0.6, 0.22, 0, 0.75, -0.34, m], [0.22, 0.55, 0.9, -1.0, 0.5, 0, m], [0.22, 0.55, 0.9, 1.0, 0.5, 0, m]], x, z, ry);
  }
  function table(x: number, z: number, w: number, d: number, c: string) {
    box(w, 0.06, d, mat(c, 0.5), x, 0.76, z);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) box(0.06, 0.74, 0.06, mat("#2a1406", 0.5), x + sx * (w / 2 - 0.1), 0.37, z + sz * (d / 2 - 0.1));
  }
  function chair(x: number, z: number, ry: number, c: string) {
    const m = mat(c, 0.7), l = mat("#2a1406", 0.5);
    group([[0.48, 0.06, 0.48, 0, 0.46, 0, m], [0.48, 0.5, 0.06, 0, 0.72, -0.21, m], [0.04, 0.44, 0.04, -0.2, 0.22, -0.2, l], [0.04, 0.44, 0.04, 0.2, 0.22, -0.2, l], [0.04, 0.44, 0.04, -0.2, 0.22, 0.2, l], [0.04, 0.44, 0.04, 0.2, 0.22, 0.2, l]], x, z, ry);
  }
  function shelf(x: number, z: number, ry: number) {
    const parts: [number, number, number, number, number, number, THREE.Material][] = [];
    const wm = mat(WOOD, 0.6);
    [0, 0.6, 1.2, 1.8].forEach((y) => parts.push([1.6, 0.04, 0.32, 0, y + 0.02, 0, wm]));
    const cols = ["#ff6b6b", "#f2c14e", "#2f6fd1", "#16766f", "#E8B48A", "#a382ff"];
    let sd = 3;
    for (let r = 0; r < 3; r++)
      for (let k = 0, xx = -0.72; xx < 0.7; k++) {
        sd = (sd * 16807) % 2147483647;
        const w = 0.05 + (sd % 5) * 0.012, h = 0.32 + (sd % 7) * 0.03;
        parts.push([w, h, 0.24, xx + w / 2, r * 0.6 + 0.04 + h / 2, 0, mat(cols[(k + r) % 6], 0.8)]);
        xx += w + 0.01;
      }
    group(parts, x, z, ry);
  }
  plant(-4.3, -9.3);
  plant(4.3, -9.3);
  box(1.8, 0.45, 0.45, mat("#E8B48A", 0.9), 0, 0.22, -0.5);
  plant(-4.3, -0.7, 0.8);
  sofa(9.2, -1.3, 0, "#f2c14e");
  lamp(6.2, -1.0);
  plant(14.3, -9.3);
  box(0.7, 0.45, 0.7, mat("#e0573a", 0.7), 11.4, 0.22, -1.5);
  table(7.3, -15.4, 1.5, 2.6, "#E8B48A");
  [-16.3, -15.4, -14.5].forEach((z) => {
    chair(6.2, z, Math.PI / 2, "#2f6fd1");
    chair(8.4, z, -Math.PI / 2, "#f2c14e");
  });
  const bulbM = new THREE.MeshStandardMaterial({ color: "#ffe0b8", emissive: "#ffb066", emissiveIntensity: 1.6 });
  disposables.push(bulbM);
  add(new THREE.SphereGeometry(0.28, 24, 16), bulbM, 7.3, 2.55, -15.4);
  add(new THREE.CylinderGeometry(0.01, 0.01, 0.6, 4), mat("#2a1406"), 7.3, 3.1, -15.4);
  plant(14.3, -10.7);
  shelf(17.6, -10.4, 0);
  plant(15.7, -19.3);
  sofa(17.0, -18.6, Math.PI * 0.12, "#ff8a5c");
  plant(15.7, -20.7);
  plant(24.3, -20.7);
  chair(20, -28.2, Math.PI, "#16766f");
  lamp(16.2, -29.2);

  /* ---------- outside: roof deck on a tall building, pool, sunset ---------- */
  const deck = add(new THREE.PlaneGeometry(46, 50), mat("#6b4529", 0.9), 10, -0.03, -13);
  deck.rotation.x = -Math.PI / 2;
  for (let k = -22; k <= 22; k += 1.2) {
    const s = add(new THREE.PlaneGeometry(0.04, 50), mat("#4e3019", 0.9), 10 + k, -0.025, -13);
    s.rotation.x = -Math.PI / 2;
  }
  box(46, 45, 50, mat("#b98a5e", 0.95), 10, -22.6, -13);
  for (let y = -4; y > -44; y -= 3.2) box(46.2, 0.5, 50.2, mat("#8f6440", 0.9), 10, y, -13);
  [[-12.5, -38], [32.5, -38], [-12.5, 12], [32.5, 12]].forEach(([px, pz]) => {
    for (let k = 0; k < 4; k++) plant(px * 0.92 + (k % 2) * 0.8, pz * 0.92 + (k > 1 ? 0.8 : 0), 1.1);
  });
  const poolM = new THREE.MeshStandardMaterial({ color: "#2cc6cf", roughness: 0.15, emissive: "#0b6f77", emissiveIntensity: 0.35 });
  disposables.push(poolM);
  const pool = add(new THREE.PlaneGeometry(9, 4), poolM, 4, 0.05, 5.6);
  pool.rotation.x = -Math.PI / 2;
  box(9.6, 0.08, 4.6, mat("#f3e6d1", 0.8), 4, -0.01, 5.6);
  {
    const W = 2048, H = 1024, [c, x] = cv(W, H), hz = H * (1 - 0.38);
    let sd = 7;
    const rnd = () => {
      sd = (sd * 16807) % 2147483647;
      return sd / 2147483647;
    };
    let g = x.createLinearGradient(0, 0, 0, hz);
    ([[0, "#1f1147"], [0.32, "#4b1f6e"], [0.6, "#b23d6c"], [0.82, "#f26a55"], [1, "#ffb86b"]] as [number, string][]).forEach(([s, col]) => g.addColorStop(s, col));
    x.fillStyle = g;
    x.fillRect(0, 0, W, hz);
    const sx = W * 0.62, sy = hz - 70;
    const rg = x.createRadialGradient(sx, sy, 10, sx, sy, 360);
    rg.addColorStop(0, "rgba(255,236,190,.95)");
    rg.addColorStop(0.2, "rgba(255,190,120,.5)");
    rg.addColorStop(1, "rgba(255,150,90,0)");
    x.fillStyle = rg;
    x.fillRect(0, 0, W, hz);
    x.fillStyle = "#fff3d2";
    x.beginPath();
    x.arc(sx, sy, 62, 0, 7);
    x.fill();
    x.globalAlpha = 0.22;
    x.fillStyle = "#ffd1c2";
    for (let k = 0; k < 14; k++) {
      x.beginPath();
      x.ellipse(rnd() * W, hz * (0.15 + rnd() * 0.45), 120 + rnd() * 220, 14 + rnd() * 16, 0, 0, 7);
      x.fill();
    }
    x.globalAlpha = 1;
    ([[150, 60, "#8a3c79", [2, 5, 9]], [95, 48, "#5f2a66", [3, 7, 11]], [48, 30, "#3d1b4b", [4, 8, 13]]] as [number, number, string, number[]][]).forEach(([b, a, col, f]) => {
      x.fillStyle = col;
      x.beginPath();
      x.moveTo(0, hz);
      for (let i = 0; i <= W; i += 8) {
        const t = (i / W) * Math.PI * 2;
        x.lineTo(i, hz - b - a * (Math.sin(t * f[0] + 1) * 0.5 + Math.sin(t * f[1] + 2) * 0.3 + Math.sin(t * f[2]) * 0.2));
      }
      x.lineTo(W, hz);
      x.fill();
    });
    for (let i = 0; i < W; ) {
      const bw = 14 + rnd() * 34, bh = 10 + rnd() * (i > W * 0.3 && i < W * 0.8 ? 70 : 28);
      x.fillStyle = "#2a1236";
      x.fillRect(i, hz - bh, bw, bh);
      x.fillStyle = "rgba(255,205,120,.8)";
      for (let yy = hz - bh + 6; yy < hz - 4; yy += 9) for (let xx = i + 4; xx < i + bw - 4; xx += 7) if (rnd() < 0.35) x.fillRect(xx, yy, 2.5, 3);
      i += bw + rnd() * 6;
    }
    g = x.createLinearGradient(0, hz, 0, H);
    ([[0, "#ff9e6e"], [0.18, "#b0477a"], [0.6, "#4a2060"], [1, "#1a0f2e"]] as [number, string][]).forEach(([s, col]) => g.addColorStop(s, col));
    x.fillStyle = g;
    x.fillRect(0, hz, W, H - hz);
    x.fillStyle = "rgba(255,226,170,.55)";
    for (let yy = hz + 4, k = 0; yy < H * 0.9; yy += 7 + k * 0.6, k++) {
      const w = 90 - k * 1.4;
      if (w > 4) x.fillRect(sx - w / 2 + Math.sin(k) * 8, yy, w, 2.5);
    }
    const pano = tex(c);
    pano.wrapS = THREE.RepeatWrapping;
    const pm = new THREE.MeshBasicMaterial({ map: pano, side: THREE.BackSide, toneMapped: false });
    disposables.push(pm);
    const cyl = add(new THREE.CylinderGeometry(110, 110, 120, 64, 1, true), pm, 10, 14.4, -15);
    cyl.rotation.y = -0.6;
    const seaM = new THREE.MeshBasicMaterial({ color: "#1a0f2e", toneMapped: false });
    disposables.push(seaM);
    const sea = add(new THREE.CircleGeometry(112, 64), seaM, 10, -45.5, -15);
    sea.rotation.x = -Math.PI / 2;
  }

  /* ---------- wall boards ---------- */
  const glowTex = (() => {
    const [c, x] = cv(256, 256);
    const g = x.createRadialGradient(128, 128, 40, 128, 128, 128);
    g.addColorStop(0, "rgba(255,170,100,.8)");
    g.addColorStop(1, "rgba(255,140,80,0)");
    x.fillStyle = g;
    x.fillRect(0, 0, 256, 256);
    const t = new THREE.CanvasTexture(c);
    disposables.push(t);
    return t;
  })();
  type Board = { m: THREE.Mesh; w: number; h: number; ctx: Ctx; PW: number; PH: number; t: THREE.CanvasTexture; draw: (x: Ctx, W: number, H: number, d: AptData) => void };
  const boards: Board[] = [];
  function board(draw: Board["draw"], w: number, h: number, x: number, y: number, z: number, ry: number) {
    const PW = 2048, PH = Math.round((PW * h) / w);
    const [c, ctx] = cv(PW, PH);
    const t = tex(c);
    const n = new THREE.Vector3(Math.sin(ry), 0, Math.cos(ry));
    const fr = box(w + 0.22, h + 0.22, 0.06, mat("#2a1406", 0.4), x, y, z, ry);
    fr.position.addScaledVector(n, 0.13);
    const bm = new THREE.MeshBasicMaterial({ map: t, toneMapped: false });
    disposables.push(bm);
    const m = add(new THREE.PlaneGeometry(w, h), bm, x, y, z, ry);
    m.position.addScaledVector(n, 0.17);
    const gm = new THREE.MeshBasicMaterial({ map: glowTex, transparent: true, opacity: 0.5, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false });
    disposables.push(gm);
    const glow = add(new THREE.PlaneGeometry(w + 1.2, h + 1.0), gm, x, y, z, ry);
    glow.position.addScaledVector(n, 0.111);
    const b: Board = { m, w, h, ctx, PW, PH, t, draw };
    drawSkel(ctx, PW, PH);
    boards.push(b);
  }
  board(drawTasks, 6, 2.6, 15, 1.75, -5, -Math.PI / 2);
  board(drawSchedule, 6, 2.6, 10, 1.75, -20, 0);
  board(drawProjects, 6, 1.7, 25, 2.4, -15, -Math.PI / 2);
  board(drawWork, 6, 2.3, 20, 2.05, -30, 0);

  /* entrance: neon sign and three colored counters */
  {
    const p = plate(3.4, 0.95, 0, 2.72, -9.86, true);
    const x = p.ctx;
    x.font = `800 210px ${HEAD}`;
    const a = "ITAI", b = ".OS", wa = x.measureText(a).width, wb = x.measureText(b).width, X = (p.PW - wa - wb) / 2;
    x.shadowColor = "rgba(255,170,100,.9)";
    x.shadowBlur = 30;
    x.fillStyle = "#fff";
    x.fillText(a, X, p.PH * 0.78);
    x.fillStyle = "#E8B48A";
    x.fillText(b, X + wa, p.PH * 0.78);
  }
  const statPlates = [
    { p: plate(2.6, 1.05, -3.1, 1.45, -9.86, true), col: "#3cc4b4" },
    { p: plate(2.6, 1.05, 0, 1.45, -9.86, true), col: "#ff9a5c" },
    { p: plate(2.6, 1.05, 3.1, 1.45, -9.86, true), col: "#ffc94d" },
  ];

  /* projects: plinths, and the light on each object is the project's status */
  const shapes = [new THREE.IcosahedronGeometry(0.28, 0), new THREE.TorusKnotGeometry(0.17, 0.055, 90, 12), new THREE.BoxGeometry(0.38, 0.38, 0.38), new THREE.OctahedronGeometry(0.3, 0)];
  const props = shapes.map((geo, i) => {
    const z = -12.6 - i * 1.6;
    box(0.8, 1.0, 0.8, mat(["#f2c14e", "#ff6b6b", "#3cc4b4", "#E8B48A"][i], 0.6), 23.7, 0.5, z);
    const pm = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.3 });
    disposables.push(pm);
    return add(geo, pm, 23.7, 1.4, z);
  });

  /* work: desk with two folders */
  box(2.8, 0.06, 1, mat("#E8B48A", 0.5), 20, 0.76, -29.3);
  for (const sx of [-1.3, 1.3]) box(0.08, 0.74, 0.9, mat("#2a1406", 0.5), 20 + sx, 0.37, -29.3);
  (["Resume", "Transcript"] as const).forEach((n, i) => {
    const x = 19.4 + i * 1.2;
    box(0.5, 0.03, 0.68, mat("#fff4e6", 0.8), x, 0.8, -29.25, 0.06);
    const p = plate(0.5, 0.2, x, 0.82, -29.25, false);
    p.mesh.rotation.set(-Math.PI / 2, 0, 0.06);
    p.ctx.fillStyle = "#fff4e6";
    p.ctx.fillRect(0, 0, p.PW, p.PH);
    p.ctx.fillStyle = "#2a1406";
    p.ctx.font = `700 100px ${HEAD}`;
    p.ctx.textAlign = "center";
    p.ctx.fillText(n.toUpperCase(), p.PW / 2, p.PH * 0.7);
  });

  /* ---------- camera film: right, left, right, left through the apartment ---------- */
  const D = Math.PI / 180;
  let KEYS: Key[] = [];
  let KT: number[][] = [];
  function buildKeys(port: boolean) {
    const ov = port ? [10, 52, 8, 0, -1.2] : [10, 36, 16, 0, -1.0];
    const raw: number[][] = [
      [0, 0, 1.6, -2.8, port ? 0 : 9, 0.1, 1],
      [0.7, 2.3, 1.6, -4.6, -55, 0.04, 0],
      [1.3, 6.4, 1.6, -5, -88, 0.03, 0],
      [2.0, 9.3, 1.65, -5, -90, 0.04, 1],
      [2.9, 9.7, 1.65, -5, -90, 0.04, 1],
      [3.5, 10, 1.6, -8.4, -12, 0.02, 0],
      [4.0, 10, 1.6, -11.6, 0, 0.02, 0],
      [4.6, 10, 1.65, -14.4, 0, 0.03, 1],
      [5.5, 10, 1.65, -14.8, 0, 0.03, 1],
      [6.1, 13, 1.6, -15, -76, 0.02, 0],
      [6.6, 16.2, 1.6, -15, -90, 0.03, 0],
      [7.2, 18.6, 1.75, -15, -90, 0.12, 1],
      [8.1, 18.9, 1.75, -15, -90, 0.12, 1],
      [8.7, 20, 1.6, -18.4, -12, 0.02, 0],
      [9.2, 20, 1.6, -21.6, 0, 0.02, 0],
      [9.8, 20, 1.7, -24.4, 0, 0.06, 1],
      [10.6, 20, 1.7, -24.8, 0, 0.06, 1],
      [11.2, 18, 8, -21, 0, -0.7, 0],
      [12.0, ...ov, 1],
      [T_END, ...ov, 1],
    ];
    KEYS = raw.map((k) => {
      const v = k.slice(1, 6);
      v[3] *= D;
      return { t: k[0], v, h: k[6] === 1 };
    });
    KT = KEYS.map((k, i) =>
      k.v.map((_, j) => {
        if (k.h || i === 0 || i === KEYS.length - 1) return 0;
        const a = KEYS[i - 1], b = KEYS[i + 1];
        return (b.v[j] - a.v[j]) / (b.t - a.t);
      })
    );
  }
  function pose(T: number) {
    let i = 0;
    while (i < KEYS.length - 2 && T > KEYS[i + 1].t) i++;
    const a = KEYS[i], b = KEYS[i + 1], h = b.t - a.t, s = clamp((T - a.t) / h), s2 = s * s, s3 = s2 * s;
    const h00 = 2 * s3 - 3 * s2 + 1, h10 = s3 - 2 * s2 + s, h01 = -2 * s3 + 3 * s2, h11 = s3 - s2;
    return a.v.map((v, j) => h00 * v + h10 * h * KT[i][j] + h01 * b.v[j] + h11 * h * KT[i + 1][j]);
  }
  buildKeys(window.innerWidth < window.innerHeight);

  /* glowing apricot guide line along the walk */
  {
    const [gc, gx] = cv(8, 128);
    const g = gx.createLinearGradient(0, 0, 0, 128);
    g.addColorStop(0, "rgba(255,255,255,0)");
    g.addColorStop(0.5, "rgba(255,255,255,1)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    gx.fillStyle = g;
    gx.fillRect(0, 0, 8, 128);
    const gt = new THREE.CanvasTexture(gc);
    disposables.push(gt);
    const pts: [number, number][] = [];
    for (let T = 0.15; T <= 10.6; T += 0.03) {
      const p = pose(T);
      pts.push([p[0], p[2]]);
    }
    ([[0.9, 0.18], [0.22, 0.45], [0.05, 1]] as [number, number][]).forEach(([w, op]) => {
      const pos: number[] = [], uv: number[] = [], idx: number[] = [];
      pts.forEach((p, i) => {
        const q = pts[Math.min(i + 1, pts.length - 1)], o = pts[Math.max(i - 1, 0)];
        let tx = q[0] - o[0], tz = q[1] - o[1];
        const l = Math.hypot(tx, tz) || 1;
        tx /= l;
        tz /= l;
        const nx = (-tz * w) / 2, nz = (tx * w) / 2;
        pos.push(p[0] + nx, 0.03, p[1] + nz, p[0] - nx, 0.03, p[1] - nz);
        uv.push(0, 0, 0, 1);
        if (i < pts.length - 1) {
          const a = i * 2;
          idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
        }
      });
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
      geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
      geo.setIndex(idx);
      const m = new THREE.MeshBasicMaterial({ map: gt, color: "#ffb27a", transparent: true, opacity: op, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
      disposables.push(m);
      add(geo, m, 0, 0, 0);
    });
  }
  scene.updateMatrixWorld(true);

  /* ---------- API ---------- */
  function setData(d: AptData) {
    data = d;
    for (const b of boards) {
      if (d.ready) b.draw(b.ctx, b.PW, b.PH, d);
      else drawSkel(b.ctx, b.PW, b.PH);
      b.t.needsUpdate = true;
    }
    const s = d.stats;
    const vals: [string, string][] = [
      [String(s.open), `open tasks · ${s.today} due today`],
      [String(s.events), "events this week"],
      [String(s.flight), "applications in flight"],
    ];
    statPlates.forEach(({ p, col }, i) => {
      drawStat(p.ctx, p.PW, p.PH, d.ready ? vals[i][0] : "–", vals[i][1], col);
      p.t.needsUpdate = true;
    });
  }
  // The schedule board's "now" line moves with the clock.
  const nowTimer = window.setInterval(() => {
    if (data?.ready) {
      const b = boards[1];
      b.draw(b.ctx, b.PW, b.PH, data);
      b.t.needsUpdate = true;
    }
  }, 60_000);

  function resize(w: number, h: number) {
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.fov = w < h ? 68 : 52;
    camera.updateProjectionMatrix();
    buildKeys(w < h);
  }
  const look = new THREE.Vector3();
  function render(T: number, nowMs: number) {
    const [x, y, z, yaw, pitch] = pose(T);
    camera.position.set(x, y, z);
    look.set(x - Math.sin(yaw) * Math.cos(pitch), y + Math.sin(pitch), z - Math.cos(yaw) * Math.cos(pitch));
    camera.lookAt(look);
    const ov = lin(T, 10.8, 12);
    ceilings.visible = y < RH - 0.2;
    floorLabels.forEach((m) => (m.opacity = 0.9 * ov));
    const t = nowMs / 1000;
    props.forEach((m, i) => {
      const p = data?.projects[i];
      m.visible = Boolean(p);
      if (!p) return;
      m.rotation.y = t * (0.35 + i * 0.08);
      const mt = m.material as THREE.MeshStandardMaterial;
      mt.wireframe = p.status === "idea";
      mt.color.set(p.status === "paused" ? "#6b5a4a" : "#ffffff");
      mt.emissive.set(PROJECT_STATUS[p.status][1]);
      mt.emissiveIntensity = p.status === "shipped" ? 0.9 : p.status === "building" ? 0.35 + 0.35 * Math.sin(t * 2.4) : p.status === "idea" ? 0.5 : 0.05;
    });
    renderer.render(scene, camera);
    return { y };
  }
  const v3 = new THREE.Vector3();
  function boardRect(room: number, vw: number, vh: number) {
    const b = boards[room - 1];
    let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
    for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      v3.set((sx * b.w) / 2, (sy * b.h) / 2, 0);
      b.m.localToWorld(v3);
      v3.project(camera);
      const px = ((v3.x + 1) / 2) * vw, py = ((1 - v3.y) / 2) * vh;
      x0 = Math.min(x0, px);
      x1 = Math.max(x1, px);
      y0 = Math.min(y0, py);
      y1 = Math.max(y1, py);
    }
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }
  function dispose() {
    window.clearInterval(nowTimer);
    disposables.forEach((d) => d.dispose());
    shapes.forEach((g) => g.dispose());
    renderer.dispose();
  }
  return { setData, resize, render, boardRect, dispose };
}
