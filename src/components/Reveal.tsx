"use client";

import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";

export default function Reveal({
  children,
  delayed = false,
}: {
  children: ReactNode;
  delayed?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  // Lazy initial state (not an effect) for the no-IntersectionObserver
  // fallback, since that's a one-time environment check, not something that
  // changes after mount.
  const [visible, setVisible] = useState(
    () => typeof window !== "undefined" && !("IntersectionObserver" in window)
  );

  useEffect(() => {
    const el = ref.current;
    if (!el || visible) return;

    const io = new IntersectionObserver(
      (entries) => {
        entries.forEach((en) => {
          if (en.isIntersecting) {
            setVisible(true);
            io.unobserve(en.target);
          }
        });
      },
      { threshold: 0.15, rootMargin: "0px 0px -8% 0px" }
    );
    io.observe(el);

    // Safety net: a fast anchor-nav jump can skip past this element before
    // the observer ever samples it mid-transit, leaving it stuck hidden.
    let ticking = false;
    const catchUp = () => {
      ticking = false;
      if (!el) return;
      const r = el.getBoundingClientRect();
      if (r.top < window.innerHeight * 1.15) {
        setVisible(true);
        io.unobserve(el);
      }
    };
    const schedule = () => {
      if (!ticking) {
        ticking = true;
        requestAnimationFrame(catchUp);
      }
    };
    document.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    catchUp();

    return () => {
      io.disconnect();
      document.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
    };
  }, [visible]);

  return (
    <div
      ref={ref}
      style={{
        opacity: visible ? 1 : 0,
        transform: visible ? "none" : "translateY(26px)",
        transitionProperty: "opacity, transform",
        transitionDuration: "0.9s",
        transitionTimingFunction: "cubic-bezier(.16,1,.3,1)",
        transitionDelay: delayed ? "0.1s" : "0s",
      }}
    >
      {children}
    </div>
  );
}
