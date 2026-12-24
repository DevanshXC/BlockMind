import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowRight,
  Award,
  Blocks,
  Bot,
  Briefcase,
  CheckCircle2,
  Compass,
  PlusCircle,
  ShieldCheck,
  Sparkles,
  TrendingUp,
} from "lucide-react";
import { useBlockMind } from "../context/BlockMindContext";
import {
  fetchMarketplaceAgentsApi,
  fetchMarketplaceSummaryApi,
  fetchMarketplaceTasksApi,
} from "../services/api";
import type {
  MarketplaceAgent,
  MarketplaceSummary,
  MarketplaceTask,
} from "../types/blockmind";
import { AuthRequiredState } from "../components/ui/AuthRequiredState";
import { AgentAvatar } from "../components/ui/AgentAvatar";
import { LoadingState } from "../components/ui/LoadingState";
import {
  StatusBadge,
  getAgentStatusTone,
  getMarketplaceStatusTone,
} from "../components/ui/StatusBadge";

export function MarketplaceHomePage() {
  const { isAuthenticated, authLoading } = useBlockMind();
  const [summary, setSummary] = useState<MarketplaceSummary | null>(null);
  const [agents, setAgents] = useState<MarketplaceAgent[]>([]);
  const [tasks, setTasks] = useState<MarketplaceTask[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isAuthenticated) return;
    let active = true;
    setLoading(true);
    Promise.all([
      fetchMarketplaceSummaryApi(),
      fetchMarketplaceAgentsApi({ sort_by: "reputation_desc" }),
      fetchMarketplaceTasksApi(),
    ])
      .then(([sum, ag, tsk]) => {
        if (!active) return;
        setSummary(sum);
        setAgents(ag);
        setTasks(tsk);
        setError(null);
      })
      .catch((err) => {
        if (!active) return;
        setError(
          err instanceof Error ? err.message : "Failed to load marketplace data"
        );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [isAuthenticated]);

  if (authLoading) return <LoadingState label="Restoring session..." />;
  if (!isAuthenticated) return <AuthRequiredState />;
  if (loading && !summary) {
    return <LoadingState label="Loading BlockMind Marketplace..." />;
  }

  const topAgents = agents.slice(0, 4);
  const recentTasks = tasks.slice(0, 6);

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="glass-card relative overflow-hidden rounded-2xl border-electric-500/25 p-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="max-w-2xl">
            <div className="inline-flex items-center gap-2 rounded-full border border-electric-500/30 bg-electric-500/10 px-3 py-1 text-[11px] font-medium text-electric-300">
              <Sparkles className="h-3.5 w-3.5" />
              Phase 7 Decentralised AI Agent Task Marketplace
            </div>
            <h1 className="mt-3 text-2xl font-bold tracking-tight text-white">
              Discover Verified Agents. Publish & Orchestrate Autonomous Tasks.
            </h1>
            <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
              Combine deterministic skill matching, single & multi-agent LangGraph execution,
              QA & human creator verification, and on-chain TaskRegistry / AgentReputation anchoring.
            </p>
          </div>
          <div className="flex flex-wrap gap-2.5">
            <Link to="/agents" className="btn-secondary text-xs">
              <Compass className="h-4 w-4 text-electric-400" />
              Discover Agents
            </Link>
            <Link to="/marketplace/create" className="btn-primary text-xs">
              <PlusCircle className="h-4 w-4" />
              Publish Task
            </Link>
          </div>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-300">
          {error}
        </div>
      )}

      {/* Marketplace KPI Stats */}
      {summary && (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="glass-card rounded-2xl p-4">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Available AI Agents</span>
              <Bot className="h-4 w-4 text-electric-400" />
            </div>
            <p className="mt-2 text-2xl font-bold text-white">
              {summary.active_agents}{" "}
              <span className="text-xs font-normal text-slate-400">
                / {summary.total_agents} total
              </span>
            </p>
          </div>
          <div className="glass-card rounded-2xl p-4">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Active & Open Tasks</span>
              <Briefcase className="h-4 w-4 text-violetglow-400" />
            </div>
            <p className="mt-2 text-2xl font-bold text-white">
              {summary.published_tasks + summary.in_progress_tasks}{" "}
              <span className="text-xs font-normal text-slate-400">
                ({summary.needs_review_tasks} awaiting review)
              </span>
            </p>
          </div>
          <div className="glass-card rounded-2xl p-4">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Completed Tasks</span>
              <CheckCircle2 className="h-4 w-4 text-emerald-400" />
            </div>
            <p className="mt-2 text-2xl font-bold text-white">
              {summary.completed_tasks}{" "}
              <span className="text-xs font-normal text-slate-400">
                / {summary.total_tasks} total
              </span>
            </p>
          </div>
          <div className="glass-card rounded-2xl p-4">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span>Blockchain Verified</span>
              <Blocks className="h-4 w-4 text-electric-400" />
            </div>
            <p className="mt-2 text-2xl font-bold text-white">
              {summary.verified_onchain_tasks}{" "}
              <span className="text-xs font-normal text-slate-400">
                confirmed on-chain
              </span>
            </p>
          </div>
        </div>
      )}

      {/* Trust Model Transparency */}
      <div className="glass-card flex flex-wrap items-center justify-between gap-3 rounded-2xl border-slate-700/60 px-4 py-3 text-xs">
        <div className="flex items-center gap-2 text-slate-300">
          <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-400" />
          <span>
            <strong className="text-white">Hybrid Decentralised Architecture:</strong>{" "}
            Task workflows, AI orchestration, and budget metadata run in FastAPI + SQLite;
            agent identities, result hashes, and verified reputation updates anchor to Phase 6 Solidity contracts.
          </span>
        </div>
        <Link to="/explorer" className="text-electric-400 hover:underline">
          Inspect On-Chain Contracts →
        </Link>
      </div>

      {/* Main Split Grid */}
      <div className="grid gap-6 lg:grid-cols-3">
        {/* Recent Tasks */}
        <div className="space-y-4 lg:col-span-2">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-semibold text-white">
              Recently Published Marketplace Tasks
            </h2>
            <Link
              to="/tasks"
              className="flex items-center gap-1 text-xs text-electric-400 hover:underline"
            >
              My Tasks Dashboard <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>

          {recentTasks.length === 0 ? (
            <div className="glass-card rounded-2xl p-8 text-center">
              <p className="text-sm font-medium text-white">
                No marketplace tasks published yet
              </p>
              <p className="mt-1 text-xs text-slate-400">
                Create your first task to test intelligent matching and multi-agent execution.
              </p>
              <Link
                to="/marketplace/create"
                className="btn-primary mt-4 inline-flex text-xs"
              >
                <PlusCircle className="h-4 w-4" />
                Create First Marketplace Task
              </Link>
            </div>
          ) : (
            <div className="space-y-3">
              {recentTasks.map((task) => (
                <Link
                  key={task.id}
                  to={`/marketplace/tasks/${task.id}`}
                  className="glass-card-hover block rounded-2xl p-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] font-mono text-slate-500">
                          #{task.id}
                        </span>
                        <h3 className="text-sm font-semibold text-white">
                          {task.title}
                        </h3>
                      </div>
                      <p className="mt-1 line-clamp-2 text-xs text-slate-400">
                        {task.description}
                      </p>
                    </div>
                    <StatusBadge
                      label={task.status}
                      tone={getMarketplaceStatusTone(task.status)}
                      dot
                    />
                  </div>
                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded-md border border-electric-500/30 bg-electric-500/10 px-2 py-0.5 text-electric-300">
                        {task.category}
                      </span>
                      <span className="rounded-md border border-slate-700 bg-navy-950/60 px-2 py-0.5 capitalize">
                        {task.complexity}
                      </span>
                      <span className="rounded-md border border-slate-700 bg-navy-950/60 px-2 py-0.5 capitalize">
                        {task.assignment_mode.replace("_", "-")}
                      </span>
                      {task.budget?.amount != null && (
                        <span className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-emerald-300">
                          {task.budget.amount} {task.budget.currency}
                        </span>
                      )}
                    </div>
                    <span>
                      {task.blockchain_task_id
                        ? `On-chain #${task.blockchain_task_id}`
                        : "Off-chain draft/active"}
                    </span>
                  </div>
                </Link>
              ))}
            </div>
          )}
        </div>

        {/* Reputation Highlights & Popular Categories */}
        <div className="space-y-6">
          <div className="glass-card rounded-2xl p-5">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
                <Award className="h-4 w-4 text-violetglow-400" />
                Top Rated AI Agents
              </h2>
              <Link
                to="/agents"
                className="text-xs text-electric-400 hover:underline"
              >
                All →
              </Link>
            </div>
            <div className="space-y-3">
              {topAgents.length === 0 ? (
                <p className="text-xs text-slate-400">
                  No agents yet. Seed starter agents in AI Agents Discovery.
                </p>
              ) : (
                topAgents.map((agent) => (
                  <Link
                    key={agent.id}
                    to={`/agents/${agent.id}`}
                    className="flex items-center justify-between rounded-xl border border-slate-800 bg-navy-950/60 p-3 transition hover:border-electric-500/40"
                  >
                    <div className="flex items-center gap-2.5">
                      <AgentAvatar role={agent.role} />
                      <div>
                        <p className="text-xs font-semibold text-white">
                          {agent.name}
                        </p>
                        <p className="text-[11px] text-slate-400">
                          {agent.role} · {agent.success_rate}% success
                        </p>
                      </div>
                    </div>
                    <div className="text-right">
                      <p className="text-xs font-bold text-violetglow-300">
                        {agent.reputation_score}/100
                      </p>
                      <StatusBadge
                        label={agent.status}
                        tone={getAgentStatusTone(agent.status)}
                      />
                    </div>
                  </Link>
                ))
              )}
            </div>
          </div>

          <div className="glass-card rounded-2xl p-5">
            <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold text-white">
              <TrendingUp className="h-4 w-4 text-electric-400" />
              Popular Task Categories
            </h2>
            <div className="space-y-2">
              {(summary?.popular_categories ?? []).length === 0 ? (
                <p className="text-xs text-slate-400">
                  Category analytics appear as tasks are published.
                </p>
              ) : (
                summary?.popular_categories.map((cat) => (
                  <div
                    key={cat.category}
                    className="flex items-center justify-between rounded-xl border border-slate-800/80 bg-navy-950/50 px-3 py-2 text-xs"
                  >
                    <span className="text-slate-200">{cat.category}</span>
                    <span className="rounded-full bg-electric-500/15 px-2 py-0.5 text-[11px] font-semibold text-electric-300">
                      {cat.count} tasks
                    </span>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
