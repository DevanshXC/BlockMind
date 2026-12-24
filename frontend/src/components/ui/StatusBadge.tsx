import type { AgentStatus, TaskPriority, TaskStatus } from "../../types/blockmind";

type BadgeTone = "emerald" | "blue" | "violet" | "amber" | "rose" | "slate";

const TONE_CLASSES: Record<BadgeTone, string> = {
  emerald: "border-emerald-500/30 bg-emerald-500/10 text-emerald-300",
  blue: "border-electric-400/30 bg-electric-500/10 text-electric-400",
  violet: "border-violetglow-400/30 bg-violetglow-500/10 text-violetglow-400",
  amber: "border-amber-400/30 bg-amber-500/10 text-amber-300",
  rose: "border-rose-500/30 bg-rose-500/10 text-rose-300",
  slate: "border-slate-600/40 bg-slate-800/60 text-slate-300",
};

export function StatusBadge({
  label,
  tone = "slate",
  dot = false,
}: {
  label: string;
  tone?: BadgeTone;
  dot?: boolean;
}) {
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-medium capitalize ${TONE_CLASSES[tone]}`}
    >
      {dot && (
        <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />
      )}
      {label.replace(/_/g, " ")}
    </span>
  );
}

export function getAgentStatusTone(status: AgentStatus | string): BadgeTone {
  if (status === "active") return "emerald";
  if (status === "busy") return "blue";
  if (status === "idle") return "amber";
  return "slate";
}

export function getTaskStatusTone(status: TaskStatus | string): BadgeTone {
  if (status === "Completed") return "emerald";
  if (status === "In Progress") return "blue";
  if (status === "Assigned") return "violet";
  if (status === "Failed") return "rose";
  return "amber";
}

export function getPriorityTone(priority: TaskPriority | string): BadgeTone {
  if (priority === "critical") return "rose";
  if (priority === "high") return "amber";
  if (priority === "medium") return "blue";
  return "slate";
}

export function getMarketplaceStatusTone(status: string): BadgeTone {
  switch (status) {
    case "COMPLETED":
    case "VERIFIED":
      return "emerald";
    case "IN_PROGRESS":
    case "PUBLISHED":
    case "ACCEPTED":
      return "blue";
    case "ASSIGNED":
    case "SUBMITTED":
    case "UNDER_REVIEW":
      return "violet";
    case "REVISION_REQUESTED":
    case "EXPIRED":
    case "CREATED":
      return "amber";
    case "FAILED":
    case "REJECTED":
    case "CANCELLED":
      return "rose";
    default:
      return "slate";
  }
}
