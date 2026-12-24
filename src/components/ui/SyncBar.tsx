"use client";

import { useState } from "react";

// Turns the button it sits in into a progress bar while `pending` is true.
// Server actions don't report progress, so it eases toward about 85% and
// closes the rest of the way when the answer arrives.
export default function SyncBar({ pending }: { pending: boolean }) {
  const [prev, setPrev] = useState(pending);
  const [phase, setPhase] = useState<"idle" | "run" | "done">(pending ? "run" : "idle");
  if (prev !== pending) {
    setPrev(pending);
    setPhase(pending ? "run" : "done");
  }
  return <span className={`syncBar ${phase}`} aria-hidden="true" />;
}
