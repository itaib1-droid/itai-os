"use client";

import { useEffect, useRef, useState } from "react";
import type { CSSProperties, ReactNode } from "react";

// A delete button you press and hold (about 0.8 s) instead of click, so one
// stray tap can't remove something. Letting go early cancels. Keyboard: hold
// Enter or Space.
export default function HoldButton({
  onConfirm,
  label,
  className = "",
  children,
  disabled = false,
  duration = 800,
}: {
  onConfirm: () => void;
  label: string;
  className?: string;
  children: ReactNode;
  disabled?: boolean;
  duration?: number;
}) {
  const [holding, setHolding] = useState(false);
  const timer = useRef<number | undefined>(undefined);

  const cancel = () => {
    window.clearTimeout(timer.current);
    timer.current = undefined;
    setHolding(false);
  };
  const start = () => {
    if (disabled || timer.current !== undefined) return;
    setHolding(true);
    timer.current = window.setTimeout(() => {
      timer.current = undefined;
      setHolding(false);
      onConfirm();
    }, duration);
  };
  useEffect(() => () => window.clearTimeout(timer.current), []);

  return (
    <button
      type="button"
      className={`${className} holdBtn${holding ? " holding" : ""}`}
      aria-label={`${label} (press and hold)`}
      title="Press and hold to delete"
      disabled={disabled}
      style={{ "--hold": `${duration}ms` } as CSSProperties}
      onPointerDown={(e) => {
        e.preventDefault();
        e.stopPropagation();
        start();
      }}
      onPointerUp={cancel}
      onPointerLeave={cancel}
      onPointerCancel={cancel}
      onKeyDown={(e) => {
        if ((e.key === "Enter" || e.key === " ") && !e.repeat) {
          e.preventDefault();
          start();
        }
      }}
      onKeyUp={(e) => {
        if (e.key === "Enter" || e.key === " ") cancel();
      }}
      onClick={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.preventDefault()}
    >
      <span>{children}</span>
    </button>
  );
}
