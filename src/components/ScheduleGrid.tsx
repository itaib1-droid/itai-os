"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import type { PointerEvent as ReactPointerEvent } from "react";
import HoldButton from "@/components/ui/HoldButton";
import { addEvent, deleteEvent, updateEvent } from "@/app/actions";
import type { Event } from "@/generated/prisma/client";
import { localFieldsToIso, nextWholeHour, toDatetimeLocalValue } from "@/lib/formDates";

const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const HOUR_H = 54;
const SNAP = 0.25; // drag snaps to 15 minutes
const CATEGORY_CLASS: Record<string, string> = {
  lecture: "evLecture",
  tutorial: "evTutorial",
  exam: "evExam",
  study: "evStudy",
  workout: "evWorkout",
  meal: "evMeal",
  friends: "evFriends",
  partner: "evPartner",
  personal: "evPersonal",
  other: "evOther",
};

// Single source of truth for the legend and the category dropdown, so the two
// can't drift apart as categories are added.
const CATEGORIES: Array<{ value: string; label: string; varName: string }> = [
  { value: "lecture", label: "Lecture", varName: "--c-lecture" },
  { value: "tutorial", label: "Tutorial", varName: "--c-tutorial" },
  { value: "exam", label: "Exam", varName: "--c-exam" },
  { value: "study", label: "Study", varName: "--c-study" },
  { value: "workout", label: "Workout", varName: "--c-workout" },
  { value: "meal", label: "Meal", varName: "--c-meal" },
  { value: "friends", label: "Friends", varName: "--c-friends" },
  { value: "partner", label: "Partner", varName: "--c-partner" },
  { value: "personal", label: "Personal", varName: "--c-personal" },
  { value: "other", label: "Other", varName: "--muted" },
];

// Comparable YYYYMMDD number for a calendar day. All-day events are stored as
// UTC-midnight date markers, so their day must be read in UTC — reading it in
// local time shifts it by a day for any non-zero offset, which previously made
// every all-day event render on two dates. Timed events are real instants and
// are read locally, as intended.
function dayKey(d: Date, utc = false): number {
  return utc
    ? d.getUTCFullYear() * 10000 + d.getUTCMonth() * 100 + d.getUTCDate()
    : d.getFullYear() * 10000 + d.getMonth() * 100 + d.getDate();
}

function startOfWeek(d: Date) {
  const s = new Date(d);
  s.setHours(0, 0, 0, 0);
  s.setDate(s.getDate() - s.getDay());
  return s;
}


// Brings an element into view inside its own scrolling panel. In the 3D
// apartment the section is a fixed panel with its own scroll, and scrolling the
// page would move the camera, so only the nearest scrolling ancestor moves.
function revealInPanel(el: HTMLElement | null) {
  if (!el) return;
  let p = el.parentElement;
  while (p && p !== document.body) {
    const oy = getComputedStyle(p).overflowY;
    if ((oy === "auto" || oy === "scroll") && p.scrollHeight > p.clientHeight) {
      const r = el.getBoundingClientRect(), pr = p.getBoundingClientRect();
      if (r.bottom > pr.bottom - 12 || r.top < pr.top + 12) p.scrollTo({ top: p.scrollTop + r.top - pr.top - pr.height / 3 });
      return;
    }
    p = p.parentElement;
  }
  if (!document.documentElement.classList.contains("apt3d")) el.scrollIntoView({ block: "nearest", behavior: "smooth" });
}

type Draft = { day: number; start: number; end: number };

