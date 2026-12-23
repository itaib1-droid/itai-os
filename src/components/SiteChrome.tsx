"use client";

import { useEffect, useRef, useState } from "react";

const SECTIONS = [
  { id: "top", label: "Top" },
  { id: "tasks", label: "Tasks" },
  { id: "schedule", label: "Schedule" },
  { id: "projects", label: "Projects" },
  { id: "work", label: "Work" },
];

const NAV_LINKS = SECTIONS.slice(1);

function useClock() {
  const [text, setText] = useState("—");
  useEffect(() => {
    const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
    const pad = (n: number) => String(n).padStart(2, "0");
    const tick = () => {
      const now = new Date();
      setText(`${days[now.getDay()]} · ${pad(now.getHours())}:${pad(now.getMinutes())}`);
    };
    tick();
    const id = setInterval(tick, 30_000);
    return () => clearInterval(id);
  }, []);
  return text;
}

export default function SiteChrome() {
  const [scrolled, setScrolled] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [active, setActive] = useState("top");
  const clock = useClock();
  const navRef = useRef<HTMLElement>(null);
  const pillRef = useRef<HTMLSpanElement>(null);

  // In the 3D apartment the sections are pinned panels, so the apartment
  // tells us which room the camera is in.
  useEffect(() => {
    const onRoom = (e: Event) => setActive(String((e as CustomEvent).detail));
    window.addEventListener("apt:room", onRoom);
    return () => window.removeEventListener("apt:room", onRoom);
  }, []);

  // One pill that glides to the active link.
  useEffect(() => {
    const place = () => {
      const pill = pillRef.current;
      const a = navRef.current?.querySelector<HTMLElement>("a.active");
      if (!pill) return;
      if (!a) {
        pill.style.opacity = "0";
        return;
      }
      pill.style.opacity = "1";
      pill.style.transform = `translateX(${a.offsetLeft}px)`;
      pill.style.width = `${a.offsetWidth}px`;
    };
    place();
    window.addEventListener("resize", place);
    return () => window.removeEventListener("resize", place);
  }, [active]);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    document.addEventListener("scroll", onScroll, { passive: true });
    return () => document.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    if (!("IntersectionObserver" in window)) return;
    const targets = SECTIONS.map((s) => document.getElementById(s.id)).filter(
      (el): el is HTMLElement => Boolean(el)
    );
    const io = new IntersectionObserver(
      (entries) => {
        if (document.documentElement.classList.contains("apt3d")) return;
        entries.forEach((en) => {
          if (en.isIntersecting) setActive(en.target.id);
        });
      },
      { threshold: 0, rootMargin: "-45% 0px -50% 0px" }
    );
    targets.forEach((t) => io.observe(t));
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    const onResize = () => {
      if (window.innerWidth >= 861) setMenuOpen(false);
    };
    document.addEventListener("keydown", onKey);
    window.addEventListener("resize", onResize);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", onResize);
      document.body.style.overflow = "";
    };
  }, [menuOpen]);

  return (
    <>
      <header className={`siteHeader${scrolled ? " scrolled" : ""}`}>
        <a className="logo" href="#top" aria-label="Itai — home">
          <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
            <g stroke="currentColor" strokeWidth="1.6">
              <line x1="12" y1="12" x2="12" y2="4" opacity="0.45" />
              <line x1="12" y1="12" x2="20" y2="12" opacity="0.45" />
              <line x1="12" y1="12" x2="12" y2="20" opacity="0.45" />
              <line x1="12" y1="12" x2="4" y2="12" opacity="0.45" />
            </g>
            <circle cx="12" cy="12" r="3" fill="currentColor" />
            <circle cx="12" cy="4" r="1.5" fill="currentColor" />
            <circle cx="20" cy="12" r="1.5" fill="currentColor" />
            <circle cx="12" cy="20" r="1.5" fill="currentColor" />
            <circle cx="4" cy="12" r="1.5" fill="currentColor" />
          </svg>
          Itai<span className="logoSuffix">.os</span>
        </a>

        <nav className="siteNav" aria-label="Primary" ref={navRef}>
          <span className="navPill" ref={pillRef} aria-hidden="true" />
          {NAV_LINKS.map((s) => (
            <a key={s.id} href={`#${s.id}`} className={active === s.id ? "active" : ""}>
              {s.label}
            </a>
          ))}
        </nav>

        <div className="clockChip">
          <span className="clockDot" />
          <span>{clock}</span>
        </div>

        <button
          className={`burger${menuOpen ? " open" : ""}`}
          aria-controls="mobile-nav"
          aria-expanded={menuOpen}
          aria-label={menuOpen ? "Close menu" : "Open menu"}
          onClick={() => setMenuOpen((v) => !v)}
        >
          <span className="burgerBar1" />
          <span className="burgerBar2" />
          <span className="burgerBar3" />
        </button>
      </header>

      <div
        className={`menuBackdrop${menuOpen ? " open" : ""}`}
        onClick={(e) => {
          if (e.target === e.currentTarget) setMenuOpen(false);
        }}
      >
        <nav
          id="mobile-nav"
          aria-label="Mobile"
          className={`mobileNav${menuOpen ? " open" : ""}`}
        >
          {NAV_LINKS.map((s) => (
            <a key={s.id} href={`#${s.id}`} onClick={() => setMenuOpen(false)}>
              {s.label}
            </a>
          ))}
        </nav>
      </div>

      <nav className="dotnav" aria-label="Section navigation">
        {SECTIONS.map((s) => (
          <a
            key={s.id}
            href={`#${s.id}`}
            data-label={s.label}
            className={active === s.id ? "active" : ""}
          />
        ))}
      </nav>
    </>
  );
}
