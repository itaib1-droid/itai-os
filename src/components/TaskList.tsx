"use client";

import { useState, useTransition } from "react";
import PopMenu from "@/components/ui/PopMenu";
import { addTask, deleteTask, toggleTask, updateTask } from "@/app/actions";
import type { Task } from "@/generated/prisma/client";

export function formatDue(dueAt: Date | null): { label: string; urgent: boolean } {
  if (!dueAt) return { label: "", urgent: false };
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const startOfDue = new Date(dueAt.getFullYear(), dueAt.getMonth(), dueAt.getDate());
  const dayDiff = Math.round((startOfDue.getTime() - startOfToday.getTime()) / 86_400_000);
  const time = dueAt.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
  const hasTime = dueAt.getHours() !== 0 || dueAt.getMinutes() !== 0;

  if (dayDiff < 0) return { label: `Overdue · ${dueAt.toLocaleDateString()}`, urgent: true };
  if (dayDiff === 0) return { label: hasTime ? `Today · ${time}` : "Today", urgent: true };
  if (dayDiff === 1) return { label: hasTime ? `Tomorrow · ${time}` : "Tomorrow", urgent: false };
  const weekday = dueAt.toLocaleDateString(undefined, { weekday: "short" });
  const md = dueAt.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  return { label: `${weekday} ${md}`, urgent: false };
}

// datetime-local inputs need "YYYY-MM-DDTHH:mm" in *local* time, which
// toISOString() doesn't give (it's UTC) — build it from local getters instead.
function toDatetimeLocalValue(date: Date | null): string {
  if (!date) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function groupTasks(tasks: Task[]) {
  const open = tasks.filter((t) => !t.done);
  const now = new Date();
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const weekOut = new Date(startOfToday);
  weekOut.setDate(weekOut.getDate() + 7);

  const today: Task[] = [];
  const thisWeek: Task[] = [];
  const later: Task[] = [];
  const noDate: Task[] = [];

  for (const t of open) {
    if (!t.dueAt) {
      noDate.push(t);
      continue;
    }
    if (t.dueAt < weekOut) {
      const startOfDue = new Date(t.dueAt.getFullYear(), t.dueAt.getMonth(), t.dueAt.getDate());
      if (startOfDue <= startOfToday) today.push(t);
      else thisWeek.push(t);
    } else {
      later.push(t);
    }
  }
  const byDue = (a: Task, b: Task) => (a.dueAt?.getTime() ?? 0) - (b.dueAt?.getTime() ?? 0);
  today.sort(byDue);
  thisWeek.sort(byDue);
  later.sort(byDue);

  const done = tasks.filter((t) => t.done);

  return { today, thisWeek, later, noDate, done };
}

function TaskForm({
  task,
  onDone,
}: {
  task?: Task;
  onDone: () => void;
}) {
  const [pending, startTransition] = useTransition();

  return (
    <form
      className="addForm"
      action={(formData) => {
        startTransition(async () => {
          if (task) await updateTask(task.id, formData);
          else await addTask(formData);
          onDone();
        });
      }}
    >
      <input
        type="text"
        name="title"
        placeholder="Task title"
        required
        autoFocus
        disabled={pending}
        defaultValue={task?.title}
      />
      <select name="source" defaultValue={task?.source ?? "personal"} disabled={pending}>
        <option value="personal">Personal</option>
        <option value="tau">University</option>
      </select>
      <input
        type="text"
        name="courseName"
        placeholder="Course (optional)"
        disabled={pending}
        defaultValue={task?.courseName ?? ""}
      />
      <input
        type="datetime-local"
        name="dueAt"
        disabled={pending}
        defaultValue={toDatetimeLocalValue(task?.dueAt ?? null)}
      />
      <button type="submit" className="btn btnSolid btnSmall" disabled={pending}>
        {task ? "Save" : "Add"}
      </button>
      <button type="button" className="btn btnGhost btnSmall" onClick={onDone} disabled={pending}>
        Cancel
      </button>
    </form>
  );
}

function TaskRow({ task }: { task: Task }) {
  const [pending, startTransition] = useTransition();
  const [editing, setEditing] = useState(false);
  const due = formatDue(task.dueAt);

  if (editing) {
    return (
      <div className="taskRow" style={{ alignItems: "flex-start" }}>
        <TaskForm task={task} onDone={() => setEditing(false)} />
      </div>
    );
  }

  return (
    <div className={`taskRow${task.done ? " done" : ""}`} style={{ opacity: pending ? 0.5 : undefined }}>
      <button
        className={`taskCheck${task.done ? " checked" : ""}`}
        aria-label={task.done ? "Mark as not done" : "Mark as done"}
        onClick={() => startTransition(() => toggleTask(task.id, !task.done))}
      >
        {task.done && (
          <svg width="10" height="8" viewBox="0 0 10 8" fill="none">
            <path d="M1 4l2.5 2.5L9 1" stroke="#111" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        )}
      </button>
      <div className="taskBody">
        <div className="taskTitle">{task.title}</div>
        <div className="taskMeta">
          <span className={`tag ${task.source === "tau" ? "tagUni" : "tagPersonal"}`}>
            {task.courseName || (task.source === "tau" ? "TAU" : "Personal")}
          </span>
        </div>
      </div>
      {due.label && <div className={`taskDue${due.urgent ? " urgent" : ""}`}>{due.label}</div>}
      <div className="taskActions">
        <PopMenu
          label={`Options for ${task.title}`}
          className="taskEdit"
          trigger="⋯"
          disabled={pending}
          items={[
            { label: "Edit", onSelect: () => setEditing(true) },
            { label: "Delete", hold: true, onSelect: () => startTransition(() => deleteTask(task.id)) },
          ]}
        />
      </div>
    </div>
  );
}

function AddTaskForm() {
  const [open, setOpen] = useState(false);

  if (!open) {
    return (
      <button className="btn btnGhost btnSmall" onClick={() => setOpen(true)} style={{ marginTop: 8 }}>
        + Add task
      </button>
    );
  }

  return <TaskForm onDone={() => setOpen(false)} />;
}

export default function TaskList({ tasks }: { tasks: Task[] }) {
  const { today, thisWeek, later, noDate, done } = groupTasks(tasks);
  const openCount = tasks.length - done.length;

  return (
    <div>
      {openCount === 0 && (
        <p style={{ color: "var(--muted)", fontSize: 14, marginBottom: 16 }}>
          Nothing open — add a task below to get started.
        </p>
      )}
      {today.length > 0 && (
        <div className="taskGroup">
          <div className="taskGroupH">Today</div>
          {today.map((t) => (
            <TaskRow key={t.id} task={t} />
          ))}
        </div>
      )}
      {thisWeek.length > 0 && (
        <div className="taskGroup">
          <div className="taskGroupH">This week</div>
          {thisWeek.map((t) => (
            <TaskRow key={t.id} task={t} />
          ))}
        </div>
      )}
      {later.length > 0 && (
        <div className="taskGroup">
          <div className="taskGroupH">Later</div>
          {later.map((t) => (
            <TaskRow key={t.id} task={t} />
          ))}
        </div>
      )}
      {noDate.length > 0 && (
        <div className="taskGroup">
          <div className="taskGroupH">No date</div>
          {noDate.map((t) => (
            <TaskRow key={t.id} task={t} />
          ))}
        </div>
      )}
      {done.length > 0 && (
        <div className="taskGroup">
          <div className="taskGroupH">Done</div>
          {done.map((t) => (
            <TaskRow key={t.id} task={t} />
          ))}
        </div>
      )}
      <AddTaskForm />
    </div>
  );
}