function EventForm({
  event,
  onDone,
  sameTitleCount = 0,
  defaultStart,
  defaultEnd,
}: {
  event?: Event;
  onDone: () => void;
  sameTitleCount?: number;
  defaultStart?: Date;
  defaultEnd?: Date;
}) {
  const [pending, startTransition] = useTransition();
  const formRef = useRef<HTMLFormElement>(null);
  const startRef = useRef<HTMLInputElement>(null);
  const endRef = useRef<HTMLInputElement>(null);
  // New events start filled in: the dragged slot, or the next whole hour for an hour.
  const [start0] = useState(() => event?.startsAt ?? defaultStart ?? nextWholeHour());
  const [end0] = useState(() => event?.endsAt ?? defaultEnd ?? new Date(start0.getTime() + 3600_000));
  const lastStart = useRef(toDatetimeLocalValue(start0));

  useEffect(() => {
    revealInPanel(formRef.current);
    formRef.current?.querySelector<HTMLInputElement>("input[name=title]")?.focus({ preventScroll: true });
  }, []);

  // Moving the start keeps the event's length, the way calendar apps do.
  const onStartChange = () => {
    const s = startRef.current, e = endRef.current;
    if (!s?.value || !e?.value) return;
    const prev = new Date(lastStart.current).getTime();
    const len = new Date(e.value).getTime() - prev;
    lastStart.current = s.value;
    if (Number.isFinite(len) && len > 0) e.value = toDatetimeLocalValue(new Date(new Date(s.value).getTime() + len));
  };

  return (
    <form
      ref={formRef}
      className="addForm"
      action={(formData) => {
        localFieldsToIso(formData, ["startsAt", "endsAt"]);
        startTransition(async () => {
          if (event) await updateEvent(event.id, formData);
          else await addEvent(formData);
          onDone();
        });
      }}
    >
      <input
        type="text"
        name="title"
        placeholder="What is it?"
        required
        disabled={pending}
        defaultValue={event?.title}
      />
      <select name="category" defaultValue={event?.category ?? "other"} disabled={pending}>
        {CATEGORIES.map((c) => (
          <option key={c.value} value={c.value}>
            {c.label}
          </option>
        ))}
      </select>
      <input
        type="datetime-local"
        name="startsAt"
        ref={startRef}
        required
        disabled={pending}
        defaultValue={toDatetimeLocalValue(start0)}
        onChange={onStartChange}
      />
      <input
        type="datetime-local"
        name="endsAt"
        ref={endRef}
        required
        disabled={pending}
        defaultValue={toDatetimeLocalValue(end0)}
      />
      {event && sameTitleCount > 1 && (
        <label className="applyAllLabel">
          <input type="checkbox" name="applyToAll" disabled={pending} />
          Apply category to all {sameTitleCount} events named “{event.title}”
        </label>
      )}
      <button type="submit" className="btn btnSolid btnSmall" disabled={pending}>
        {event ? "Save" : "Add"}
      </button>
      <button type="button" className="btn btnGhost btnSmall" onClick={onDone} disabled={pending}>
        Cancel
      </button>
    </form>
  );
}

function EventBlock({
  ev,
  startHour,
  onEdit,
}: {
  ev: Event;
  startHour: number;
  onEdit: (ev: Event) => void;
}) {
  const [pending, startTransition] = useTransition();
  const startH = ev.startsAt.getHours() + ev.startsAt.getMinutes() / 60;
  // An event that runs past midnight is drawn to the bottom of its first day.
  const endsLater = dayKey(ev.endsAt) > dayKey(ev.startsAt);
  const endH = endsLater ? 24 : ev.endsAt.getHours() + ev.endsAt.getMinutes() / 60;
  const top = (startH - startHour) * HOUR_H;
  const height = Math.max((endH - startH) * HOUR_H - 4, 22);
  const time = (d: Date) => d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });

  return (
    <div
      className={`calEvent ${CATEGORY_CLASS[ev.category] ?? "evOther"}`}
      style={{ top, height, opacity: pending ? 0.4 : undefined }}
      title="Click to edit"
      onClick={() => onEdit(ev)}
      onPointerDown={(e) => e.stopPropagation()}
    >
      <span className="evTime">
        {time(ev.startsAt)}–{time(ev.endsAt)}
      </span>
      {ev.title}
      <HoldButton
        className="calEventDelete"
        label={`Delete ${ev.title}, also from Google Calendar`}
        onConfirm={() => startTransition(() => deleteEvent(ev.id))}
      >
        ×
      </HoldButton>
    </div>
  );
}

