import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowUpRight,
  Blocks,
  Briefcase,
  CheckCircle2,
  Clock,
  PlusCircle,
  ShieldAlert,
} from "lucide-react";
import { useBlockMind } from "../../context/BlockMindContext";
import { fetchMarketplaceTasksApi } from "../../services/api";
import type { MarketplaceTask } from "../../types/blockmind";
import { EmptyState } from "../ui/EmptyState";
import { FilterSelect } from "../ui/FilterSelect";
import { LoadingState } from "../ui/LoadingState";
import { SearchInput } from "../ui/SearchInput";
import { StatusBadge, getMarketplaceStatusTone } from "../ui/StatusBadge";

type MyTasksTab =
  | "all"
  | "published"
  | "assigned"
  | "in_progress"
  | "needs_review"
  | "completed";

export function MyMarketplaceTasksSection() {
  const { agents } = useBlockMind();
  const [tasks, setTasks] = useState<MarketplaceTask[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<MyTasksTab>("all");
  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("all");
  const [complexityFilter, setComplexityFilter] = useState("all");

  useEffect(() => {
    let active = true;
    setLoading(true);
    fetchMarketplaceTasksApi()
      .then((res) => {
        if (active) setTasks(res);
      })
      .catch(() => {})
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const counts = useMemo(() => {
    return {
      all: tasks.length,
      published: tasks.filter((t) =>
        ["CREATED", "PUBLISHED"].includes(t.status)
      ).length,
      assigned: tasks.filter((t) =>
        ["ASSIGNED", "ACCEPTED"].includes(t.status)
      ).length,
      in_progress: tasks.filter((t) =>
        ["IN_PROGRESS", "REVISION_REQUESTED"].includes(t.status)
      ).length,
      needs_review: tasks.filter((t) =>
        ["SUBMITTED", "UNDER_REVIEW"].includes(t.status)
      ).length,
      completed: tasks.filter((t) =>
        ["VERIFIED", "COMPLETED"].includes(t.status)
      ).length,
    };
  }, [tasks]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tasks.filter((t) => {
      if (tab === "published" && !["CREATED", "PUBLISHED"].includes(t.status))
        return false;
      if (tab === "assigned" && !["ASSIGNED", "ACCEPTED"].includes(t.status))
        return false;
      if (
        tab === "in_progress" &&
        !["IN_PROGRESS", "REVISION_REQUESTED"].includes(t.status)
      )
        return false;
      if (
        tab === "needs_review" &&
        !["SUBMITTED", "UNDER_REVIEW"].includes(t.status)
      )
        return false;
      if (tab === "completed" && !["VERIFIED", "COMPLETED"].includes(t.status))
        return false;

      if (categoryFilter !== "all" && t.category !== categoryFilter)
        return false;
      if (complexityFilter !== "all" && t.complexity !== complexityFilter)
        return false;

      if (!q) return true;
      return (
        String(t.id).includes(q) ||
        t.title.toLowerCase().includes(q) ||
        t.description.toLowerCase().includes(q) ||
        t.required_skills.some((s) => s.toLowerCase().includes(q))
      );
    });
  }, [tasks, tab, search, categoryFilter, complexityFilter]);

  const agentName = (aid?: number | null) =>
    aid ? agents.find((a) => a.id === aid)?.name ?? `Agent #${aid}` : "Unassigned";

  if (loading && tasks.length === 0) {
    return <LoadingState label="Loading marketplace tasks..." />;
  }

  return (
    <div className="space-y-5">
      {/* Status Tabs */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            { key: "all", label: "All Tasks", count: counts.all },
            { key: "published", label: "Published", count: counts.published },
            { key: "assigned", label: "Assigned", count: counts.assigned },
            {
              key: "in_progress",
              label: "In Progress",
              count: counts.in_progress,
            },
            {
              key: "needs_review",
              label: "Needs Review",
              count: counts.needs_review,
            },
            { key: "completed", label: "Completed", count: counts.completed },
          ] as const
        ).map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={() => setTab(item.key)}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-medium transition ${
              tab === item.key
                ? "border-electric-400/60 bg-electric-500/15 text-white"
                : "border-slate-800 bg-navy-950/60 text-slate-400 hover:text-white"
            }`}
          >
            <span>{item.label}</span>
            <span className="rounded-full bg-navy-900 px-1.5 py-0.5 text-[10px]">
              {item.count}
            </span>
          </button>
        ))}
      </div>

      {/* Filters */}
      <div className="glass-card grid gap-3 rounded-2xl p-4 sm:grid-cols-3">
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="Search marketplace task title, skill, ID..."
        />
        <FilterSelect
          value={categoryFilter}
          onChange={setCategoryFilter}
          options={[
            { label: "All Categories", value: "all" },
            { label: "Research", value: "Research" },
            { label: "Software Development", value: "Software Development" },
            { label: "Cybersecurity", value: "Cybersecurity" },
            { label: "Financial Analysis", value: "Financial Analysis" },
            { label: "Data Analysis", value: "Data Analysis" },
            { label: "General AI Tasks", value: "General AI Tasks" },
          ]}
        />
        <FilterSelect
          value={complexityFilter}
          onChange={setComplexityFilter}
          options={[
            { label: "All Complexities", value: "all" },
            { label: "Low", value: "low" },
            { label: "Medium", value: "medium" },
            { label: "High", value: "high" },
            { label: "Critical", value: "critical" },
          ]}
        />
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          title="No marketplace tasks in this view"
          description="Publish a new marketplace task with intelligent agent matching, multi-agent execution, QA review, and on-chain verification."
          action={
            <Link to="/marketplace/create" className="btn-primary text-xs">
              <PlusCircle className="h-4 w-4" />
              Create Marketplace Task
            </Link>
          }
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {filtered.map((task) => (
            <div
              key={task.id}
              className="glass-card-hover flex flex-col justify-between rounded-2xl p-5"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2 text-[11px] text-slate-400">
                      <span className="font-mono">#{task.id}</span>
                      <span>·</span>
                      <span className="text-electric-300">{task.category}</span>
                      <span>·</span>
                      <span className="capitalize">{task.complexity}</span>
                    </div>
                    <h3 className="mt-1 text-base font-semibold text-white">
                      {task.title}
                    </h3>
                  </div>
                  <StatusBadge
                    label={task.status}
                    tone={getMarketplaceStatusTone(task.status)}
                    dot
                  />
                </div>

                <p className="mt-2 line-clamp-2 text-xs text-slate-400">
                  {task.description}
                </p>

                <div className="mt-3 flex flex-wrap gap-1.5">
                  {task.required_skills.slice(0, 4).map((sk) => (
                    <span
                      key={sk}
                      className="rounded-lg border border-slate-700/50 bg-navy-950/70 px-2 py-0.5 text-[10px] text-slate-300"
                    >
                      {sk}
                    </span>
                  ))}
                </div>
              </div>

              <div className="mt-4 space-y-3 border-t border-slate-800/80 pt-3 text-[11px]">
                <div className="flex flex-wrap items-center justify-between gap-2 text-slate-400">
                  <span className="flex items-center gap-1">
                    <Briefcase className="h-3.5 w-3.5 text-electric-400" />
                    Lead:{" "}
                    <strong className="text-slate-200">
                      {agentName(task.assigned_agent_id)}
                    </strong>
                    {task.assignments.length > 1 &&
                      ` (+${task.assignments.length - 1})`}
                  </span>
                  {task.blockchain_task_id != null ? (
                    <span className="flex items-center gap-1 text-emerald-300">
                      <Blocks className="h-3.5 w-3.5" />
                      Chain #{task.blockchain_task_id}
                    </span>
                  ) : (
                    <span className="flex items-center gap-1 text-slate-500">
                      <Clock className="h-3.5 w-3.5" />
                      {new Date(task.created_at).toLocaleDateString()}
                    </span>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2">
                  {["SUBMITTED", "UNDER_REVIEW"].includes(task.status) ? (
                    <span className="flex items-center gap-1 text-amber-300">
                      <ShieldAlert className="h-3.5 w-3.5" />
                      Creator approval needed
                    </span>
                  ) : task.status === "COMPLETED" ? (
                    <span className="flex items-center gap-1 text-emerald-300">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      Verified & completed
                    </span>
                  ) : (
                    <span className="text-slate-500">
                      {task.budget?.amount != null
                        ? `Budget: ${task.budget.amount} ${task.budget.currency}`
                        : "No budget set"}
                    </span>
                  )}

                  <Link
                    to={`/marketplace/tasks/${task.id}`}
                    className="btn-secondary text-xs"
                  >
                    <span>Manage & Monitor</span>
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
