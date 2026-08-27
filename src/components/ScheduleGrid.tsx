"use client";

import { useMemo, useState, useTransition } from "react";
import { addEvent, deleteEvent } from "@/app/actions";
import type { Event } from "@/generated/prisma/client";

const DAY_NAMES = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const HOUR_H = 54;
const CATEGORY_CLASS: Record<string, string> = {
  lecture: "evLecture",
  tutorial: "evTutorial",
  workout: "evWorkout",
  meal: "evMeal",
  friends: "evFriends",
  partner: "evPartner",
  other: "evOther",
};

function startOfWeek(d: Date) {
  const s = new Date(d);
  s.setHours(0, 0, 0, 0);
  s.setDate(s.getDate() - s.getDay());
  return s;
}

function EventBlock({ ev, startHour }: { ev: Event; startHour: number }) {
  const [pending, startTransition] = useTransition();
  const startH = ev.startsAt.getHours() + ev.startsAt.getMinutes() / 60;
  const endH = ev.endsAt.getHours() + ev.endsAt.getMinutes() / 60;
  const top = (startH - startHour) * HOUR_H;
  const height = Math.max((endH - startH) * HOUR_H - 4, 22);
  const time = (d: Date) => d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });

  return (
    <div
      className={`calEvent ${CATEGORY_CLASS[ev.category] ?? "evOther"}`}
      style={{ top, height, opacity: pending ? 0.4 : undefined, cursor: "pointer" }}
      title="Click to delete"
      onClick={() => {
        if (confirm(`Delete "${ev.title}"?`)) {
          startTransition(() => deleteEvent(ev.id));
        }
      }}
    >
      <span className="evTime">
        {time(ev.startsAt)}–{time(ev.endsAt)}
      </span>
      {ev.title}
    </div>
  );
}

function AddEventForm() {
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();

  if (!open) {
    return (
      <button className="btn btnGhost btnSmall" onClick={() => setOpen(true)} style={{ marginTop: 14 }}>
        + Add event
      </button>
    );
  }

  return (
    <form
      className="addForm"
      action={(formData) => {
        startTransition(async () => {
          await addEvent(formData);
          setOpen(false);
        });
      }}
    >
      <input type="text" name="title" placeholder="Event title" required autoFocus disabled={pending} />
      <select name="category" defaultValue="other" disabled={pending}>
        <option value="lecture">Lecture</option>
        <option value="tutorial">Tutorial</option>
        <option value="workout">Workout</option>
        <option value="meal">Meal</option>
        <option value="friends">Friends</option>
        <option value="partner">Partner date</option>
        <option value="other">Other</option>
      </select>
      <input type="datetime-local" name="startsAt" required disabled={pending} />
      <input type="datetime-local" name="endsAt" required disabled={pending} />
      <button type="submit" className="btn btnSolid btnSmall" disabled={pending}>
        Add
      </button>
      <button type="button" className="btn btnGhost btnSmall" onClick={() => setOpen(false)} disabled={pending}>
        Cancel
      </button>
    </form>
  );
}

export default function ScheduleGrid({ events }: { events: Event[] }) {
  const now = useMemo(() => new Date(), []);
  const sunday = useMemo(() => startOfWeek(now), [now]);
  const todayIdx = now.getDay();

  const { startHour, endHour } = useMemo(() => {
    let min = 7;
    let max = 22;
    for (const ev of events) {
      min = Math.min(min, ev.startsAt.getHours());
      max = Math.max(max, ev.endsAt.getHours() + (ev.endsAt.getMinutes() > 0 ? 1 : 0));
    }
    return { startHour: Math.max(0, min), endHour: Math.min(24, Math.max(max, min + 1)) };
  }, [events]);

  const days = useMemo(() => {
    return Array.from({ length: 7 }, (_, d) => {
      const date = new Date(sunday);
      date.setDate(sunday.getDate() + d);
      const dayEvents = events.filter((ev) => {
        const evDay = new Date(ev.startsAt.getFullYear(), ev.startsAt.getMonth(), ev.startsAt.getDate());
        return evDay.getTime() === date.getTime();
      });
      return { date, events: dayEvents };
    });
  }, [sunday, events]);

  const hours = Array.from({ length: endHour - startHour }, (_, i) => startHour + i);
  const nowH = now.getHours() + now.getMinutes() / 60;
  const showNowLine = nowH >= startHour && nowH <= endHour;

  return (
    <div>
      <div className="calToolbar">
        <div className="legend">
          <div className="legendItem">
            <span className="legendSwatch" style={{ background: "var(--c-lecture)" }} />
            Lecture
          </div>
          <div className="legendItem">
            <span className="legendSwatch" style={{ background: "var(--c-tutorial)" }} />
            Tutorial
          </div>
          <div className="legendItem">
            <span className="legendSwatch" style={{ background: "var(--c-workout)" }} />
            Workout
          </div>
          <div className="legendItem">
            <span className="legendSwatch" style={{ background: "var(--c-meal)" }} />
            Meal
          </div>
          <div className="legendItem">
            <span className="legendSwatch" style={{ background: "var(--c-friends)" }} />
            Friends
          </div>
          <div className="legendItem">
            <span className="legendSwatch" style={{ background: "var(--c-partner)" }} />
            Partner date
          </div>
        </div>
      </div>

      <div className="calScroll">
        <div className="calGrid">
          <div className="calCorner" />
          {days.map((d, i) => (
            <div key={i} className={`calDayHead${i === todayIdx ? " isToday" : ""}`}>
              <span className="dname">{DAY_NAMES[i]}</span>
              <span className="dnum">{d.date.getDate()}</span>
            </div>
          ))}

          {hours.map((h) => (
            <div key={`hour-${h}`} style={{ display: "contents" }}>
              <div className="calHour">{String(h).padStart(2, "0")}:00</div>
              {days.map((d, dayIdx) => (
                <div key={dayIdx} className="calCell">
                  {h === startHour &&
                    d.events.map((ev) => <EventBlock key={ev.id} ev={ev} startHour={startHour} />)}
                  {h === startHour && dayIdx === todayIdx && showNowLine && (
                    <div className="nowLine" style={{ top: (nowH - startHour) * HOUR_H }} />
                  )}
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>

      <AddEventForm />
    </div>
  );
}