function AddEventForm({
  editingEvent,
  onDone,
  sameTitleCount,
  draft,
  onDraftDone,
}: {
  editingEvent: Event | null;
  onDone: () => void;
  sameTitleCount: number;
  draft: { start: Date; end: Date } | null;
  onDraftDone: () => void;
}) {
  const [open, setOpen] = useState(false);

  if (editingEvent) {
    return (
      <div style={{ marginTop: 14 }}>
        <div className="taskGroupH">Editing event</div>
        <EventForm key={editingEvent.id} event={editingEvent} onDone={onDone} sameTitleCount={sameTitleCount} />
      </div>
    );
  }

  if (draft) {
    return (
      <div style={{ marginTop: 14 }}>
        <div className="taskGroupH">New event</div>
        <EventForm key={draft.start.getTime() + "-" + draft.end.getTime()} defaultStart={draft.start} defaultEnd={draft.end} onDone={onDraftDone} />
      </div>
    );
  }

  if (!open) {
    return (
      <button className="btn btnGhost btnSmall" onClick={() => setOpen(true)} style={{ marginTop: 14 }}>
        + Add event
      </button>
    );
  }

  return (
    <div style={{ marginTop: 14 }}>
      <EventForm onDone={() => setOpen(false)} />
    </div>
  );
}

function formatWeekLabel(sunday: Date, saturday: Date, isCurrentWeek: boolean) {
  if (isCurrentWeek) return "This week";
  const fmt = (d: Date) => d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  return `${fmt(sunday)} – ${fmt(saturday)}`;
}

