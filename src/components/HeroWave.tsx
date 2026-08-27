"use client";

import { useEffect, useRef } from "react";

type Band = {
  cycles: number;
  ampR: number;
  speed: number;
  phase: number;
  yBase: number;
  width: number;
  blur: number;
  alpha: number;
};

// Thick lit ribbon: several stacked bands sharing one curve (phase-linked)
// at different weight/blur, from a huge soft glow down to a crisp core.
const BANDS: Band[] = [
  { cycles: 1.05, ampR: 0.17, speed: 0.34, phase: 0.0, yBase: 0.42, width: 280, blur: 90, alpha: 0.3 },
  { cycles: 1.05, ampR: 0.17, speed: 0.34, phase: 0.0, yBase: 0.42, width: 120, blur: 40, alpha: 0.42 },
  { cycles: 1.05, ampR: 0.17, speed: 0.34, phase: 0.0, yBase: 0.42, width: 46, blur: 16, alpha: 0.6 },
  { cycles: 1.05, ampR: 0.17, speed: 0.34, phase: 0.0, yBase: 0.42, width: 16, blur: 4, alpha: 0.92 },
  { cycles: 0.85, ampR: 0.11, speed: 0.5, phase: 2.4, yBase: 0.32, width: 30, blur: 16, alpha: 0.34 },
];

type Particle = {
  x: number;
  y: number;
  r: number;
  base: number;
  twSpeed: number;
  twPhase: number;
};

export default function HeroWave() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const heroRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const hero = canvas?.closest("section");
    if (!canvas || !hero) return;
    heroRef.current = hero as HTMLElement;

    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduceMotion) return;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let W = 0;
    let H = 0;
    const DPR = Math.min(window.devicePixelRatio || 1, 2);
    let running = false;
    let rafId = 0;
    let lastScrollY = window.scrollY;
    let velocity = 0;
    let particles: Particle[] = [];

    function makeParticles() {
      const count = Math.min(220, Math.max(90, Math.round((W * H) / 9000)));
      particles = Array.from({ length: count }, () => ({
        x: Math.random() * W,
        y: Math.random() * H,
        r: 0.6 + Math.random() * 1.6,
        base: 0.15 + Math.random() * 0.55,
        twSpeed: 0.3 + Math.random() * 0.9,
        twPhase: Math.random() * Math.PI * 2,
      }));
    }

    function resize() {
      const h = heroRef.current!;
      W = h.clientWidth;
      H = h.clientHeight;
      canvas!.width = Math.round(W * DPR);
      canvas!.height = Math.round(H * DPR);
      canvas!.style.width = W + "px";
      canvas!.style.height = H + "px";
      ctx!.setTransform(DPR, 0, 0, DPR, 0, 0);
      makeParticles();
    }

    function draw(tSec: number) {
      ctx!.clearRect(0, 0, W, H);

      const heroTop = heroRef.current!.getBoundingClientRect().top;
      const progress = Math.min(Math.max(-heroTop / (H * 0.85), 0), 1);
      const fade = 1 - progress;
      if (fade <= 0.01) return;

      velocity *= 0.92;
      const kick = 1 + Math.min(Math.abs(velocity) * 0.035, 0.8);

      BANDS.forEach((b) => {
        const freq = (b.cycles * Math.PI * 2) / W;
        const amp = H * b.ampR * kick;
        const yb = H * b.yBase + progress * 50;
        ctx!.beginPath();
        for (let x = 0; x <= W; x += 8) {
          const y =
            yb + Math.sin(x * freq + tSec * b.speed + b.phase + lastScrollY * 0.0012) * amp;
          if (x === 0) ctx!.moveTo(x, y);
          else ctx!.lineTo(x, y);
        }
        const grad = ctx!.createLinearGradient(0, 0, W, 0);
        grad.addColorStop(0, "rgba(255,255,255,0)");
        grad.addColorStop(0.18, `rgba(255,255,255,${(b.alpha * fade * 0.6).toFixed(3)})`);
        grad.addColorStop(0.5, `rgba(255,255,255,${(b.alpha * fade).toFixed(3)})`);
        grad.addColorStop(0.82, `rgba(255,255,255,${(b.alpha * fade * 0.6).toFixed(3)})`);
        grad.addColorStop(1, "rgba(255,255,255,0)");
        ctx!.strokeStyle = grad;
        ctx!.lineWidth = b.width;
        ctx!.lineCap = "round";
        ctx!.filter = b.blur ? `blur(${b.blur}px)` : "none";
        ctx!.stroke();
      });
      ctx!.filter = "none";

      particles.forEach((p) => {
        const a = p.base * fade * (0.55 + 0.45 * Math.sin(tSec * p.twSpeed + p.twPhase));
        ctx!.beginPath();
        ctx!.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx!.fillStyle = `rgba(255,255,255,${a.toFixed(3)})`;
        ctx!.fill();
      });
    }

    function loop(tMs: number) {
      draw(tMs / 1000);
      if (running) rafId = requestAnimationFrame(loop);
    }
    function start() {
      if (!running) {
        running = true;
        rafId = requestAnimationFrame(loop);
      }
    }
    function stop() {
      running = false;
      if (rafId) cancelAnimationFrame(rafId);
    }

    resize();
    window.addEventListener("resize", resize);
    const onScroll = () => {
      const sy = window.scrollY;
      velocity = sy - lastScrollY;
      lastScrollY = sy;
    };
    document.addEventListener("scroll", onScroll, { passive: true });

    let io: IntersectionObserver | undefined;
    if ("IntersectionObserver" in window) {
      io = new IntersectionObserver(
        (entries) => entries.forEach((en) => (en.isIntersecting ? start() : stop())),
        { threshold: 0 }
      );
      io.observe(hero);
    } else {
      start();
    }

    return () => {
      stop();
      window.removeEventListener("resize", resize);
      document.removeEventListener("scroll", onScroll);
      io?.disconnect();
    };
  }, []);

  return <canvas className="heroWave" ref={canvasRef} aria-hidden="true" />;
}
