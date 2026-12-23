"use client";

import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import HoldButton from "./HoldButton";

export type PopItem = {
  label: string;
  onSelect?: () => void;
  href?: string;
  dot?: string;
  /** A destructive item: it fires only after a press and hold. */
  hold?: boolean;
  active?: boolean;
};

const MENU_W = 220;
const ITEM_H = 40;

// A small menu that grows out of the button that opened it, and opens the
// other way when there's no room below or to the right.
export default function PopMenu({
  label,
  trigger,
  items,
  className = "cardIconBtn",
  title,
  disabled = false,
}: {
  label: string;
  trigger: ReactNode;
  items: PopItem[];
  className?: string;
  title?: string;
  disabled?: boolean;
}) {
  const [pos, setPos] = useState<{ left: number; top: number; origin: string } | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const open = pos !== null;

  function toggle() {
    if (open || !btn.current) {
      setPos(null);
      return;
    }
    const r = btn.current.getBoundingClientRect();
    const mh = items.length * ITEM_H + (title ? 34 : 0) + 12;
    const right = r.left + MENU_W > window.innerWidth - 12;
    const up = r.bottom + mh > window.innerHeight - 12 && r.top - mh > 12;
    setPos({
      left: right ? Math.max(12, r.right - MENU_W) : r.left,
      top: up ? r.top - mh - 6 : r.bottom + 6,
      origin: `${right ? "100%" : "0"} ${up ? "100%" : "0"}`,
    });
  }

  useEffect(() => {
    if (!open) return;
    const close = () => setPos(null);
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!menu.current?.contains(t) && !btn.current?.contains(t)) close();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        close();
        btn.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    window.addEventListener("scroll", close, { capture: true, passive: true });
    window.addEventListener("resize", close);
    menu.current?.querySelector<HTMLElement>("button, a")?.focus({ preventScroll: true });
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("scroll", close, { capture: true });
      window.removeEventListener("resize", close);
    };
  }, [open]);

  const pick = (it: PopItem) => {
    setPos(null);
    it.onSelect?.();
  };

  return (
    <>
      <button
        ref={btn}
        type="button"
        className={className}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open}
        disabled={disabled}
        onClick={(e) => {
          e.stopPropagation();
          toggle();
        }}
      >
        {trigger}
      </button>
      {open &&
        createPortal(
          <div ref={menu} className="popMenu" role="menu" style={{ left: pos.left, top: pos.top, width: MENU_W, transformOrigin: pos.origin }}>
            {title && <div className="popMenuTitle">{title}</div>}
            {items.map((it) => {
              const inner = (
                <>
                  {it.dot && <i style={{ background: it.dot }} />}
                  {it.label}
                </>
              );
              if (it.hold)
                return (
                  <HoldButton key={it.label} label={it.label} className="popItem danger" onConfirm={() => pick(it)}>
                    {inner} · hold
                  </HoldButton>
                );
              if (it.href)
                return (
                  <a key={it.label} role="menuitem" className="popItem" href={it.href} target="_blank" rel="noopener noreferrer" onClick={() => setPos(null)}>
                    {inner} ↗
                  </a>
                );
              return (
                <button key={it.label} type="button" role="menuitem" className={`popItem${it.active ? " active" : ""}`} onClick={() => pick(it)}>
                  {inner}
                </button>
              );
            })}
          </div>,
          document.body
        )}
    </>
  );
}
