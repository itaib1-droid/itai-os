"use client";

import { useState, useTransition } from "react";
import PopMenu from "@/components/ui/PopMenu";
import { addProject, deleteProject, updateProject, updateProjectStatus } from "@/app/actions";
import type { Project } from "@/generated/prisma/client";

const PROJECT_STATUSES: { value: "idea" | "building" | "shipped" | "paused"; label: string; color: string }[] = [
  { value: "idea", label: "Idea", color: "var(--muted)" },
  { value: "building", label: "Building", color: "var(--apricot)" },
  { value: "shipped", label: "Shipped", color: "var(--c-workout)" },
  { value: "paused", label: "Paused", color: "var(--c-meal)" },
];

const STATUS_CLASS: Record<string, string> = {
  idea: "statusIdea",
  building: "statusBuilding",
  shipped: "statusShipped",
  paused: "statusPaused",
};

function timeAgo(date: Date) {
  const ms = Date.now() - date.getTime();
  const days = Math.floor(ms / 86_400_000);
  if (days <= 0) return "Touched today";
  if (days === 1) return "Touched yesterday";
  if (days < 7) return `Touched ${days} days ago`;
  const weeks = Math.floor(days / 7);
  if (weeks < 5) return `Touched ${weeks} week${weeks > 1 ? "s" : ""} ago`;
  const months = Math.floor(days / 30);
  return `Touched ${months} month${months > 1 ? "s" : ""} ago`;
}

function ProjectForm({ project, onDone }: { project?: Project; onDone: () => void }) {
  const [pending, startTransition] = useTransition();

  return (
    <form
      className="addForm"
      style={{ marginTop: 0, marginBottom: 0 }}
      action={(formData) => {
        startTransition(async () => {
          if (project) await updateProject(project.id, formData);
          else await addProject(formData);
          onDone();
        });
      }}
    >
      <input
        type="text"
        name="name"
        placeholder="Project name"
        required
        autoFocus
        disabled={pending}
        defaultValue={project?.name}
      />
      <input
        type="text"
        name="pitch"
        placeholder="One-line pitch"
        disabled={pending}
        style={{ flex: 2 }}
        defaultValue={project?.pitch}
      />
      <input
        type="text"
        name="tags"
        placeholder="Tags, comma separated"
        disabled={pending}
        defaultValue={project?.tags.join(", ")}
      />
      <button type="submit" className="btn btnSolid btnSmall" disabled={pending}>
        {project ? "Save" : "Add"}
      </button>
      <button type="button" className="btn btnGhost btnSmall" onClick={onDone} disabled={pending}>
        Cancel
      </button>
    </form>
  );
}

function ProjectCard({ project }: { project: Project }) {
  const [pending, startTransition] = useTransition();
  const [editing, setEditing] = useState(false);

  if (editing) {
    return (
      <div className="projCard">
        <ProjectForm project={project} onDone={() => setEditing(false)} />
      </div>
    );
  }

  return (
    <div className="projCard" style={{ opacity: pending ? 0.5 : undefined }}>
      <div className="projTop">
        <div className="projName">{project.name}</div>
        <div className="cardTopActions">
          <PopMenu
            label={`Status of ${project.name}`}
            className={`statusPill ${STATUS_CLASS[project.status]}`}
            title="Status"
            disabled={pending}
            trigger={<>{PROJECT_STATUSES.find((s) => s.value === project.status)?.label} ▾</>}
            items={PROJECT_STATUSES.map((s) => ({
              label: s.label,
              dot: s.color,
              active: s.value === project.status,
              onSelect: () => startTransition(() => updateProjectStatus(project.id, s.value)),
            }))}
          />
          <PopMenu
            label={`Options for ${project.name}`}
            trigger="⋯"
            disabled={pending}
            items={[
              { label: "Edit", onSelect: () => setEditing(true) },
              { label: "Delete", hold: true, onSelect: () => startTransition(() => deleteProject(project.id)) },
            ]}
          />
        </div>
      </div>
      {project.pitch && <div className="projPitch">{project.pitch}</div>}
      {project.tags.length > 0 && (
        <div className="projTags">
          {project.tags.map((tag) => (
            <span key={tag} className="projTag">
              {tag}
            </span>
          ))}
        </div>
      )}
      <div className="projTouched">{timeAgo(project.touchedAt)}</div>
    </div>
  );
}

function AddProjectForm() {
  const [open, setOpen] = useState(false);

  if (!open) {
    return (
      <button className="btn btnGhost btnSmall" onClick={() => setOpen(true)} style={{ marginTop: 4 }}>
        + Add project
      </button>
    );
  }

  return (
    <div style={{ marginBottom: 20 }}>
      <ProjectForm onDone={() => setOpen(false)} />
    </div>
  );
}

export default function ProjectGrid({ projects }: { projects: Project[] }) {
  return (
    <div>
      <AddProjectForm />
      {projects.length === 0 ? (
        <p style={{ color: "var(--muted)", fontSize: 14 }}>No projects yet — add your first one above.</p>
      ) : (
        <div className="projGrid">
          {projects.map((p) => (
            <ProjectCard key={p.id} project={p} />
          ))}
        </div>
      )}
    </div>
  );
}
