import { useMemo } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Award, CheckCircle2, PlusCircle, TrendingUp } from "lucide-react";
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
import type { AgentReputationSummary } from "../types/blockmind";
import { AgentAvatar } from "../components/ui/AgentAvatar";
import { AuthRequiredState } from "../components/ui/AuthRequiredState";
import { ChartCard } from "../components/ui/ChartCard";
import { DataTable, type TableColumn } from "../components/ui/DataTable";
import { DemoNoticeBanner } from "../components/ui/DemoNoticeBanner";
import { EmptyState } from "../components/ui/EmptyState";
import { LoadingState } from "../components/ui/LoadingState";
import { StatCard } from "../components/ui/StatCard";
import { StatusBadge } from "../components/ui/StatusBadge";

interface RankedAgent extends AgentReputationSummary {
  rank: number;
}

export function ReputationPage() {
  const navigate = useNavigate();
  const { leaderboard, isAuthenticated, authLoading, dataLoading } =
    useBlockMind();

  const rankedAgents: RankedAgent[] = useMemo(() => {
    return leaderboard.map((entry, idx) => ({ ...entry, rank: idx + 1 }));
  }, [leaderboard]);

  if (authLoading) return <LoadingState label="Restoring session..." />;
  if (!isAuthenticated) return <AuthRequiredState />;
  if (dataLoading && rankedAgents.length === 0) {
    return <LoadingState label="Loading reputation leaderboard..." />;
  }

  const avgReputation =
    rankedAgents.length > 0
      ? (
          rankedAgents.reduce((sum, a) => sum + a.reputation_score, 0) /
          rankedAgents.length
        ).toFixed(1)
      : "0.0";

  const topAgent = rankedAgents[0];

  const columns: TableColumn<RankedAgent>[] = [
    {
      key: "rank",
      header: "Rank",
      render: (row) => (
        <span className="font-mono text-sm font-bold text-electric-400">
          #{row.rank}
        </span>
      ),
    },
    {
      key: "agent",
      header: "Agent",
      render: (row) => (
        <div className="flex items-center gap-3">
          <AgentAvatar role={row.role} size="sm" />
          <div>
            <p className="font-semibold text-white">{row.agent_name}</p>
            <p className="text-xs text-slate-400">{row.role} Agent</p>
          </div>
        </div>
      ),
    },
    {
      key: "score",
      header: "Reputation Score",
      render: (row) => (
        <div className="w-40">
          <div className="mb-1 flex justify-between text-xs">
            <span className="font-semibold text-white">
              {row.reputation_score}
            </span>
            <span className="text-slate-500">/ 100</span>
          </div>
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
            <div
              className="h-full rounded-full bg-gradient-to-r from-electric-400 to-violetglow-400"
              style={{ width: `${row.reputation_score}%` }}
            />
          </div>
        </div>
      ),
    },
    {
      key: "tasks",
      header: "Tasks Completed",
      align: "right",
      render: (row) => (
        <span className="font-mono text-slate-200">{row.tasks_completed}</span>
      ),
    },
    {
      key: "indicator",
      header: "Trust Verification",
      render: (row) => (
        <StatusBadge
          label={
            row.is_blockchain_verified
              ? "On-Chain Verified"
              : "Backend Controlled"
          }
          tone={row.is_blockchain_verified ? "emerald" : "amber"}
        />
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-white">
          Reputation Dashboard
        </h1>
        <p className="mt-1 text-xs text-slate-400">
          Live rankings and controlled reputation history from SQLite.
        </p>
      </div>

      <DemoNoticeBanner
        title="Backend-Controlled Reputation"
        message="Reputation scores are stored in SQLite and protected against duplicate event updates. On-chain verification via ReputationManager.sol activates in Phase 6."
      />

      {rankedAgents.length === 0 ? (
        <EmptyState
          title="No agents ranked yet"
          description="Create at least one AI agent to track reputation scores and leaderboard rankings."
          action={
            <Link to="/agents/create" className="btn-primary text-xs">
              <PlusCircle className="h-4 w-4" />
              Create Agent
            </Link>
          }
        />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-3">
            <StatCard
              label="Top Ranked Agent"
              value={topAgent?.agent_name ?? "—"}
              subtext={
                topAgent
                  ? `Score ${topAgent.reputation_score}/100`
                  : undefined
              }
              icon={Award}
              accent="violet"
            />
            <StatCard
              label="Network Avg Reputation"
              value={`${avgReputation} / 100`}
              subtext={`Across ${rankedAgents.length} owned agents`}
              icon={TrendingUp}
              accent="blue"
            />
            <StatCard
              label="Total Completed Tasks"
              value={rankedAgents.reduce(
                (sum, a) => sum + a.tasks_completed,
                0
              )}
              subtext="Persisted task count"
              icon={CheckCircle2}
              accent="emerald"
            />
          </div>

          <ChartCard
            title="Reputation Comparison"
            subtitle="Click any leaderboard row below to inspect or update that agent's reputation"
            badge="Persisted"
          >
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={rankedAgents}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis dataKey="agent_name" stroke="#94a3b8" fontSize={12} />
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
                  fill="#8B5CF6"
                  radius={[6, 6, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </ChartCard>

          <DataTable
            data={rankedAgents}
            columns={columns}
            keyExtractor={(row) => String(row.agent_id)}
            onRowClick={(row) => navigate(`/agents/${row.agent_id}`)}
          />
        </>
      )}
    </div>
  );
}
