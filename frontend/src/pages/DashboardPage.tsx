import { useState } from "react";
import { Link } from "react-router-dom";
import {
  Activity,
  ArrowRight,
  Award,
  Blocks,
  Bot,
  Briefcase,
  CheckCircle2,
  Clock,
  Network,
  PlusCircle,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useBlockMind } from "../context/BlockMindContext";
import { useToast } from "../context/ToastContext";
import { fetchSystemHealth } from "../services/api";
import { AuthRequiredState } from "../components/ui/AuthRequiredState";
import { ChartCard } from "../components/ui/ChartCard";
import { EmptyState } from "../components/ui/EmptyState";
import { LoadingState } from "../components/ui/LoadingState";
import { StatCard } from "../components/ui/StatCard";
import {
  getTaskStatusTone,
  StatusBadge,
} from "../components/ui/StatusBadge";

export function DashboardPage() {
  const {
    isAuthenticated,
    authLoading,
    dataLoading,
    apiError,
    dashboardStats,
    dashboardActivity,
    dashboardPerformance,
    tasks,
  } = useBlockMind();
  const { showToast } = useToast();
  const [backendStatus, setBackendStatus] = useState<string>("connected");

  const handleCheckBackend = async () => {
    setBackendStatus("checking...");
    try {
      const res = await fetchSystemHealth();
      setBackendStatus(res.status === "ok" ? "online" : res.status);
      showToast(
        "FastAPI health verified",
        `DB: ${res.database_dialect.toUpperCase()} (${res.current_phase})`,
        "success"
      );
    } catch {
      setBackendStatus("unreachable");
      showToast("Backend unreachable", "Ensure uvicorn is running on port 8000.", "error");
    }
  };

  if (authLoading) {
    return <LoadingState label="Restoring session..." />;
  }

  if (!isAuthenticated) {
    return <AuthRequiredState />;
  }

  if (dataLoading && !dashboardStats) {
    return <LoadingState label="Loading dashboard metrics from SQLite..." />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">
            Network Overview
          </h1>
          <p className="mt-1 text-xs text-slate-400">
            Live SQLite-persisted metrics for your BlockMind agents, tasks, and
            controlled reputation logs.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => void handleCheckBackend()}
            className="rounded-full border border-slate-700/60 bg-navy-900/70 px-3 py-1.5 text-[11px] text-slate-300 transition hover:border-electric-400/40"
          >
            API Health:{" "}
            <strong className="text-emerald-400">{backendStatus}</strong>
          </button>
          <Link to="/agents/create" className="btn-primary py-2 text-xs">
            <PlusCircle className="h-3.5 w-3.5" />
            Create Agent
          </Link>
        </div>
      </div>

      {apiError && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
          {apiError}
        </div>
      )}

      {/* KPI Cards */}
      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <StatCard
          label="Total AI Agents"
          value={dashboardStats?.total_agents ?? 0}
          subtext="Persisted in DB"
          icon={Bot}
          accent="blue"
        />
        <StatCard
          label="Active Agents"
          value={dashboardStats?.active_agents ?? 0}
          subtext="Active or busy"
          icon={Activity}
          accent="emerald"
        />
        <StatCard
          label="Tasks Completed"
          value={dashboardStats?.completed_tasks ?? 0}
          subtext={`Of ${dashboardStats?.total_tasks ?? 0} total`}
          icon={CheckCircle2}
          accent="violet"
        />
        <StatCard
          label="Pending Tasks"
          value={dashboardStats?.pending_tasks ?? 0}
          subtext="Pending / Assigned / In Progress"
          icon={Clock}
          accent="amber"
        />
        <StatCard
          label="Avg Reputation"
          value={dashboardStats?.average_reputation ?? 0}
          subtext="Backend-controlled score"
          icon={Award}
          accent="violet"
        />
      </section>

      {/* Quick Action Bar */}
      <section className="glass-card flex flex-wrap items-center justify-between gap-3 rounded-2xl px-5 py-4">
        <span className="text-xs font-semibold uppercase tracking-wider text-slate-300">
          Quick Actions
        </span>
        <div className="flex flex-wrap gap-2.5">
          <Link to="/agents/create" className="btn-secondary py-2 text-xs">
            <PlusCircle className="h-3.5 w-3.5 text-electric-400" />
            New Agent
          </Link>
          <Link to="/tasks" className="btn-secondary py-2 text-xs">
            <Briefcase className="h-3.5 w-3.5 text-violetglow-400" />
            Task Marketplace
          </Link>
          <Link to="/network" className="btn-secondary py-2 text-xs">
            <Network className="h-3.5 w-3.5 text-emerald-400" />
            Agent Network
          </Link>
          <Link to="/explorer" className="btn-secondary py-2 text-xs">
            <Blocks className="h-3.5 w-3.5 text-amber-400" />
            Explorer (Mock Preview)
          </Link>
        </div>
      </section>

      {/* Performance Chart */}
      {dashboardPerformance.length === 0 ? (
        <EmptyState
          title="Your workspace is empty"
          description="Create your first AI agent and publish a task to populate live performance charts and activity logs."
          action={
            <Link to="/agents/create" className="btn-primary text-xs">
              <PlusCircle className="h-4 w-4" />
              Create Your First Agent
            </Link>
          }
        />
      ) : (
        <section className="grid gap-5 lg:grid-cols-2">
          <ChartCard
            title="Agent Reputation Scores"
            subtitle="Live scores from SQLite database"
            badge="Persisted"
          >
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={dashboardPerformance}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis dataKey="name" stroke="#94a3b8" fontSize={12} />
                <YAxis domain={[0, 100]} stroke="#94a3b8" fontSize={12} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#0B1126",
                    borderColor: "#334155",
                    borderRadius: "12px",
                    fontSize: "12px",
                  }}
                />
                <Bar
                  dataKey="reputation_score"
                  fill="#38BDF8"
                  radius={[6, 6, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </ChartCard>

          <ChartCard
            title="Tasks Completed vs. Assigned"
            subtitle="Per-agent workload tracked by FastAPI"
            badge="Persisted"
          >
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={dashboardPerformance}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis dataKey="name" stroke="#94a3b8" fontSize={12} />
                <YAxis allowDecimals={false} stroke="#94a3b8" fontSize={12} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#0B1126",
                    borderColor: "#334155",
                    borderRadius: "12px",
                    fontSize: "12px",
                  }}
                />
                <Bar
                  dataKey="tasks_completed"
                  name="Completed"
                  fill="#8B5CF6"
                  radius={[6, 6, 0, 0]}
                />
                <Bar
                  dataKey="assigned_tasks_count"
                  name="Assigned"
                  fill="#38BDF8"
                  radius={[6, 6, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </ChartCard>
        </section>
      )}

      {/* Activity Feed & Recent Tasks */}
      <section className="grid gap-5 lg:grid-cols-2">
        <div className="glass-card rounded-2xl p-5">
          <div className="mb-4 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-white">
              Recent Agent Activity
            </h3>
            <Link
              to="/agents"
              className="inline-flex items-center gap-1 text-xs text-electric-400 hover:underline"
            >
              All Agents
              <ArrowRight className="h-3 w-3" />
            </Link>
          </div>
          {dashboardActivity.length === 0 ? (
            <p className="text-xs text-slate-400">
              No persisted agent activity yet.
            </p>
          ) : (
            <div className="space-y-3">
              {dashboardActivity.slice(0, 5).map((log) => (
                <div
                  key={log.id}
                  className="rounded-xl border border-slate-800/80 bg-navy-950/60 p-3 text-xs"
                >
                  <div className="flex items-center justify-between text-slate-400">
                    <Link
                      to={`/agents/${log.agent_id}`}
                      className="font-medium text-electric-400 hover:underline"
                    >
                      {log.agent_name}
                    </Link>
                    <span className="font-mono text-[10px]">
                      {new Date(log.created_at).toLocaleString()}
                    </span>
                  </div>
                  <p className="mt-1.5 text-slate-300">{log.action}</p>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="glass-card rounded-2xl p-5">
          <div className="mb-4 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-white">Recent Tasks</h3>
            <Link
              to="/tasks"
              className="inline-flex items-center gap-1 text-xs text-electric-400 hover:underline"
            >
              All Tasks
              <ArrowRight className="h-3 w-3" />
            </Link>
          </div>
          {tasks.length === 0 ? (
            <p className="text-xs text-slate-400">No tasks created yet.</p>
          ) : (
            <div className="space-y-3">
              {tasks.slice(0, 5).map((task) => (
                <div
                  key={task.id}
                  className="rounded-xl border border-slate-800/80 bg-navy-950/60 p-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] text-electric-400">
                      #{task.id}
                    </span>
                    <StatusBadge
                      label={task.status}
                      tone={getTaskStatusTone(task.status)}
                      dot
                    />
                  </div>
                  <p className="mt-1.5 line-clamp-1 text-xs font-medium text-slate-200">
                    {task.title}
                  </p>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
