import { Calendar, Cpu, Eye, UserPlus } from "lucide-react";
import type { Agent, TaskItem } from "../../types/blockmind";
import {
  getPriorityTone,
  getTaskStatusTone,
  StatusBadge,
} from "./StatusBadge";

interface TaskCardProps {
  task: TaskItem;
  assignedAgent?: Agent;
  onViewDetails: (task: TaskItem) => void;
  onAssignClick: (task: TaskItem) => void;
}

export function TaskCard({
  task,
  assignedAgent,
  onViewDetails,
  onAssignClick,
}: TaskCardProps) {
  const formattedDate = new Date(task.createdAt).toLocaleDateString();

  return (
    <div className="glass-card-hover flex h-full flex-col justify-between rounded-2xl p-5">
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-mono text-xs font-medium text-electric-400">
            #{task.id}
          </span>
          <div className="flex items-center gap-2">
            <StatusBadge
              label={task.priority}
              tone={getPriorityTone(task.priority)}
            />
            <StatusBadge
              label={task.status}
              tone={getTaskStatusTone(task.status)}
              dot
            />
          </div>
        </div>

        <h3 className="mt-3 text-base font-semibold text-white">
          {task.title}
        </h3>
        <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-slate-400">
          {task.description}
        </p>

        <div className="mt-3.5 flex flex-wrap gap-1.5">
          {task.requiredCapabilities.map((cap) => (
            <span
              key={cap}
              className="rounded-lg border border-slate-700/50 bg-navy-950/70 px-2 py-0.5 text-[11px] text-slate-300"
            >
              {cap}
            </span>
          ))}
        </div>
      </div>

      <div className="mt-5 border-t border-slate-800/80 pt-3.5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
          <span className="flex items-center gap-1.5">
            <Cpu className="h-3.5 w-3.5 text-violetglow-400" />
            {assignedAgent ? (
              <span className="text-slate-200">{assignedAgent.name}</span>
            ) : (
              <span className="text-amber-300">Unassigned</span>
            )}
          </span>
          <span className="flex items-center gap-1.5">
            <Calendar className="h-3.5 w-3.5" />
            {formattedDate}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => onViewDetails(task)}
            className="btn-secondary flex-1 py-2 text-xs"
          >
            <Eye className="h-3.5 w-3.5" />
            View Details
          </button>
          <button
            type="button"
            onClick={() => onAssignClick(task)}
            disabled={task.status === "Completed" || task.status === "Failed"}
            className="btn-primary flex-1 py-2 text-xs"
          >
            <UserPlus className="h-3.5 w-3.5" />
            {assignedAgent ? "Reassign" : "Assign Agent"}
          </button>
        </div>
      </div>
    </div>
  );
}
