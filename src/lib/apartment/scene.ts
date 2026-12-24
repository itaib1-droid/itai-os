// The 3D apartment behind the home page: a calm, light apartment (pale oak,
// warm white plaster, bouclé, travertine, hidden LED lines and a sea view)
// that you walk through as you scroll. Each wall board shows a picture of the
// room's live data; when the camera stops at a board, the page lays the real,
// clickable section over it (see Apartment.tsx). Plain three.js, no React, so
// it can be loaded lazily.
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { EXRLoader } from "three/examples/jsm/loaders/EXRLoader.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { GTAOPass } from "three/examples/jsm/postprocessing/GTAOPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";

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

// Soft, muted category colors that sit well on the linen boards.
export const CATEGORY_COLORS: Record<string, string> = {
  lecture: "#9db3cf",
  tutorial: "#9cc3b8",
  exam: "#d99a8c",
  study: "#b9aed4",
  workout: "#a9c79f",
  meal: "#e5c993",
  friends: "#d8aac6",
  partner: "#e2b394",
  personal: "#9fc4d9",
  other: "#d2c7b8",
};
const PROJECT_STATUS: Record<AptProject["status"], [string, string, string]> = {
  idea: ["Idea", "#8f8273", "rgba(143,130,115,.14)"],
  building: ["Building", "#a5784a", "rgba(165,120,74,.16)"],
  shipped: ["Shipped", "#5f8a5c", "rgba(95,138,92,.15)"],
  paused: ["Paused", "#b08b3e", "rgba(176,139,62,.15)"],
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
const INK = "#2a2522";
const INK2 = "#6f6254";
const INK3 = "#9a8c7c";
const OAK_TEXT = "#8b6a47";

const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const lin = (t: number, a: number, b: number) => clamp((t - a) / (b - a));

type Ctx = CanvasRenderingContext2D;
type Key = { t: number; v: number[]; h: boolean };
type Part = [THREE.BufferGeometry, THREE.Material, number, number, number, number?];

export type Apartment = {
  setData: (d: AptData) => void;
  resize: (w: number, h: number) => void;
  render: (T: number, nowMs: number) => { y: number };
  boardRect: (room: number, vw: number, vh: number) => { x: number; y: number; w: number; h: number };
  dispose: () => void;
};

export function createApartment(
  canvas: HTMLCanvasElement,
  opts: { mobile: boolean; head: string; sans: string; serif?: string; envUrl?: string; hero?: number }
): Apartment {
  const { mobile } = opts;
  const HEAD = opts.head;
  const SANS = opts.sans;
  const SERIF = opts.serif || "Georgia, serif";
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: "high-performance" });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, mobile ? 1.5 : 1.75));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.8;
  renderer.shadowMap.enabled = !mobile;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene();
  scene.background = new THREE.Color("#e9e3da");
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envRT = pmrem.fromScene(new RoomEnvironment(), 0.04);
  scene.environment = envRT.texture;
  scene.environmentIntensity = 0.45;
  // A real (CC0) sunny apartment HDRI gives the reflections and soft fill
  // light; the simple room environment stands in until it loads.
  if (opts.envUrl) {
    new EXRLoader().load(opts.envUrl, (hdr) => {
      hdr.mapping = THREE.EquirectangularReflectionMapping;
      const rt = pmrem.fromEquirectangular(hdr);
      hdr.dispose();
      scene.environment = rt.texture;
      scene.environmentIntensity = 0.55;
      disposables.push(rt);
      pmrem.dispose();
    });
  } else pmrem.dispose();
  const camera = new THREE.PerspectiveCamera(52, 1, 0.1, 600);
  const TS = mobile ? 0.75 : 1;
  const ANI = renderer.capabilities.getMaxAnisotropy();
  const disposables: { dispose: () => void }[] = [envRT];
  let data: AptData | null = null;

  /* ---------- canvas helpers ---------- */
  function cv(w: number, h: number, scale = TS): [HTMLCanvasElement, Ctx] {
    const c = document.createElement("canvas");
    c.width = Math.round(w * scale);
    c.height = Math.round(h * scale);
    const x = c.getContext("2d") as Ctx;
    x.setTransform(scale, 0, 0, scale, 0, 0);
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
  function tex(c: HTMLCanvasElement, color = true) {
    const t = new THREE.CanvasTexture(c);
    if (color) t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = ANI;
    disposables.push(t);
    return t;
  }
  let seed = 11;
  const rnd = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };

  /* ---------- board drawings, from the same data as the live sections ---------- */
  function paper(x: Ctx, W: number, H: number) {
    const g = x.createLinearGradient(0, 0, W * 0.4, H);
    g.addColorStop(0, "#f6f2eb");
    g.addColorStop(1, "#ede6db");
    x.fillStyle = g;
    x.fillRect(0, 0, W, H);
  }
  function head(x: Ctx, W: number, title: string, sub: string, right: string) {
    x.fillStyle = INK;
    x.font = `400 104px ${SERIF}`;
    x.textBaseline = "alphabetic";
    x.fillText(title, 70, 146);
    const tw = x.measureText(title).width;
    x.font = `400 34px ${SANS}`;
    x.fillStyle = OAK_TEXT;
    x.fillText(sub, 104 + tw, 138);
    if (right) {
      x.fillStyle = INK3;
      x.textAlign = "right";
      x.fillText(right, W - 70, 138);
      x.textAlign = "left";
    }
    x.fillStyle = "rgba(42,37,34,.1)";
    x.fillRect(70, 176, W - 140, 2);
  }
  function card(x: Ctx, X: number, Y: number, w: number, h: number) {
    x.save();
    x.shadowColor = "rgba(60,45,30,.10)";
    x.shadowBlur = 18;
    x.shadowOffsetY = 6;
    x.fillStyle = "#fcfaf7";
    rr(x, X, Y, w, h, 18);
    x.fill();
    x.restore();
    x.strokeStyle = "rgba(42,37,34,.08)";
    x.lineWidth = 2;
    rr(x, X, Y, w, h, 18);
    x.stroke();
  }
  function drawSkel(x: Ctx, W: number, H: number) {
    paper(x, W, H);
    x.fillStyle = "#e4dbcf";
    rr(x, 70, 70, 420, 80, 16);
    x.fill();
    const cw = (W - 140 - 3 * 36) / 4;
    for (let i = 0; i < 4; i++) {
      const X = 70 + i * (cw + 36);
      rr(x, X, 220, cw * 0.5, 30, 10);
      x.fill();
      for (let k = 0; k < 3 && 275 + k * 184 + 150 < H; k++) {
        rr(x, X, 275 + k * 184, cw, 150, 18);
        x.fill();
      }
    }
  }
  function drawTasks(x: Ctx, W: number, H: number, d: AptData) {
    paper(x, W, H);
    head(x, W, "Tasks", "Nothing slips through.", `${d.stats.open} open · ${d.stats.today} due today`);
    const cw = (W - 140 - 3 * 36) / 4;
    d.groups.slice(0, 4).forEach((g, i) => {
      const X = 70 + i * (cw + 36);
      let Y = 238;
      x.font = `500 28px ${SANS}`;
      x.fillStyle = INK2;
      x.fillText(`${g.name.toUpperCase()}   ${g.tasks.length}`, X, Y);
      Y += 26;
      for (const t of g.tasks) {
        if (Y + 170 > H - 20) {
          x.fillStyle = INK3;
          x.font = `400 26px ${SANS}`;
          x.fillText("and more…", X, Y + 30);
          break;
        }
        card(x, X, Y, cw, 170);
        x.strokeStyle = "rgba(42,37,34,.45)";
        x.lineWidth = 2.5;
        x.beginPath();
        x.arc(X + 38, Y + 44, 13, 0, 7);
        x.stroke();
        x.fillStyle = INK;
        x.font = `500 30px ${SANS}`;
        wrap(x, t.title, cw - 96)
          .slice(0, 2)
          .forEach((l, k) => x.fillText(clip(x, l, cw - 96), X + 70, Y + 55 + k * 37));
        x.font = `400 24px ${SANS}`;
        const tag = clip(x, t.course || "Personal", cw * 0.45);
        x.fillStyle = t.course ? "#5d7898" : INK3;
        x.fillText(tag, X + 70, Y + 146);
        const tw = x.measureText(tag + "  ·  ").width;
        x.fillStyle = t.urgent ? "#b5574a" : INK3;
        x.fillText(clip(x, t.due || "No date", cw - 100 - tw), X + 70 + tw, Y + 146);
        Y += 184;
      }
    });
  }
  function drawSchedule(x: Ctx, W: number, H: number, d: AptData) {
    paper(x, W, H);
    head(x, W, "Schedule", "Your week, at a glance.", "Synced with Google Calendar");
    const gx = 150, gy = 262, gw = W - gx - 70, gh = H - gy - 70, cw = gw / 7;
    const today = new Date().getDay();
    for (let h = H0; h <= H1; h += 2) {
      const y = gy + ((h - H0) / (H1 - H0)) * gh;
      x.fillStyle = "rgba(42,37,34,.08)";
      x.fillRect(gx, y, gw, 2);
      x.fillStyle = INK3;
      x.font = `400 23px ${SANS}`;
      x.textAlign = "right";
      x.fillText(h + ":00", gx - 16, y + 8);
      x.textAlign = "left";
    }
    DAYS.forEach((name, i) => {
      const X = gx + i * cw;
      if (i === today) {
        x.fillStyle = "rgba(139,106,71,.09)";
        rr(x, X + 4, gy - 6, cw - 8, gh + 12, 12);
        x.fill();
      }
      x.fillStyle = i === today ? OAK_TEXT : INK2;
      x.font = `500 28px ${SANS}`;
      x.textAlign = "center";
      x.fillText(name.toUpperCase(), X + cw / 2, gy - 26);
      x.textAlign = "left";
    });
    for (const e of d.events) {
      const s = clamp(e.start, H0, H1), en = clamp(e.end, H0, H1);
      if (en - s < 0.1) continue;
      const X = gx + e.day * cw + 8, Y = gy + ((s - H0) / (H1 - H0)) * gh + 3, h = ((en - s) / (H1 - H0)) * gh - 6;
      x.fillStyle = CATEGORY_COLORS[e.category] ?? CATEGORY_COLORS.other;
      rr(x, X, Y, cw - 16, Math.max(h, 18), 10);
      x.fill();
      x.fillStyle = INK;
      x.font = `500 23px ${SANS}`;
      x.save();
      x.beginPath();
      x.rect(X, Y, cw - 16, h);
      x.clip();
      x.fillText(e.title, X + 12, Y + 30);
      x.restore();
    }
    const n = new Date(), nh = n.getHours() + n.getMinutes() / 60;
    if (nh >= H0 && nh <= H1) {
      const y = gy + ((nh - H0) / (H1 - H0)) * gh, X = gx + today * cw;
      x.fillStyle = OAK_TEXT;
      x.fillRect(X, y - 2, cw, 4);
      x.beginPath();
      x.arc(X + 4, y, 8, 0, 7);
      x.fill();
    }
  }
  function drawProjects(x: Ctx, W: number, H: number, d: AptData) {
    paper(x, W, H);
    head(x, W, "Projects", "Things you're building.", d.projects.length > 4 ? `${d.projects.length} projects` : "");
    const cw = (W - 140 - 3 * 36) / 4;
    d.projects.slice(0, 4).forEach((p, i) => {
      const X = 70 + i * (cw + 36), Y = 214, s = PROJECT_STATUS[p.status];
      card(x, X, Y, cw, H - Y - 46);
      x.fillStyle = INK;
      x.font = `400 46px ${SERIF}`;
      x.fillText(clip(x, p.name, cw - 56), X + 28, Y + 70);
      x.font = `500 23px ${SANS}`;
      const pw = x.measureText(s[0]).width + 36;
      x.fillStyle = s[2];
      rr(x, X + 28, Y + 94, pw, 42, 21);
      x.fill();
      x.fillStyle = s[1];
      x.fillText(s[0], X + 46, Y + 123);
      x.fillStyle = INK2;
      x.font = `400 26px ${SANS}`;
      wrap(x, p.pitch, cw - 56)
        .slice(0, 2)
        .forEach((l, k) => x.fillText(l, X + 28, Y + 184 + k * 35));
      x.fillStyle = INK3;
      x.font = `400 22px ${SANS}`;
      x.fillText(clip(x, p.tags.join("  ·  "), cw - 56), X + 28, H - 78);
    });
  }
  function drawWork(x: Ctx, W: number, H: number, d: AptData) {
    paper(x, W, H);
    head(x, W, "Work", "The hunt, organized.", d.month);
    const cw = (W - 140 - 3 * 36) / 4;
    WORK_COLUMNS.forEach(([name, f], i) => {
      const X = 70 + i * (cw + 36);
      let Y = 238;
      const as = d.apps.filter(f);
      x.font = `500 28px ${SANS}`;
      x.fillStyle = INK2;
      x.fillText(`${name.toUpperCase()}   ${as.length}`, X, Y);
      Y += 26;
      for (const a of as) {
        if (Y + 130 > H - 10) break;
        card(x, X, Y, cw, 130);
        x.fillStyle = "#ece3d6";
        rr(x, X + 20, Y + 24, 62, 62, 14);
        x.fill();
        x.fillStyle = INK;
        x.font = `400 36px ${SERIF}`;
        x.textAlign = "center";
        x.fillText((a.company[0] ?? "?").toUpperCase(), X + 51, Y + 68);
        x.textAlign = "left";
        x.font = `500 28px ${SANS}`;
        x.fillText(clip(x, a.company, cw - 120), X + 102, Y + 54);
        x.font = `400 23px ${SANS}`;
        x.fillStyle = INK3;
        x.fillText(clip(x, a.role + (a.date ? " · " + a.date : ""), cw - 120), X + 102, Y + 92);
        Y += 144;
      }
    });
  }
  function drawStat(x: Ctx, W: number, H: number, n: string, label: string) {
    x.clearRect(0, 0, W, H);
    x.save();
    x.shadowColor = "rgba(40,28,16,.25)";
    x.shadowBlur = 26;
    x.shadowOffsetY = 10;
    x.fillStyle = "#f5efe6";
    rr(x, 18, 14, W - 36, H - 44, 26);
    x.fill();
    x.restore();
    x.fillStyle = INK;
    x.font = `400 270px ${SERIF}`;
    x.fillText(n, 70, H * 0.76);
    const nw = x.measureText(n).width;
    x.fillStyle = INK2;
    x.font = `400 54px ${SANS}`;
    wrap(x, label, W - nw - 140).forEach((l, k) => x.fillText(l, nw + 100, H * 0.45 + k * 66));
  }

  /* ---------- procedural material textures ---------- */
  function oakCanvas(w: number, h: number, base: [number, number, number], boards: number, groove: boolean) {
    const [c, x] = cv(w, h, 1);
    const bw = w / boards;
    for (let b = 0; b < boards; b++) {
      const v = (rnd() - 0.5) * 14;
      x.fillStyle = `rgb(${base[0] + v},${base[1] + v * 0.9},${base[2] + v * 0.8})`;
      x.fillRect(b * bw, 0, bw, h);
      for (let k = 0; k < 26; k++) {
        const gx = b * bw + rnd() * bw;
        x.strokeStyle = `rgba(${90 + rnd() * 30},${60 + rnd() * 20},30,${0.05 + rnd() * 0.08})`;
        x.lineWidth = 0.6 + rnd() * 1.6;
        x.beginPath();
        x.moveTo(gx, 0);
        for (let y = 0; y <= h; y += h / 8) x.lineTo(gx + Math.sin(y * 0.01 + k) * (2 + rnd() * 3), y);
        x.stroke();
      }
      if (groove) {
        x.fillStyle = "rgba(60,40,22,.35)";
        x.fillRect(b * bw, 0, 2, h);
      }
    }
    return c;
  }
  function planksCanvas() {
    const W = 1024, H = 1024, [c, x] = cv(W, H, 1);
    const pw = W / 10;
    for (let i = 0; i < 10; i++) {
      let y = -rnd() * 400;
      while (y < H) {
        const len = 300 + rnd() * 420, v = (rnd() - 0.5) * 16;
        x.fillStyle = `rgb(${198 + v},${172 + v * 0.9},${136 + v * 0.8})`;
        x.fillRect(i * pw, y, pw, len);
        for (let k = 0; k < 10; k++) {
          const gx = i * pw + rnd() * pw;
          x.strokeStyle = `rgba(120,85,50,${0.04 + rnd() * 0.06})`;
          x.lineWidth = 0.8 + rnd() * 1.2;
          x.beginPath();
          x.moveTo(gx, y);
          x.lineTo(gx + (rnd() - 0.5) * 6, y + len);
          x.stroke();
        }
        x.fillStyle = "rgba(90,62,36,.25)";
        x.fillRect(i * pw, y, pw, 2);
        y += len;
      }
      x.fillStyle = "rgba(90,62,36,.22)";
      x.fillRect(i * pw, 0, 2, H);
    }
    return c;
  }
  function stoneCanvas(kind: "travertine" | "marble" | "terrace") {
    const W = 1024, H = 1024, [c, x] = cv(W, H, 1);
    x.fillStyle = kind === "marble" ? "#efece7" : "#dcd0bc";
    x.fillRect(0, 0, W, H);
    if (kind === "marble") {
      for (let k = 0; k < 9; k++) {
        x.strokeStyle = `rgba(120,110,100,${0.12 + rnd() * 0.2})`;
        x.lineWidth = 1 + rnd() * 3;
        x.beginPath();
        let px = rnd() * W, py = 0;
        x.moveTo(px, py);
        while (py < H) {
          px += (rnd() - 0.5) * 90;
          py += 40 + rnd() * 60;
          x.lineTo(px, py);
        }
        x.stroke();
      }
    } else {
      for (let k = 0; k < 160; k++) {
        x.fillStyle = `rgba(${150 + rnd() * 40},${125 + rnd() * 30},${95 + rnd() * 20},${0.08 + rnd() * 0.12})`;
        x.fillRect(0, rnd() * H, W, 1 + rnd() * 5);
      }
      for (let k = 0; k < 500; k++) {
        x.fillStyle = `rgba(120,98,70,${0.15 + rnd() * 0.2})`;
        x.beginPath();
        x.ellipse(rnd() * W, rnd() * H, 1 + rnd() * 5, 0.6 + rnd() * 1.5, 0, 0, 7);
        x.fill();
      }
      if (kind === "terrace") {
        x.fillStyle = "rgba(110,90,66,.3)";
        for (let i = 0; i <= 4; i++) x.fillRect((i * W) / 4, 0, 3, H);
        for (let j = 0; j <= 2; j++) x.fillRect(0, (j * H) / 2, W, 3);
      }
    }
    return c;
  }
  function noiseCanvas() {
    const W = 256, [c, x] = cv(W, W, 1);
    const img = x.createImageData(W, W);
    for (let i = 0; i < W * W; i++) {
      const v = 128 + (rnd() - 0.5) * 200;
      img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v;
      img.data[i * 4 + 3] = 255;
    }
    x.putImageData(img, 0, 0);
    return c;
  }
  const oakWallCanvas = oakCanvas(1024, 1024, [208, 182, 146], 2, true);
  const ceilCanvas = oakCanvas(1024, 1024, [220, 198, 164], 8, false);
  const planks = planksCanvas();
  const travCanvas = stoneCanvas("travertine");
  const marbleCanvas = stoneCanvas("marble");
  const terraceCanvas = stoneCanvas("terrace");
  const noise = noiseCanvas();
  const loops = (() => {
    const W = 256, [c, x] = cv(W, W, 1);
    x.fillStyle = "#808080";
    x.fillRect(0, 0, W, W);
    for (let k = 0; k < 1400; k++) {
      const px = rnd() * W, py = rnd() * W, r = 1.5 + rnd() * 3;
      const g = x.createRadialGradient(px, py, 0, px, py, r);
      g.addColorStop(0, "rgba(255,255,255,.9)");
      g.addColorStop(1, "rgba(255,255,255,0)");
      x.fillStyle = g;
      x.beginPath();
      x.arc(px, py, r, 0, 7);
      x.fill();
    }
    return c;
  })();
  const repTex = new Map<string, THREE.Texture>();
  function rep(c: HTMLCanvasElement, rx: number, ry: number, color = true) {
    const k = `${(c as HTMLCanvasElement & { _id?: number })._id ?? ((c as HTMLCanvasElement & { _id?: number })._id = Math.random())}|${rx.toFixed(2)}|${ry.toFixed(2)}`;
    let t = repTex.get(k);
    if (!t) {
      t = tex(c, color);
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.repeat.set(rx, ry);
      repTex.set(k, t);
    }
    return t;
  }

  /* ---------- materials ---------- */
  const matCache = new Map<string, THREE.MeshStandardMaterial>();
  const mat = (c: string, r = 0.85, extra: THREE.MeshStandardMaterialParameters = {}, key = "") => {
    const k = `${c}|${r}|${key}`;
    let m = matCache.get(k);
    if (!m) {
      m = new THREE.MeshStandardMaterial({ color: c, roughness: r, ...extra });
      matCache.set(k, m);
      disposables.push(m);
    }
    return m;
  };
  const PLASTER = mat("#ece6dd", 0.95);
  const CHARCOAL = mat("#2e2b28", 0.55);
  const BLACK = mat("#1d1c1b", 0.4, { metalness: 0.4 }, "metal");
  const BRASS = mat("#b8945a", 0.32, { metalness: 0.85 }, "brass");
  const fabric = (c: string, sheen: string) => {
    const m = new THREE.MeshPhysicalMaterial({ color: c, roughness: 0.95, bumpMap: rep(loops, 5, 5, false), bumpScale: 2.5, sheen: 1, sheenColor: new THREE.Color(sheen), sheenRoughness: 0.75 });
    disposables.push(m);
    return m;
  };
  const BOUCLE = fabric("#ece5da", "#fffaf2");
  const BOUCLE2 = fabric("#ddd1bf", "#f6ecdc");
  const CANE = mat("#cdb48e", 0.9);
  const LEATHER = mat("#2f2a26", 0.5);
  const OAK = mat("#ffffff", 0.6, { map: rep(oakWallCanvas, 1, 1) }, "oak1");
  const TRAV = mat("#ffffff", 0.7, { map: rep(travCanvas, 1, 1) }, "trav1");
  const MARBLE = (() => {
    const m = new THREE.MeshPhysicalMaterial({ map: rep(marbleCanvas, 1, 1), roughness: 0.2, clearcoat: 0.6, clearcoatRoughness: 0.15 });
    disposables.push(m);
    return m;
  })();
  const ledM = new THREE.MeshBasicMaterial({ color: new THREE.Color("#fff0d6").multiplyScalar(1.6) });
  const shadeM = new THREE.MeshStandardMaterial({ color: "#f6ecdc", emissive: "#ffd9a8", emissiveIntensity: 0.9, side: THREE.DoubleSide, roughness: 1 });
  const glassM = new THREE.MeshStandardMaterial({ color: "#dfe8ea", transparent: true, opacity: 0.12, roughness: 0.05, metalness: 0.1, depthWrite: false });
  const curtainM = new THREE.MeshStandardMaterial({ color: "#f8f4ee", emissive: "#fff6ea", emissiveIntensity: 0.12, transparent: true, opacity: 0.62, side: THREE.DoubleSide, roughness: 1, depthWrite: false });
  disposables.push(ledM, shadeM, glassM, curtainM);
  const oakWall = (L: number, h: number) => mat("#ffffff", 0.6, { map: rep(oakWallCanvas, L / 1.2, h / 3.2) }, `oakw${L.toFixed(2)}x${h.toFixed(2)}`);

  /* ---------- helpers ---------- */
  const noShadow = new Set<THREE.Object3D>();
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, ry = 0, parent: THREE.Object3D = scene) => {
    const o = new THREE.Mesh(geo, m);
    o.position.set(x, y, z);
    o.rotation.y = ry;
    parent.add(o);
    disposables.push(geo);
    return o;
  };
  const box = (w: number, h: number, d: number, m: THREE.Material, x: number, y: number, z: number, ry = 0) =>
    add(new THREE.BoxGeometry(w, h, d), m, x, y, z, ry);
  const cyl = (rt: number, rb: number, h: number, m: THREE.Material, x: number, y: number, z: number, seg = 40) =>
    add(new THREE.CylinderGeometry(rt, rb, h, seg), m, x, y, z);
  function group(parts: Part[], x: number, z: number, ry: number, y = 0) {
    const g = new THREE.Group();
    for (const [geo, m, px, py, pz, pry] of parts) {
      const o = new THREE.Mesh(geo, m);
      o.position.set(px, py, pz);
      o.rotation.y = pry ?? 0;
      g.add(o);
      disposables.push(geo);
    }
    g.position.set(x, y, z);
    g.rotation.y = ry;
    scene.add(g);
    return g;
  }
  const RB = (w: number, h: number, d: number, r: number) => new RoundedBoxGeometry(w, h, d, 4, Math.min(r, w / 2, h / 2, d / 2) * 0.999);

  const RH = 3.2, RHE = 6.0;
  const ROOMS = [
    { n: "Entrance", x0: -5, x1: 5, z0: 0, z1: -10, h: RHE },
    { n: "Tasks", x0: 5, x1: 15, z0: 0, z1: -10, h: RH },
    { n: "Schedule", x0: 5, x1: 15, z0: -10, z1: -20, h: RH },
    { n: "Projects", x0: 15, x1: 25, z0: -10, z1: -20, h: RH },
    { n: "Work", x0: 15, x1: 25, z0: -20, z1: -30, h: RH },
  ];

  /* ---------- walls: warm plaster or pale oak panels, frameless doorways, full-height windows ---------- */
  type Surface = (L: number, h: number) => THREE.Material;
  const P: Surface = () => PLASTER;
  const O: Surface = oakWall;
  type Opening = { c: number; w: number; b: number; t: number; win?: boolean; side?: number };
  type Win = { axis: "x" | "z"; f: number; c: number; w: number; h: number; side: number };
  const windows: Win[] = [];
  function wall(axis: "x" | "z", f: number, a: number, b: number, sA: Surface, sB: Surface, opens: Opening[] = [], h = RH) {
    const lo = Math.min(a, b), hi = Math.max(a, b);
    const piece = (s: number, e: number, y0: number, y1: number) => {
      if (e - s < 0.01 || y1 - y0 < 0.01) return;
      const L = e - s, hh = y1 - y0, c = (s + e) / 2, y = (y0 + y1) / 2;
      ([[-0.05, sA], [0.05, sB]] as [number, Surface][]).forEach(([off, sf]) => {
        const m = sf(L, hh);
        if (axis === "x") box(L, hh, 0.1, m, c, y, f + off);
        else box(0.1, hh, L, m, f + off, y, c);
      });
    };
    const fr = (s: number, e: number, y0: number, y1: number, d = 0.08) => {
      const L = e - s, hh = y1 - y0, c = (s + e) / 2, y = (y0 + y1) / 2;
      if (axis === "x") box(L, hh, d, BLACK, c, y, f);
      else box(d, hh, L, BLACK, f, y, c);
    };
    let cur = lo;
    [...opens]
      .sort((p, q) => p.c - q.c)
      .forEach((o) => {
        const s = o.c - o.w / 2, e = o.c + o.w / 2;
        piece(cur, s, 0, h);
        piece(s, e, 0, o.b);
        piece(s, e, o.t, h);
        cur = e;
        if (o.win) {
          fr(s - 0.04, s, o.b, o.t);
          fr(e, e + 0.04, o.b, o.t);
          fr(s - 0.04, e + 0.04, o.t, o.t + 0.04);
          fr(s, e, o.b, o.b + 0.04);
          const n = Math.max(1, Math.round(o.w / 1.6));
          for (let k = 1; k < n; k++) {
            const m = s + (k * o.w) / n;
            fr(m - 0.02, m + 0.02, o.b, o.t, 0.06);
          }
          if (o.t - o.b > 4) fr(s, e, 3.0, 3.04, 0.06);
          const g = add(new THREE.PlaneGeometry(o.w, o.t - o.b), glassM, axis === "x" ? o.c : f, (o.b + o.t) / 2, axis === "x" ? f : o.c);
          if (axis === "z") g.rotation.y = Math.PI / 2;
          noShadow.add(g);
          windows.push({ axis, f, c: o.c, w: o.w, h: o.t, side: o.side ?? 1 });
        }
      });
    piece(cur, hi, 0, h);
  }
  const DOOR = (c: number): Opening => ({ c, w: 1.7, b: 0, t: 2.45 });
  const WIN = (c: number, w: number, side: number, h = RH): Opening => ({ c, w, b: 0.03, t: h - 0.05, win: true, side });
  wall("x", -10, -5, 5, P, O, [], RHE);
  wall("x", 0, -5, 5, P, P, [WIN(0, 6.4, -1, RHE)], RHE);
  wall("z", -5, 0, -10, P, P, [WIN(-3.4, 4.0, 1, RHE)], RHE);
  wall("z", 5, 0, -10, P, P, [DOOR(-5)], RHE);
  wall("x", 0, 5, 15, P, P, [WIN(10, 6.4, -1)]);
  wall("z", 15, 0, -10, O, P);
  wall("x", -10, 5, 15, P, P, [DOOR(10)]);
  wall("z", 5, -10, -20, P, P, [WIN(-15, 6.4, 1)]);
  wall("x", -20, 5, 15, P, O);
  wall("z", 15, -10, -20, P, P, [DOOR(-15)]);
  wall("x", -10, 15, 25, P, P, [WIN(20, 6.4, -1)]);
  wall("z", 25, -10, -20, O, P);
  wall("x", -20, 15, 25, P, P, [DOOR(20)]);
  wall("z", 15, -20, -30, P, P, [WIN(-25, 6.4, 1)]);
  wall("z", 25, -20, -30, P, P, [WIN(-25, 6.4, -1)]);
  wall("x", -30, 15, 25, P, O);

  /* sheer curtains gathered at both ends of each window, on a black ceiling track */
  for (const w of windows) {
    const hh = w.h - 0.08;
    for (const end of [-1, 1]) {
      const cw = Math.min(1.3, w.w * 0.22);
      const geo = new THREE.PlaneGeometry(cw, hh, 48, 1);
      const pos = geo.attributes.position;
      for (let i = 0; i < pos.count; i++) pos.setZ(i, Math.sin(pos.getX(i) * 26) * 0.05 + Math.sin(pos.getX(i) * 9) * 0.03);
      geo.computeVertexNormals();
      const along = w.c + end * (w.w / 2 - cw / 2 - 0.05);
      const off = w.f + w.side * 0.22;
      const m = add(geo, curtainM, w.axis === "x" ? along : off, hh / 2 + 0.04, w.axis === "x" ? off : along);
      if (w.axis === "z") m.rotation.y = Math.PI / 2;
      m.renderOrder = 2;
      noShadow.add(m);
    }
    const t = w.axis === "x" ? box(w.w + 0.3, 0.03, 0.05, BLACK, w.c, w.h - 0.03, w.f + w.side * 0.22) : box(0.05, 0.03, w.w + 0.3, BLACK, w.f + w.side * 0.22, w.h - 0.03, w.c);
    noShadow.add(t);
  }

  function plate(w: number, h: number, x: number, y: number, z: number, transparent: boolean, ry = 0, lit = false, PW = 1024) {
    const PH = Math.round((PW * h) / w);
    const [c, ctx] = cv(PW, PH);
    const t = tex(c);
    const m = lit
      ? new THREE.MeshStandardMaterial({ map: t, transparent, roughness: 0.9, depthWrite: !transparent })
      : new THREE.MeshBasicMaterial({ map: t, transparent, toneMapped: false, depthWrite: !transparent });
    disposables.push(m);
    const mesh = add(new THREE.PlaneGeometry(w, h), m, x, y, z, ry);
    noShadow.add(mesh);
    return { mesh, ctx, PW, PH, t };
  }

  /* ---------- floors, oak ceilings with a hidden LED cove, warm lights, floor names ---------- */
  const ceilings = new THREE.Group();
  scene.add(ceilings);
  const floorLabels: THREE.MeshBasicMaterial[] = [];
  const floorM = new THREE.MeshPhysicalMaterial({ map: rep(planks, 10 / 2.6, 10 / 2.6), roughness: 0.5, roughnessMap: rep(noise, 10, 10, false), clearcoat: 0.25, clearcoatRoughness: 0.35 });
  disposables.push(floorM);
  ROOMS.forEach((r) => {
    const w = r.x1 - r.x0, d = r.z0 - r.z1, cx = (r.x0 + r.x1) / 2, cz = (r.z0 + r.z1) / 2;
    const fl = add(new THREE.PlaneGeometry(w, d), floorM, cx, 0, cz);
    fl.rotation.x = -Math.PI / 2;
    const ceM = mat("#ffffff", 0.7, { map: rep(ceilCanvas, w / 3, d / 3) }, `ceil${w}`);
    const inner = 0.55;
    const ce = add(new THREE.PlaneGeometry(w - 2 * inner, d - 2 * inner), ceM, cx, r.h + 0.12, cz, 0, ceilings);
    ce.rotation.x = Math.PI / 2;
    // Plaster soffit around the edge; the LED line hides in the gap.
    const sof = (sw: number, sd: number, px: number, pz: number) => add(new THREE.BoxGeometry(sw, 0.12, sd), PLASTER, px, r.h - 0.06, pz, 0, ceilings);
    sof(w, inner, cx, r.z0 - inner / 2);
    sof(w, inner, cx, r.z1 + inner / 2);
    sof(inner, d - 2 * inner, r.x0 + inner / 2, cz);
    sof(inner, d - 2 * inner, r.x1 - inner / 2, cz);
    const led = (lw: number, ld: number, px: number, pz: number) => add(new THREE.BoxGeometry(lw, 0.02, ld), ledM, px, r.h + 0.01, pz, 0, ceilings);
    led(w - 2 * inner, 0.04, cx, r.z0 - inner - 0.02);
    led(w - 2 * inner, 0.04, cx, r.z1 + inner + 0.02);
    led(0.04, d - 2 * inner, r.x0 + inner + 0.02, cz);
    led(0.04, d - 2 * inner, r.x1 - inner - 0.02, cz);
    const glow = (lw: number, ld: number, px: number, pz: number) => {
      const g = add(new THREE.PlaneGeometry(lw, ld), ledM, px, r.h + 0.115, pz, 0, ceilings);
      g.rotation.x = Math.PI / 2;
      (g.material as THREE.Material).side = THREE.DoubleSide;
    };
    glow(w - 2 * inner, 0.08, cx, r.z0 - inner - 0.04);
    glow(w - 2 * inner, 0.08, cx, r.z1 + inner + 0.04);
    for (const [dx, dz] of [[-2.2, -2.2], [2.2, -2.2], [-2.2, 2.2], [2.2, 2.2]]) {
      const s = add(new THREE.CircleGeometry(0.06, 16), ledM, cx + dx, r.h + 0.105, cz + dz, 0, ceilings);
      s.rotation.x = Math.PI / 2;
    }
    const L = new THREE.PointLight(0xffe0bc, r.h > 4 ? 11 : 6, 0, 1.8);
    L.position.set(cx, r.h - 1.3, cz);
    scene.add(L);
    const p = plate(7, 1.4, cx, 0.04, cz, true);
    p.mesh.rotation.x = -Math.PI / 2;
    p.ctx.fillStyle = INK;
    p.ctx.font = `400 210px ${SERIF}`;
    p.ctx.textAlign = "center";
    p.ctx.fillText(r.n, p.PW / 2, p.PH * 0.74);
    (p.mesh.material as THREE.MeshBasicMaterial).opacity = 0;
    floorLabels.push(p.mesh.material as THREE.MeshBasicMaterial);
  });
  scene.add(new THREE.HemisphereLight(0xfff4e6, 0x8a7560, 0.3));
  const sun = new THREE.DirectionalLight(0xffe2bd, 3.2);
  sun.position.set(-14, 16, 18);
  sun.target.position.set(10, 0, -13);
  scene.add(sun, sun.target);
  if (!mobile) {
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    Object.assign(sun.shadow.camera, { left: -30, right: 30, top: 30, bottom: -30, near: 1, far: 120 });
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.03;
  }

  /* wall-grazing light under the cove on the oak walls */
  const washTex = (() => {
    const [c, x] = cv(16, 256, 1);
    const g = x.createLinearGradient(0, 0, 0, 256);
    g.addColorStop(0, "rgba(255,226,180,.9)");
    g.addColorStop(0.25, "rgba(255,220,170,.35)");
    g.addColorStop(1, "rgba(255,220,170,0)");
    x.fillStyle = g;
    x.fillRect(0, 0, 16, 256);
    return tex(c);
  })();
  const washM = new THREE.MeshBasicMaterial({ map: washTex, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.24, toneMapped: false });
  disposables.push(washM);
  function wash(axis: "x" | "z", f: number, a: number, b: number, side: number, h: number) {
    const L = Math.abs(b - a) - 0.4, c = (a + b) / 2, hh = 1.6;
    const m = add(new THREE.PlaneGeometry(L, hh), washM, axis === "x" ? c : f + side * 0.11, h - hh / 2, axis === "x" ? f + side * 0.11 : c);
    m.rotation.y = axis === "x" ? (side > 0 ? 0 : Math.PI) : side > 0 ? Math.PI / 2 : -Math.PI / 2;
    noShadow.add(m);
  }
  wash("x", -10, -5, 5, 1, 2.86);
  wash("z", 15, 0, -10, -1, RH);
  wash("x", -20, 5, 15, 1, RH);
  wash("z", 25, -10, -20, -1, RH);
  wash("x", -30, 15, 25, 1, RH);

  /* ---------- furniture: soft, rounded, quiet ---------- */
  function sofa(x: number, z: number, ry: number, len: number, m: THREE.Material = BOUCLE) {
    const parts: Part[] = [
      [RB(len, 0.34, 1.0, 0.12), m, 0, 0.2, 0],
      [RB(len, 0.62, 0.26, 0.12), m, 0, 0.42, -0.42],
      [RB(len * 0.98, 0.16, 0.78, 0.07), m, 0, 0.42, 0.06],
    ];
    for (let k = 0; k < Math.round(len / 1.1); k++) {
      const px = -len / 2 + 0.55 + k * 1.1;
      parts.push([RB(0.55, 0.42, 0.16, 0.07), m === BOUCLE ? BOUCLE2 : BOUCLE, px, 0.68, -0.26]);
    }
    return group(parts, x, z, ry);
  }
  function lounge(x: number, z: number, ry: number) {
    group([[RB(0.95, 0.4, 0.9, 0.18), BOUCLE, 0, 0.22, 0], [RB(0.95, 0.5, 0.3, 0.15), BOUCLE, 0, 0.55, -0.32], [RB(0.22, 0.3, 0.8, 0.1), BOUCLE, -0.42, 0.5, 0], [RB(0.22, 0.3, 0.8, 0.1), BOUCLE, 0.42, 0.5, 0]], x, z, ry);
  }
  function drumTable(x: number, z: number, r: number, h: number, m: THREE.Material) {
    cyl(r, r, h, m, x, h / 2, z, 48);
  }
  function ovalTable(x: number, z: number, rx: number, rz: number, h: number, m: THREE.Material, ry = 0) {
    const top = cyl(1, 1, 0.07, m, x, h - 0.035, z, 64);
    top.scale.set(rx, 1, rz);
    top.rotation.y = ry;
    const base = cyl(1, 1, h - 0.07, m, x, (h - 0.07) / 2, z, 48);
    base.scale.set(rx * 0.55, 1, rz * 0.55);
    base.rotation.y = ry;
  }
  function floorLamp(x: number, z: number) {
    cyl(0.16, 0.18, 0.03, BRASS, x, 0.015, z);
    cyl(0.012, 0.012, 1.45, BRASS, x, 0.74, z, 8);
    const s = add(new THREE.CylinderGeometry(0.24, 0.26, 0.34, 40, 1, true), shadeM, x, 1.58, z);
    noShadow.add(s);
    const pl = new THREE.PointLight(0xffcf96, 1.6, 4, 2);
    pl.position.set(x, 1.5, z);
    scene.add(pl);
  }
  function tableLamp(x: number, y: number, z: number) {
    cyl(0.07, 0.09, 0.3, BRASS, x, y + 0.15, z, 24);
    const s = add(new THREE.CylinderGeometry(0.2, 0.22, 0.24, 32, 1, true), shadeM, x, y + 0.42, z);
    noShadow.add(s);
  }
  /* plants: leaves and plumes as many small textured cards, not game blobs */
  const leafTex = (() => {
    const [c, x] = cv(64, 160, 1);
    const g = x.createLinearGradient(0, 0, 64, 0);
    g.addColorStop(0, "#c9d1bd");
    g.addColorStop(0.5, "#ffffff");
    g.addColorStop(1, "#d7ddcd");
    x.fillStyle = g;
    x.beginPath();
    x.moveTo(32, 2);
    x.bezierCurveTo(60, 40, 58, 120, 32, 158);
    x.bezierCurveTo(6, 120, 4, 40, 32, 2);
    x.fill();
    x.strokeStyle = "rgba(255,255,255,.7)";
    x.lineWidth = 2;
    x.beginPath();
    x.moveTo(32, 6);
    x.lineTo(32, 154);
    x.stroke();
    return tex(c);
  })();
  const leafM = new THREE.MeshStandardMaterial({ map: leafTex, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.65 });
  const plumeTex = (() => {
    const [c, x] = cv(128, 384, 1);
    for (let k = 0; k < 520; k++) {
      const t = rnd(), y = 20 + t * 350, spread = Math.sin(Math.PI * Math.min(1, t * 1.15)) * 54;
      x.strokeStyle = `rgba(${236 + rnd() * 19},${222 + rnd() * 20},${196 + rnd() * 20},${0.35 + rnd() * 0.5})`;
      x.lineWidth = 0.8 + rnd() * 1.2;
      x.beginPath();
      x.moveTo(64, y);
      const ex = 64 + (rnd() - 0.5) * 2 * spread;
      x.quadraticCurveTo((64 + ex) / 2, y - 10, ex, y - 18 - rnd() * 20);
      x.stroke();
    }
    x.strokeStyle = "rgba(190,165,125,.9)";
    x.lineWidth = 2;
    x.beginPath();
    x.moveTo(64, 384);
    x.lineTo(64, 10);
    x.stroke();
    return tex(c);
  })();
  const plumeM = new THREE.MeshStandardMaterial({ map: plumeTex, alphaTest: 0.25, side: THREE.DoubleSide, roughness: 1 });
  disposables.push(leafM, plumeM);
  function pampas(x: number, z: number, s = 1, y = 0) {
    add(new THREE.LatheGeometry([0.02, 0.15, 0.19, 0.17, 0.1, 0.075, 0.08].map((r, i) => new THREE.Vector2(r * s, i * 0.1 * s)), 40), TRAV, x, y, z);
    const plume = new THREE.PlaneGeometry(0.2 * s, 0.6 * s);
    plume.translate(0, 0.3 * s, 0);
    disposables.push(plume);
    for (let k = 0; k < 11; k++) {
      const a = (k / 11) * Math.PI * 2 + rnd(), lean = 0.08 + rnd() * 0.22, len = (0.8 + rnd() * 0.55) * s;
      const g = new THREE.Group();
      g.position.set(x, y + 0.5 * s, z);
      g.rotation.set(Math.cos(a) * lean, rnd() * 3, Math.sin(a) * lean);
      const st = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.005, len, 4), CANE);
      st.position.y = len / 2;
      disposables.push(st.geometry);
      g.add(st);
      for (let j = 0; j < 3; j++) {
        const pl = new THREE.Mesh(plume, plumeM);
        pl.position.y = len - 0.05 * s;
        pl.rotation.y = (j * Math.PI) / 3;
        pl.rotation.z = (rnd() - 0.5) * 0.15;
        g.add(pl);
      }
      scene.add(g);
    }
  }
  function olive(x: number, z: number, s = 1) {
    cyl(0.3 * s, 0.24 * s, 0.62 * s, TRAV, x, 0.31 * s, z, 48);
    cyl(0.27 * s, 0.27 * s, 0.02, mat("#4a3b2e", 1), x, 0.615 * s, z, 32);
    const bark = mat("#6e5c49", 0.95);
    const tips: THREE.Vector3[] = [];
    const branch = (from: THREE.Vector3, dir: THREE.Vector3, len: number, r: number, depth: number) => {
      const mid = from.clone().addScaledVector(dir, len * 0.5).add(new THREE.Vector3((rnd() - 0.5) * 0.15, 0, (rnd() - 0.5) * 0.15).multiplyScalar(s));
      const end = from.clone().addScaledVector(dir, len);
      const tube = new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(from, mid, end), 8, r, 6, false);
      disposables.push(tube);
      scene.add(new THREE.Mesh(tube, bark));
      if (depth === 0) {
        tips.push(end);
        return;
      }
      const n = depth === 2 ? 3 : 2;
      for (let k = 0; k < n; k++) {
        const d = dir.clone().add(new THREE.Vector3((rnd() - 0.5) * 1.3, 0.35 + rnd() * 0.4, (rnd() - 0.5) * 1.3)).normalize();
        branch(end, d, len * (0.55 + rnd() * 0.2), r * 0.6, depth - 1);
      }
      if (depth === 1) tips.push(mid);
    };
    branch(new THREE.Vector3(x, 0.6 * s, z), new THREE.Vector3(0.05, 1, 0.03).normalize(), 0.9 * s, 0.035 * s, 2);
    const count = Math.round(1100 * s);
    const leaf = new THREE.PlaneGeometry(0.035 * s, 0.1 * s);
    leaf.translate(0, 0.05 * s, 0);
    disposables.push(leaf);
    const im = new THREE.InstancedMesh(leaf, leafM, count);
    const o = new THREE.Object3D(), col = new THREE.Color();
    for (let i = 0; i < count; i++) {
      const t = tips[i % tips.length];
      const r = 0.38 * s * Math.cbrt(rnd());
      const th = rnd() * Math.PI * 2, ph = Math.acos(2 * rnd() - 1);
      o.position.set(t.x + r * Math.sin(ph) * Math.cos(th), t.y + r * 0.8 * Math.cos(ph) + 0.08 * s, t.z + r * Math.sin(ph) * Math.sin(th));
      o.rotation.set(rnd() * Math.PI * 2, rnd() * Math.PI * 2, rnd() * Math.PI * 2);
      const k = 0.8 + rnd() * 0.5;
      o.scale.set(k, k, k);
      o.updateMatrix();
      im.setMatrixAt(i, o.matrix);
      col.setHSL(0.22 + rnd() * 0.05, 0.12 + rnd() * 0.12, 0.34 + rnd() * 0.16);
      im.setColorAt(i, col);
    }
    scene.add(im);
  }
  function rug(x: number, z: number, w: number, d: number, organic = false, ry = 0) {
    const [c, g] = cv(512, Math.round((512 * d) / w), 1);
    const H = c.height;
    g.fillStyle = organic ? "#e9e0d1" : "#d7cbb7";
    rr(g, 2, 2, 508, H - 4, organic ? H / 2.2 : 18);
    g.fill();
    if (organic) {
      g.fillStyle = "#d9c7a6";
      g.beginPath();
      g.ellipse(330, H * 0.62, 190, H * 0.3, -0.4, 0, 7);
      g.fill();
    }
    for (let k = 0; k < 2600; k++) {
      g.fillStyle = `rgba(${rnd() < 0.5 ? "255,255,255" : "120,100,70"},${0.05 + rnd() * 0.06})`;
      g.fillRect(rnd() * 512, rnd() * H, 2, 2);
    }
    const m = new THREE.MeshStandardMaterial({ map: tex(c), roughness: 1, transparent: true, alphaTest: 0.5 });
    disposables.push(m);
    const o = add(new THREE.PlaneGeometry(w, d), m, x, 0.008, z);
    o.rotation.set(-Math.PI / 2, 0, ry);
  }
  function linearPendant(x: number, z: number, y: number, len: number, along: "x" | "z", top: number) {
    const lw = along === "x" ? len : 0.05, ld = along === "x" ? 0.05 : len;
    box(lw, 0.05, ld, BLACK, x, y, z);
    const s = box(along === "x" ? len - 0.1 : 0.025, 0.01, along === "x" ? 0.025 : len - 0.1, ledM, x, y - 0.03, z);
    noShadow.add(s);
    for (const e of [-1, 1]) {
      const wx = along === "x" ? x + e * (len / 2 - 0.2) : x, wz = along === "z" ? z + e * (len / 2 - 0.2) : z;
      noShadow.add(cyl(0.003, 0.003, top - y, BLACK, wx, (top + y) / 2, wz, 4));
    }
    const pl = new THREE.PointLight(0xffd29e, 2.5, 5, 2);
    pl.position.set(x, y - 0.3, z);
    scene.add(pl);
  }
  function floatingConsole(axis: "x" | "z", f: number, c: number, len: number, side: number, m: THREE.Material, h = 0.34, y = 0.32) {
    const d = 0.42, off = f + side * (0.1 + d / 2);
    if (axis === "x") box(len, h, d, m, c, y, off);
    else box(d, h, len, m, off, y, c);
    const s = axis === "x" ? box(len - 0.2, 0.01, 0.02, ledM, c, y - h / 2 - 0.006, off + side * 0.12) : box(0.02, 0.01, len - 0.2, ledM, off + side * 0.12, y - h / 2 - 0.006, c);
    noShadow.add(s);
    const g = add(new THREE.PlaneGeometry(axis === "x" ? len : 0.7, axis === "x" ? 0.7 : len), new THREE.MeshBasicMaterial({ map: glowFloor, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, opacity: 0.55, toneMapped: false }), axis === "x" ? c : off, 0.012, axis === "x" ? off + side * 0.1 : c);
    g.rotation.x = -Math.PI / 2;
    noShadow.add(g);
  }
  const glowFloor = (() => {
    const [c, x] = cv(64, 64, 1);
    const g = x.createRadialGradient(32, 32, 2, 32, 32, 32);
    g.addColorStop(0, "rgba(255,214,160,.8)");
    g.addColorStop(1, "rgba(255,214,160,0)");
    x.fillStyle = g;
    x.fillRect(0, 0, 64, 64);
    return tex(c);
  })();

  /* entrance: double height, oak back wall, a loft with a glass rail, floating stair */
  box(10, 0.25, 3.4, PLASTER, 0, 2.95, -8.3);
  box(10, 0.02, 3.4, PLASTER, 0, 2.82, -8.3);
  for (const lx of [-3, -1, 1, 3]) {
    const s = add(new THREE.CircleGeometry(0.05, 16), ledM, lx, 2.81, -8.4);
    s.rotation.x = Math.PI / 2;
  }
  const rail = add(new THREE.PlaneGeometry(8.6, 1.0), glassM, 0.7, 3.6, -6.62);
  noShadow.add(rail);
  box(8.6, 0.03, 0.05, BLACK, 0.7, 4.1, -6.62);
  for (let i = 0; i < 14; i++) {
    const tz = -1.4 - i * 0.37, ty = 0.2 + i * 0.205;
    box(1.0, 0.07, 0.34, OAK, -4.4, ty, tz);
  }
  box(0.04, 3.2, 0.04, BLACK, -3.88, 1.6, -3.9);
  group([[RB(0.95, 0.4, 0.9, 0.18), BOUCLE, 0, 0.22, 0], [RB(0.95, 0.5, 0.3, 0.15), BOUCLE, 0, 0.55, -0.32]], -2.6, -8.6, 0.3, 3.08);
  olive(4.4, -7.4, 0.9);
  // the loft's floor edge hides another LED line
  noShadow.add(box(8.6, 0.015, 0.03, ledM, 0.7, 2.83, -6.58));
  linearPendant(0.6, -3.8, 4.4, 3.2, "x", RHE);
  floatingConsole("x", -10, 0, 7.4, 1, TRAV, 0.36, 0.3);
  pampas(-4.35, -9.4, 1.15);
  rug(0.4, -3.6, 4.2, 3.0, true, 0.1);
  drumTable(-0.6, -3.4, 0.42, 0.36, MARBLE);
  drumTable(0.25, -3.9, 0.3, 0.28, OAK);
  lounge(-2.2, -2.6, 2.3);
  olive(-3.9, -0.9, 1.05);
  olive(4.1, -0.8, 0.9);
  floorLamp(3.9, -6.0);

  /* tasks: a lounge facing the board, oval oak table, pampas */
  rug(12.6, -5, 3.6, 4.4);
  sofa(11.8, -5, -Math.PI / 2, 3.2);
  ovalTable(13.6, -5, 0.45, 0.85, 0.34, OAK);
  floatingConsole("z", 15, -5, 4.6, -1, OAK, 0.3, 0.3);
  floorLamp(14.3, -1.0);
  drumTable(11.9, -2.6, 0.26, 0.5, TRAV);
  tableLamp(11.9, 0.5, -2.6);
  pampas(14.4, -8.9, 1.1);
  olive(5.8, -0.9);
  lounge(7.0, -1.6, Math.PI * 0.85);

  /* schedule: dining by the window, linear pendant, a lit bar cabinet */
  ovalTable(7.3, -15.4, 0.62, 1.4, 0.75, OAK);
  [-16.3, -15.4, -14.5].forEach((z) => {
    for (const side of [-1, 1]) {
      const cx = 7.3 + side * 0.95;
      group([[RB(0.46, 0.08, 0.46, 0.03), CANE, 0, 0.46, 0], [RB(0.46, 0.42, 0.06, 0.03), CANE, 0, 0.72, -0.22], [new THREE.BoxGeometry(0.035, 0.46, 0.035), OAK, -0.19, 0.23, -0.19], [new THREE.BoxGeometry(0.035, 0.46, 0.035), OAK, 0.19, 0.23, -0.19], [new THREE.BoxGeometry(0.035, 0.46, 0.035), OAK, -0.19, 0.23, 0.19], [new THREE.BoxGeometry(0.035, 0.46, 0.035), OAK, 0.19, 0.23, 0.19]], cx, z, side > 0 ? -Math.PI / 2 : Math.PI / 2);
    }
  });
  linearPendant(7.3, -15.4, 2.25, 2.4, "z", RH);
  pampas(7.3, -15.4, 0.55, 0.75);
  {
    const cx = 14.68, cz = -12.3;
    box(0.5, 2.3, 2.1, CHARCOAL, cx, 1.15, cz);
    const gl = add(new THREE.PlaneGeometry(2.0, 2.0), glassM, cx - 0.26, 1.2, cz, -Math.PI / 2);
    noShadow.add(gl);
    for (const y of [0.55, 1.05, 1.55, 2.05]) {
      box(0.36, 0.02, 1.9, OAK, cx - 0.02, y, cz);
      noShadow.add(box(0.02, 0.01, 1.8, ledM, cx - 0.18, y - 0.015, cz));
      for (let k = 0; k < 6; k++) cyl(0.035, 0.035, 0.28, mat(["#3a2a22", "#5c3b2a", "#2d3a2a"][k % 3], 0.2), cx - 0.02, y + 0.15, cz - 0.8 + k * 0.32, 12);
    }
  }
  floatingConsole("x", -20, 10, 4.2, 1, TRAV, 0.32, 0.3);
  olive(14.2, -19.2);
  pampas(5.7, -19.3, 1.1);

  /* projects: travertine plinths; the light under each object is the project's status */
  const shapes = [new THREE.IcosahedronGeometry(0.24, 0), new THREE.TorusKnotGeometry(0.15, 0.05, 90, 12), new THREE.SphereGeometry(0.2, 32, 16), new THREE.OctahedronGeometry(0.26, 0)];
  const rings: THREE.MeshBasicMaterial[] = [];
  const props = shapes.map((geo, i) => {
    const z = -12.6 - i * 1.6;
    box(0.7, 1.0, 0.7, TRAV, 23.9, 0.5, z);
    const rm = new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.8, toneMapped: false });
    disposables.push(rm);
    rings.push(rm);
    const ring = add(new THREE.RingGeometry(0.2, 0.3, 40), rm, 23.9, 1.006, z);
    ring.rotation.x = -Math.PI / 2;
    noShadow.add(ring);
    const pm = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.35, metalness: 0.2 });
    disposables.push(pm);
    return add(geo, pm, 23.9, 1.35, z);
  });
  {
    const parts: Part[] = [];
    [0, 0.45, 0.9, 1.35, 1.8].forEach((y) => parts.push([new THREE.BoxGeometry(2.2, 0.04, 0.36), OAK, 0, y + 0.02, 0]));
    for (const sx of [-1.1, 1.1]) parts.push([new THREE.BoxGeometry(0.04, 1.84, 0.36), OAK, sx, 0.92, 0]);
    const cols = ["#efe9df", "#d8ccb8", "#2e2b28", "#b9a58a", "#8b7a66"];
    for (let r = 0; r < 4; r++)
      for (let xx = -1.02; xx < 0.6; ) {
        const w = 0.04 + rnd() * 0.04, h = 0.26 + rnd() * 0.1;
        parts.push([new THREE.BoxGeometry(w, h, 0.24), mat(cols[Math.floor(rnd() * 5)], 0.8), xx + w / 2, r * 0.45 + 0.04 + h / 2, 0]);
        xx += w + 0.006;
      }
    group(parts, 22.6, -19.75, 0);
  }
  lounge(16.6, -11.6, Math.PI * 0.8);
  drumTable(17.6, -11.2, 0.24, 0.45, MARBLE);
  pampas(15.8, -19.3, 1.05);

  /* work: oak desk, leather chair, brass lamp, two folders */
  ovalTable(20, -29.0, 1.4, 0.48, 0.75, OAK);
  group([[RB(0.6, 0.12, 0.56, 0.05), LEATHER, 0, 0.48, 0], [RB(0.58, 0.6, 0.1, 0.05), LEATHER, 0, 0.85, 0.26], [new THREE.CylinderGeometry(0.03, 0.03, 0.42, 8), BLACK, 0, 0.21, 0], [new THREE.CylinderGeometry(0.3, 0.3, 0.03, 24), BLACK, 0, 0.02, 0]], 20, -28.2, 0);
  tableLamp(21.0, 0.75, -29.15);
  (["Resume", "Transcript"] as const).forEach((n, i) => {
    const x = 19.3 + i * 0.85;
    box(0.42, 0.02, 0.56, mat("#f7f3ec", 0.8), x, 0.765, -29.0, 0.06);
    const p = plate(0.42, 0.16, x, 0.777, -29.0, false, 0, true);
    p.mesh.rotation.set(-Math.PI / 2, 0, 0.06);
    p.ctx.fillStyle = "#f7f3ec";
    p.ctx.fillRect(0, 0, p.PW, p.PH);
    p.ctx.fillStyle = INK;
    p.ctx.font = `400 140px ${SERIF}`;
    p.ctx.textAlign = "center";
    p.ctx.fillText(n, p.PW / 2, p.PH * 0.72);
  });
  floorLamp(16.2, -29.2);
  olive(24.2, -20.9);
  rug(20, -27.2, 3.4, 2.6);
  lounge(23.6, -23.6, -Math.PI * 0.6);

  /* ---------- outside: travertine terrace, glass rail, infinity pool, the sea ---------- */
  const deckM = mat("#ffffff", 0.8, { map: rep(terraceCanvas, 46 / 4.8, 50 / 4.8) }, "deck");
  const deck = add(new THREE.PlaneGeometry(46, 50), deckM, 10, -0.02, -13);
  deck.rotation.x = -Math.PI / 2;
  box(46.4, 30, 50.4, PLASTER, 10, -15.1, -13);
  for (const [w, d, x, z, ry] of [[46, 0, 10, 12, 0], [46, 0, 10, -38, 0], [50, 0, -13, -13, Math.PI / 2], [50, 0, 33, -13, Math.PI / 2]] as number[][]) {
    noShadow.add(add(new THREE.PlaneGeometry(w + d, 1.05), glassM, x, 0.52, z, ry));
    if (ry) box(0.04, 0.03, w, BLACK, x, 1.05, z);
    else box(w, 0.03, 0.04, BLACK, x, 1.05, z);
  }
  {
    const poolM = new THREE.MeshStandardMaterial({ color: "#7cc3c9", roughness: 0.05, metalness: 0.1, envMapIntensity: 1.4 });
    disposables.push(poolM);
    const pool = add(new THREE.PlaneGeometry(16, 3.4), poolM, 5, -0.06, 4.6);
    pool.rotation.x = -Math.PI / 2;
    noShadow.add(pool);
    for (const lx of [16.6, 18.2]) group([[RB(0.7, 0.2, 1.9, 0.08), BOUCLE, 0, 0.25, 0], [RB(0.7, 0.12, 0.6, 0.05), BOUCLE, 0, 0.45, -0.75]], lx, 4.6, 0);
    drumTable(17.4, 6.4, 0.25, 0.42, TRAV);
  }
  [[-11, 10], [31, 10], [-11, -36], [31, -36], [31, -2], [-11, -20]].forEach(([px, pz]) => olive(px, pz, 1.25));

  {
    const W = 4096, H = 1024, [c, x] = cv(W, H, 1), hz = H * 0.54;
    let g = x.createLinearGradient(0, 0, 0, hz);
    ([[0, "#8fb4cf"], [0.45, "#c4d6df"], [0.8, "#ecdfcb"], [1, "#f6e3c6"]] as [number, string][]).forEach(([s, col]) => g.addColorStop(s, col));
    x.fillStyle = g;
    x.fillRect(0, 0, W, hz);
    const sx = W * 0.6, sy = hz - 70;
    const rg = x.createRadialGradient(sx, sy, 10, sx, sy, 520);
    rg.addColorStop(0, "rgba(255,246,222,.95)");
    rg.addColorStop(0.25, "rgba(255,226,180,.45)");
    rg.addColorStop(1, "rgba(255,220,170,0)");
    x.fillStyle = rg;
    x.fillRect(0, 0, W, hz);
    x.globalAlpha = 0.35;
    x.fillStyle = "#ffffff";
    for (let k = 0; k < 26; k++) {
      x.beginPath();
      x.ellipse(rnd() * W, hz * (0.2 + rnd() * 0.5), 160 + rnd() * 320, 12 + rnd() * 16, 0, 0, 7);
      x.fill();
    }
    x.globalAlpha = 1;
    // islands in the haze
    ([[0.08, 0.1, 60, "#9fb0b6"], [0.3, 0.07, 38, "#adbcc0"], [0.48, 0.12, 74, "#97a9b0"], [0.72, 0.05, 30, "#b6c3c4"], [0.86, 0.09, 52, "#a3b3b8"]] as [number, number, number, string][]).forEach(([cx, wFrac, ht, col]) => {
      const x0 = cx * W, w = wFrac * W;
      x.fillStyle = col;
      x.beginPath();
      x.moveTo(x0 - w / 2, hz);
      for (let i = 0; i <= 40; i++) {
        const t = i / 40, px = x0 - w / 2 + t * w;
        x.lineTo(px, hz - ht * Math.pow(Math.sin(Math.PI * t), 0.8) * (0.85 + 0.15 * Math.sin(t * 17)));
      }
      x.lineTo(x0 + w / 2, hz);
      x.fill();
    });
    g = x.createLinearGradient(0, hz, 0, H);
    ([[0, "#a7c0cb"], [0.15, "#86a8b7"], [0.6, "#6890a2"], [1, "#5b8496"]] as [number, string][]).forEach(([s, col]) => g.addColorStop(s, col));
    x.fillStyle = g;
    x.fillRect(0, hz, W, H - hz);
    x.fillStyle = "rgba(255,240,214,.5)";
    for (let yy = hz + 3, k = 0; yy < H * 0.85; yy += 5 + k * 0.5, k++) {
      const w = 160 - k * 2.2;
      if (w > 4) x.fillRect(sx - w / 2 + Math.sin(k * 1.7) * 14, yy, w, 2);
    }
    for (let k = 0; k < 900; k++) {
      x.fillStyle = `rgba(255,255,255,${0.05 + rnd() * 0.1})`;
      x.fillRect(rnd() * W, hz + rnd() * (H - hz), 6 + rnd() * 20, 1.5);
    }
    const pano = tex(c);
    pano.wrapS = THREE.RepeatWrapping;
    const pm = new THREE.MeshBasicMaterial({ map: pano, side: THREE.BackSide, toneMapped: false, fog: false });
    disposables.push(pm);
    const cylM = add(new THREE.CylinderGeometry(200, 200, 240, 96, 1, true), pm, 10, 1.6 + 240 * (0.5 - 0.54) * -1 + 0, -15);
    cylM.position.y = 1.6 - 240 * (0.46 - 0.5);
    cylM.rotation.y = 0.9;
    noShadow.add(cylM);
    const seaM = new THREE.MeshBasicMaterial({ color: "#5b8496", toneMapped: false });
    disposables.push(seaM);
    const sea = add(new THREE.CircleGeometry(205, 96), seaM, 10, -30.2, -15);
    sea.rotation.x = -Math.PI / 2;
    noShadow.add(sea);
  }

  /* ---------- wall boards: linen panels in a thin black frame ---------- */
  type Board = { m: THREE.Mesh; w: number; h: number; ctx: Ctx; PW: number; PH: number; t: THREE.CanvasTexture; draw: (x: Ctx, W: number, H: number, d: AptData) => void };
  const boards: Board[] = [];
  function board(draw: Board["draw"], w: number, h: number, x: number, y: number, z: number, ry: number) {
    const PW = 2048, PH = Math.round((PW * h) / w);
    const [c, ctx] = cv(PW, PH);
    const t = tex(c);
    const n = new THREE.Vector3(Math.sin(ry), 0, Math.cos(ry));
    const fr = box(w + 0.06, h + 0.06, 0.05, BLACK, x, y, z, ry);
    fr.position.addScaledVector(n, 0.13);
    const bm = new THREE.MeshBasicMaterial({ map: t, toneMapped: false, color: new THREE.Color(0.93, 0.93, 0.93) });
    disposables.push(bm);
    const m = add(new THREE.PlaneGeometry(w, h), bm, x, y, z, ry);
    m.position.addScaledVector(n, 0.158);
    noShadow.add(m);
    const b: Board = { m, w, h, ctx, PW, PH, t, draw };
    drawSkel(ctx, PW, PH);
    boards.push(b);
  }
  board(drawTasks, 5.6, 2.3, 15, 1.85, -5, -Math.PI / 2);
  board(drawSchedule, 5.6, 2.4, 10, 1.8, -20, 0);
  board(drawProjects, 5.6, 1.55, 25, 2.32, -15, -Math.PI / 2);
  board(drawWork, 5.6, 2.15, 20, 1.95, -30, 0);

  /* entrance wall: the opening view. `hero` picks one of the designs being
     compared; 0 is the current brass ITAI.OS letters over three counters. */
  type StatVal = [string, string];
  let drawHeroStats: (v: StatVal[]) => void;
  const hero = opts.hero ?? 0;
  if (hero === 1) {
    /* 1: gallery wall, a framed abstract canvas with a picture light, and the
       numbers set straight on the oak like a museum wall text */
    const AW = 2.5, AH = 1.6, AX = -0.55, AY = 1.68, AZ = -9.86;
    const [ac, ax] = cv(1024, Math.round((1024 * AH) / AW), 1);
    {
      const W = 1024, H = ac.height;
      ax.fillStyle = "#efe7db";
      ax.fillRect(0, 0, W, H);
      for (let i = 0; i < 9000; i++) {
        ax.fillStyle = `rgba(120,95,70,${Math.random() * 0.05})`;
        ax.fillRect(Math.random() * W, Math.random() * H, 1 + Math.random() * 2, 1);
      }
      const arch = (cx: number, base: number, w: number, h: number, c: string) => {
        ax.fillStyle = c;
        ax.beginPath();
        ax.moveTo(cx - w / 2, base);
        ax.lineTo(cx - w / 2, base - h + w / 2);
        ax.arc(cx, base - h + w / 2, w / 2, Math.PI, 0);
        ax.lineTo(cx + w / 2, base);
        ax.closePath();
        ax.fill();
      };
      arch(W * 0.38, H * 0.86, 300, 470, "#d9c2a3");
      arch(W * 0.6, H * 0.86, 240, 360, "#b98d68");
      ax.fillStyle = "#e9dccb";
      ax.fillRect(W * 0.18, H * 0.86, W * 0.64, 6);
      ax.fillStyle = "#3a312b";
      ax.beginPath();
      ax.arc(W * 0.7, H * 0.26, 46, 0, Math.PI * 2);
      ax.fill();
      ax.strokeStyle = "rgba(58,49,43,.55)";
      ax.lineWidth = 3;
      ax.beginPath();
      ax.moveTo(W * 0.22, H * 0.3);
      ax.bezierCurveTo(W * 0.32, H * 0.18, W * 0.44, H * 0.4, W * 0.52, H * 0.24);
      ax.stroke();
      // a white mount inside the frame
      ax.strokeStyle = "#f8f4ee";
      ax.lineWidth = 70;
      ax.strokeRect(0, 0, W, H);
    }
    const artM = new THREE.MeshStandardMaterial({ map: tex(ac), roughness: 0.95 });
    disposables.push(artM);
    const frameM = mat("#d4bd98", 0.6, {}, "frame");
    box(AW + 0.1, AH + 0.1, 0.05, frameM, AX, AY, AZ + 0.03);
    noShadow.add(add(new THREE.PlaneGeometry(AW, AH), artM, AX, AY, AZ + 0.062));
    // brass picture light above the frame
    box(1.3, 0.05, 0.07, BRASS, AX, AY + AH / 2 + 0.17, AZ + 0.2);
    box(0.02, 0.02, 0.2, BRASS, AX, AY + AH / 2 + 0.17, AZ + 0.1);
    const sp = new THREE.SpotLight(0xffdcb0, 9, 3.2, 0.75, 0.6, 1.6);
    sp.position.set(AX, AY + AH / 2 + 0.12, AZ + 0.32);
    sp.target.position.set(AX, AY - 0.2, AZ);
    scene.add(sp, sp.target);
    const sx = plate(1.8, 1.6, 2.1, AY, -9.85, true, 0, true, 1536);
    drawHeroStats = (v) => {
      const x = sx.ctx, W = sx.PW, H = sx.PH;
      x.clearRect(0, 0, W, H);
      v.forEach(([n, l], i) => {
        const y = H * (0.2 + i * 0.33);
        x.fillStyle = "#241c17";
        x.font = `400 300px ${SERIF}`;
        x.fillText(n, 40, y + 90);
        const nw = Math.max(x.measureText(n).width, 200);
        x.fillStyle = "#3a2e25";
        x.font = `500 92px ${SANS}`;
        wrap(x, l, W - nw - 130).forEach((t, k) => x.fillText(t, nw + 100, y + 20 + k * 104));
        if (i < 2) {
          x.fillStyle = "rgba(60,45,30,.4)";
          x.fillRect(40, y + 160, W - 80, 3);
        }
      });
      sx.t.needsUpdate = true;
    };
    pampas(-2.9, -9.68, 0.62, 0.49);
  } else if (hero === 2) {
    /* 2: a travertine arched niche, lit from inside, holding this week as a
       short list; a vase and a bowl on the console either side */
    const NW = 2.0, NH = 2.12, NX = 0.3, NB = 0.5, NZ = -9.9, R = 0.14;
    const archPath = (sh: THREE.Path, w: number, h: number) => {
      sh.moveTo(-w / 2, 0);
      sh.lineTo(-w / 2, h - w / 2);
      sh.absarc(0, h - w / 2, w / 2, Math.PI, 0, true);
      sh.lineTo(w / 2, 0);
      sh.lineTo(-w / 2, 0);
    };
    const outer = new THREE.Shape();
    archPath(outer, NW + R * 2, NH + R);
    const hole = new THREE.Path();
    archPath(hole, NW, NH);
    outer.holes.push(hole);
    const ring = new THREE.ExtrudeGeometry(outer, { depth: 0.16, bevelEnabled: true, bevelThickness: 0.012, bevelSize: 0.012, bevelSegments: 2, curveSegments: 40 });
    ring.scale(1, 1, 1);
    const travArch = mat("#ffffff", 0.75, { map: rep(travCanvas, 0.4, 0.4) }, "travArch");
    add(ring, travArch, NX, NB, NZ);
    // the niche's back: a lit plaster panel cut to the arch
    const inner = new THREE.Shape();
    archPath(inner, NW, NH);
    const [nc, nx] = cv(1024, Math.round((1024 * NH) / NW), 1);
    const nt = tex(nc);
    const nm = new THREE.MeshBasicMaterial({ map: nt, toneMapped: false });
    disposables.push(nm);
    const back = new THREE.ShapeGeometry(inner, 40);
    {
      const uv = back.attributes.uv as THREE.BufferAttribute;
      const pos = back.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, (pos.getX(i) + NW / 2) / NW, pos.getY(i) / NH);
    }
    noShadow.add(add(back, nm, NX, NB, NZ + 0.01));
    // LED strip hidden in the niche floor, a warm glow onto the wall
    noShadow.add(box(NW - 0.1, 0.012, 0.02, ledM, NX, NB + 0.012, NZ + 0.14));
    const pl = new THREE.PointLight(0xffd6a6, 2.2, 3.2, 2);
    pl.position.set(NX, NB + 1.2, NZ + 0.6);
    scene.add(pl);
    drawHeroStats = (v) => {
      const W = 1024, H = nc.height;
      const g = nx.createRadialGradient(W / 2, H * 0.92, 40, W / 2, H * 0.6, H * 0.8);
      g.addColorStop(0, "#fff4e2");
      g.addColorStop(0.55, "#efe2cf");
      g.addColorStop(1, "#d9c6ac");
      nx.fillStyle = g;
      nx.fillRect(0, 0, W, H);
      const e = nx.createLinearGradient(0, 0, W, 0);
      e.addColorStop(0, "rgba(90,65,40,.22)");
      e.addColorStop(0.12, "rgba(90,65,40,0)");
      e.addColorStop(0.88, "rgba(90,65,40,0)");
      e.addColorStop(1, "rgba(90,65,40,.22)");
      nx.fillStyle = e;
      nx.fillRect(0, 0, W, H);
      nx.textAlign = "center";
      nx.fillStyle = "#8b6a47";
      nx.font = `italic 400 110px ${SERIF}`;
      nx.fillText("this week", W / 2, H * 0.3);
      v.forEach(([n, l], i) => {
        const y = H * (0.46 + i * 0.17);
        nx.fillStyle = "#241c17";
        nx.font = `400 180px ${SERIF}`;
        nx.textAlign = "right";
        nx.fillText(n, W * 0.33, y + 58);
        nx.textAlign = "left";
        nx.fillStyle = "#3f3329";
        nx.font = `500 50px ${SANS}`;
        const ls = wrap(nx, l, W * 0.52);
        ls.forEach((t, k) => nx.fillText(t, W * 0.38, y + 18 - (ls.length - 1) * 30 + k * 60));
        if (i < 2) {
          nx.fillStyle = "rgba(90,65,40,.3)";
          nx.fillRect(W * 0.14, y + 98, W * 0.72, 2);
        }
      });
      nx.textAlign = "left";
      nt.needsUpdate = true;
    };
    pampas(-2.6, -9.68, 0.6, 0.49);
    add(new THREE.SphereGeometry(0.2, 32, 16, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), mat("#2f2a26", 0.5, {}, "bowl"), 2.6, 0.69, -9.68);
    box(0.5, 0.05, 0.34, mat("#cbb79c", 0.8, {}, "book1"), 2.6, 0.515, -9.68, 0.1);
    box(0.44, 0.04, 0.3, mat("#3d3530", 0.7, {}, "book2"), 2.6, 0.56, -9.68, -0.05);
  } else if (hero === 3) {
    /* 3: no plates at all, thin brass numerals set into the oak, with brass
       rules between them and a quiet signature above */
    const sx = plate(6.6, 1.75, 0.3, 1.6, -9.85, true, 0, true, 3072);
    for (const dx of [-1.12, 1.12]) box(0.012, 0.72, 0.012, BRASS, 0.3 + dx, 1.38, -9.84);
    drawHeroStats = (v) => {
      const x = sx.ctx, W = sx.PW, H = sx.PH;
      x.clearRect(0, 0, W, H);
      const gold = () => {
        const g = x.createLinearGradient(0, H * 0.25, 0, H * 0.85);
        g.addColorStop(0, "#d9bd84");
        g.addColorStop(0.6, "#a8834f");
        g.addColorStop(1, "#86663b");
        return g;
      };
      x.textAlign = "center";
      x.fillStyle = gold();
      x.font = `italic 400 110px ${SERIF}`;
      x.fillText("Itai · os", W / 2, H * 0.17);
      x.fillStyle = "rgba(168,131,79,.8)";
      x.fillRect(W / 2 - 70, H * 0.23, 140, 3);
      v.forEach(([n, l], i) => {
        const cx = W * (0.16 + i * 0.34);
        x.save();
        x.shadowColor = "rgba(40,25,10,.35)";
        x.shadowBlur = 6;
        x.shadowOffsetY = 3;
        x.fillStyle = gold();
        x.font = `400 380px ${SERIF}`;
        x.fillText(n, cx, H * 0.66);
        x.restore();
        x.fillStyle = "#4a3a2c";
        x.font = `500 40px ${SANS}`;
        (x as Ctx & { letterSpacing?: string }).letterSpacing = "7px";
        x.fillText(l.toUpperCase(), cx, H * 0.8);
        (x as Ctx & { letterSpacing?: string }).letterSpacing = "0px";
      });
      x.textAlign = "left";
      sx.t.needsUpdate = true;
    };
    pampas(-3.1, -9.68, 0.62, 0.49);
    pampas(3.4, -9.68, 0.5, 0.49);
  } else {
    /* 0: brass ITAI.OS letters and three travertine counters on the oak wall */
    const p = plate(3.4, 0.7, 0, 2.3, -9.85, true, 0, false);
    const x = p.ctx;
    x.font = `600 190px ${HEAD}`;
    (x as Ctx & { letterSpacing?: string }).letterSpacing = "28px";
    const s = "ITAI.OS", w = x.measureText(s).width, X = (p.PW - w) / 2;
    const g = x.createLinearGradient(0, 0, 0, p.PH);
    g.addColorStop(0, "#f1dcaa");
    g.addColorStop(0.55, "#c19a5b");
    g.addColorStop(1, "#9a7440");
    x.shadowColor = "rgba(40,25,10,.45)";
    x.shadowBlur = 14;
    x.shadowOffsetY = 8;
    x.fillStyle = g;
    x.fillText(s, X, p.PH * 0.8);
    const statPlates = [plate(2.2, 0.95, -2.5, 1.18, -9.85, true), plate(2.2, 0.95, 0, 1.18, -9.85, true), plate(2.2, 0.95, 2.5, 1.18, -9.85, true)];
    drawHeroStats = (v) =>
      statPlates.forEach((p, i) => {
        drawStat(p.ctx, p.PW, p.PH, v[i][0], v[i][1]);
        p.t.needsUpdate = true;
      });
  }

  /* ---------- camera film: right, left, right, left through the apartment ---------- */
  const D = Math.PI / 180;
  let KEYS: Key[] = [];
  let KT: number[][] = [];
  function buildKeys(port: boolean) {
    const ov = port ? [10, 52, 8, 0, -1.2] : [10, 36, 16, 0, -1.0];
    const raw: number[][] = [
      [0, 0, 1.6, -2.2, port ? 0 : 13, 0.12, 1],
      [0.7, 2.3, 1.6, -4.4, -55, 0.06, 0],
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

  scene.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    const basic = o.material instanceof THREE.MeshBasicMaterial;
    o.castShadow = !basic && !noShadow.has(o) && !(o.material as THREE.Material).transparent;
    o.receiveShadow = !basic;
  });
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
    drawHeroStats(vals.map(([n, l]) => [d.ready ? n : "–", l]));
  }
  // The schedule board's "now" line moves with the clock.
  const nowTimer = window.setInterval(() => {
    if (data?.ready) {
      const b = boards[1];
      b.draw(b.ctx, b.PW, b.PH, data);
      b.t.needsUpdate = true;
    }
  }, 60_000);

  let composer: EffectComposer | null = null;
  let gtao: GTAOPass | null = null;
  if (!mobile) {
    composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    gtao = new GTAOPass(scene, camera, 512, 512);
    gtao.updateGtaoMaterial({ radius: 0.45, distanceExponent: 1.5, thickness: 1.2, scale: 1.1, samples: 12 });
    gtao.blendIntensity = 0.9;
    composer.addPass(gtao);
    composer.addPass(new OutputPass());
    for (const b of boards) (b.m.material as THREE.MeshBasicMaterial).color.setScalar(1.06);
    floorLabels.forEach((m) => m.color.setScalar(1));
  }
  function resize(w: number, h: number) {
    renderer.setSize(w, h, false);
    composer?.setSize(w, h);
    composer?.setPixelRatio(renderer.getPixelRatio());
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
    floorLabels.forEach((m) => (m.opacity = 0.8 * ov));
    const t = nowMs / 1000;
    props.forEach((m, i) => {
      const p = data?.projects[i];
      m.visible = Boolean(p);
      rings[i].opacity = p ? 0.85 : 0;
      if (!p) return;
      m.rotation.y = t * (0.3 + i * 0.07);
      const mt = m.material as THREE.MeshStandardMaterial;
      mt.wireframe = p.status === "idea";
      mt.color.set(p.status === "paused" ? "#9a8c7c" : p.status === "shipped" ? "#d8b678" : "#f3eee6");
      mt.metalness = p.status === "shipped" ? 0.9 : 0.2;
      mt.roughness = p.status === "shipped" ? 0.25 : 0.4;
      const col = PROJECT_STATUS[p.status][1];
      rings[i].color.set(col).multiplyScalar(p.status === "building" ? 1.2 + 0.5 * Math.sin(t * 2.4) : 1.3);
    });
    if (composer) composer.render();
    else renderer.render(scene, camera);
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
    gtao?.dispose();
    composer?.dispose();
    shapes.forEach((g) => g.dispose());
    renderer.dispose();
  }
  return { setData, resize, render, boardRect, dispose };
}
