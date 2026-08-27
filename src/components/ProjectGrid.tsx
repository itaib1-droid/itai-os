"use client";

import { useState, useTransition } from "react";
import { addProject, deleteProject, updateProjectStatus } from "@/app/actions";
import type { Project } from "@/generated/prisma/client";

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

function ProjectCard({ project }: { project: Project }) {
  const [pending, startTransition] = useTransition();
  return (
    <div className="projCard" style={{ opacity: pending ? 0.5 : undefined }}>
      <button
        className="cardDelete"
        aria-label="Delete project"
        onClick={() => startTransition(() => deleteProject(project.id))}
      >
        ×
      </button>
      <div className="projTop">
        <div className="projName">{project.name}</div>
        <select
          className={`statusPill ${STATUS_CLASS[project.status]}`}
          value={project.status}
          disabled={pending}
          style={{ border: "none", cursor: "pointer" }}
          onChange={(e) =>
            startTransition(() =>
              updateProjectStatus(
                project.id,
                e.target.value as "idea" | "building" | "shipped" | "paused"
              )
            )
          }
        >
          <option value="idea">Idea</option>
          <option value="building">Building</option>
          <option value="shipped">Shipped</option>
          <option value="paused">Paused</option>
        </select>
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
  const [pending, startTransition] = useTransition();

  if (!open) {
    return (
      <button className="btn btnGhost btnSmall" onClick={() => setOpen(true)} style={{ marginTop: 4 }}>
        + Add project
      </button>
    );
  }

  return (
    <form
      className="addForm"
      style={{ marginTop: 0, marginBottom: 20 }}
      action={(formData) => {
        startTransition(async () => {
          await addProject(formData);
          setOpen(false);
        });
      }}
    >
      <input type="text" name="name" placeholder="Project name" required autoFocus disabled={pending} />
      <input type="text" name="pitch" placeholder="One-line pitch" disabled={pending} style={{ flex: 2 }} />
      <input type="text" name="tags" placeholder="Tags, comma separated" disabled={pending} />
      <button type="submit" className="btn btnSolid btnSmall" disabled={pending}>
        Add
      </button>
      <button type="button" className="btn btnGhost btnSmall" onClick={() => setOpen(false)} disabled={pending}>
        Cancel
      </button>
    </form>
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