export default function ScheduleGrid({ events }: { events: Event[] }) {
  const [weekOffset, setWeekOffset] = useState(0);
  const [editingEvent, setEditingEvent] = useState<Event | null>(null);
  // Drag on the grid to draw a new event, like Google Calendar.
  const [draft, setDraft] = useState<Draft | null>(null);
  const [draftDone, setDraftDone] = useState(false);
  const drag = useRef<{ day: number; anchor: number; top: number; moved: boolean; pointer: string; x: number; y: number } | null>(null);
  const colTops = useRef<(HTMLDivElement | null)[]>([]);
  const now = useMemo(() => new Date(), []);
  const todayIdx = now.getDay();

  const sunday = useMemo(() => {
    const s = startOfWeek(now);
    s.setDate(s.getDate() + weekOffset * 7);
    return s;
  }, [now, weekOffset]);
  const saturday = useMemo(() => {
    const s = new Date(sunday);
    s.setDate(s.getDate() + 6);
    return s;
  }, [sunday]);

  const weekEvents = useMemo(() => {
    const weekEnd = new Date(sunday);
    weekEnd.setDate(weekEnd.getDate() + 6);
    const from = dayKey(sunday);
    const to = dayKey(weekEnd);
    return events.filter((ev) =>
      ev.allDay
        ? // Overlap test: a multi-day event belongs to this week if any part of
          // its span falls inside it, not only its first day.
          dayKey(ev.startsAt, true) <= to && dayKey(ev.endsAt, true) >= from
        : dayKey(ev.startsAt) >= from && dayKey(ev.startsAt) <= to
    );
  }, [events, sunday]);

  const timedEvents = useMemo(() => weekEvents.filter((e) => !e.allDay), [weekEvents]);
  const allDayEvents = useMemo(() => weekEvents.filter((e) => e.allDay), [weekEvents]);

  const { startHour, endHour } = useMemo(() => {
    let min = 7;
    let max = 22;
    for (const ev of timedEvents) {
      min = Math.min(min, ev.startsAt.getHours());
      max = Math.max(max, ev.endsAt.getHours() + (ev.endsAt.getMinutes() > 0 ? 1 : 0));
    }
    return { startHour: Math.max(0, min), endHour: Math.min(24, Math.max(max, min + 1)) };
  }, [timedEvents]);

  const sameDay = (a: Date, b: Date) =>
    a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

  const days = useMemo(() => {
    return Array.from({ length: 7 }, (_, d) => {
      const date = new Date(sunday);
      date.setDate(sunday.getDate() + d);
      return {
        date,
        events: timedEvents.filter((ev) => sameDay(ev.startsAt, date)),
        // An all-day event can span days, so show it on every day it covers.
        allDay: allDayEvents.filter((ev) => {
          const col = dayKey(date);
          return col >= dayKey(ev.startsAt, true) && col <= dayKey(ev.endsAt, true);
        }),
      };
    });
  }, [sunday, timedEvents, allDayEvents]);

  const hasAllDay = allDayEvents.length > 0;

  // Counted over every event, not just the visible week — recurring course
  // events span the whole semester.
  const sameTitleCount = useMemo(
    () => (editingEvent ? events.filter((e) => e.title === editingEvent.title).length : 0),
    [events, editingEvent]
  );

  const hours = Array.from({ length: endHour - startHour }, (_, i) => startHour + i);

  const hourAt = (clientY: number, top: number) => startHour + (clientY - top) / HOUR_H;
  const snapDown = (h: number) => Math.min(endHour - SNAP, Math.max(startHour, Math.floor(h / SNAP) * SNAP));
  const snapUp = (h: number) => Math.min(endHour, Math.max(startHour + SNAP, Math.ceil(h / SNAP) * SNAP));

  const onGridPointerDown = (day: number) => (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || (e.target as HTMLElement).closest(".calEvent, .calAllDayEvent")) return;
    const col = colTops.current[day];
    if (!col) return;
    const top = col.getBoundingClientRect().top;
    const anchor = snapDown(hourAt(e.clientY, top));
    drag.current = { day, anchor, top, moved: false, pointer: e.pointerType, x: e.clientX, y: e.clientY };
    setEditingEvent(null);
    if (e.pointerType === "mouse" || e.pointerType === "pen") {
      e.preventDefault();
      e.currentTarget.setPointerCapture(e.pointerId);
      setDraftDone(false);
      setDraft({ day, start: anchor, end: anchor + SNAP * 2 });
    }
  };
  const onGridPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d) return;
    if (Math.hypot(e.clientX - d.x, e.clientY - d.y) > 6) d.moved = true;
    if (d.pointer === "touch" || !d.moved) return;
    const h = hourAt(e.clientY, d.top);
    const start = h < d.anchor ? snapDown(h) : d.anchor;
    const end = h < d.anchor ? d.anchor + SNAP : Math.max(d.anchor + SNAP, snapUp(h));
    setDraft({ day: d.day, start, end });
  };
  const onGridPointerUp = () => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    // A touch that scrolled is not a tap; a plain tap or click makes a one-hour block.
    if (d.pointer === "touch" && d.moved) return;
    if (!d.moved || d.pointer === "touch") setDraft({ day: d.day, start: d.anchor, end: Math.min(endHour, d.anchor + 1) });
    setDraftDone(true);
  };
  const onGridPointerCancel = () => {
    drag.current = null;
    if (!draftDone) setDraft(null);
  };
  const at = (day: number, h: number) => {
    const d = new Date(days[day].date);
    d.setHours(0, 0, 0, 0);
    d.setMinutes(Math.round(h * 60));
    return d;
  };
  const draftDates = draft && draftDone ? { start: at(draft.day, draft.start), end: at(draft.day, draft.end) } : null;
  const fmtH = (h: number) => `${String(Math.floor(h) % 24).padStart(2, "0")}:${String(Math.round((h % 1) * 60)).padStart(2, "0")}`;
  const nowH = now.getHours() + now.getMinutes() / 60;
  const isCurrentWeek = weekOffset === 0;
  const showNowLine = isCurrentWeek && nowH >= startHour && nowH <= endHour;

  return (
    <div>
      <div className="calToolbar calWeekNav">
        <div className="legend">
          {CATEGORIES.map((c) => (
            <div key={c.value} className="legendItem">
              <span className="legendSwatch" style={{ background: `var(${c.varName})` }} />
              {c.label}
            </div>
          ))}
        </div>

        <div className="weekSwitcher">
          <button className="cardIconBtn" aria-label="Previous week" onClick={() => setWeekOffset((w) => w - 1)}>
            ‹
          </button>
          <span className="weekLabel">{formatWeekLabel(sunday, saturday, isCurrentWeek)}</span>
          <button className="cardIconBtn" aria-label="Next week" onClick={() => setWeekOffset((w) => w + 1)}>
            ›
          </button>
          {!isCurrentWeek && (
            <button className="btn btnGhost btnSmall" onClick={() => setWeekOffset(0)}>
              Today
            </button>
          )}
        </div>
      </div>

      <div className="calScroll">
        <div className="calGrid">
          <div className="calCorner" />
          {days.map((d, i) => (
            <div key={i} className={`calDayHead${isCurrentWeek && i === todayIdx ? " isToday" : ""}`}>
              <span className="dname">{DAY_NAMES[i]}</span>
              <span className="dnum">{d.date.getDate()}</span>
            </div>
          ))}

          {hasAllDay && (
            <div style={{ display: "contents" }}>
              <div className="calHour calAllDayLabel">all-day</div>
              {days.map((d, dayIdx) => (
                <div key={`allday-${dayIdx}`} className="calCell calAllDayCell">
                  {d.allDay.map((ev) => (
                    <button
                      key={ev.id}
                      className={`calAllDayEvent ${CATEGORY_CLASS[ev.category] ?? "evOther"}`}
                      title={`${ev.title} — click to edit`}
                      onClick={() => setEditingEvent(ev)}
                    >
                      {ev.title}
                    </button>
                  ))}
                </div>
              ))}
            </div>
          )}

          {hours.map((h) => (
            <div key={`hour-${h}`} style={{ display: "contents" }}>
              <div className="calHour">{String(h).padStart(2, "0")}:00</div>
              {days.map((d, dayIdx) => (
                <div
                  key={dayIdx}
                  className="calCell"
                  ref={h === startHour ? (el) => { colTops.current[dayIdx] = el; } : undefined}
                  onPointerDown={onGridPointerDown(dayIdx)}
                  onPointerMove={onGridPointerMove}
                  onPointerUp={onGridPointerUp}
                  onPointerCancel={onGridPointerCancel}
                >
                  {h === startHour && draft && draft.day === dayIdx && (
                    <div
                      className="calDraft"
                      style={{ top: (draft.start - startHour) * HOUR_H, height: Math.max((draft.end - draft.start) * HOUR_H - 2, 12) }}
                    >
                      {fmtH(draft.start)}–{fmtH(draft.end)}
                    </div>
                  )}
                  {h === startHour &&
                    d.events.map((ev) => (
                      <EventBlock
                        key={ev.id}
                        ev={ev}
                        startHour={startHour}
                        onEdit={(x) => {
                          setDraft(null);
                          setDraftDone(false);
                          setEditingEvent(x);
                        }}
                      />
                    ))}
                  {h === startHour && isCurrentWeek && dayIdx === todayIdx && showNowLine && (
                    <div className="nowLine" style={{ top: (nowH - startHour) * HOUR_H }} />
                  )}
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>

      <AddEventForm
        editingEvent={editingEvent}
        onDone={() => setEditingEvent(null)}
        sameTitleCount={sameTitleCount}
        draft={draftDates}
        onDraftDone={() => {
          setDraft(null);
          setDraftDone(false);
        }}
      />
    </div>
  );
}
