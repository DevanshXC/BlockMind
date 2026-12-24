import { ArrowUpRight, Award, CheckCircle2 } from "lucide-react";
import { Link } from "react-router-dom";
import type { Agent } from "../../types/blockmind";
import { AgentAvatar } from "./AgentAvatar";
import { getAgentStatusTone, StatusBadge } from "./StatusBadge";

export function AgentCard({ agent }: { agent: Agent }) {
  return (
    <div className="glass-card-hover flex h-full flex-col justify-between rounded-2xl p-5">
      <div>
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <AgentAvatar role={agent.role} />
            <div>
              <h3 className="text-base font-semibold text-white">
                {agent.name}
              </h3>
              <p className="text-xs text-electric-400">{agent.role} Agent</p>
            </div>
          </div>
          <StatusBadge
            label={agent.status}
            tone={getAgentStatusTone(agent.status)}
            dot
          />
        </div>

        <p className="mt-3.5 line-clamp-3 text-xs leading-relaxed text-slate-400">
          {agent.description}
        </p>

        <div className="mt-4 flex flex-wrap gap-1.5">
          {agent.capabilities.slice(0, 3).map((cap) => (
            <span
              key={cap}
              className="rounded-lg border border-slate-700/50 bg-navy-950/70 px-2 py-0.5 text-[11px] text-slate-300"
            >
              {cap}
            </span>
          ))}
          {agent.capabilities.length > 3 && (
            <span className="rounded-lg border border-slate-700/40 bg-navy-950/50 px-2 py-0.5 text-[11px] text-slate-400">
              +{agent.capabilities.length - 3}
            </span>
          )}
        </div>
      </div>

      <div className="mt-5 border-t border-slate-800/80 pt-4">
        <div className="mb-3.5 flex items-center justify-between text-xs">
          <span className="flex items-center gap-1.5 text-slate-300">
            <Award className="h-3.5 w-3.5 text-violetglow-400" />
            Reputation:{" "}
            <strong className="text-white">{agent.reputationScore}</strong>/100
          </span>
          <span className="flex items-center gap-1.5 text-slate-400">
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
            {agent.tasksCompleted} tasks
          </span>
        </div>

        <Link
          to={`/agents/${agent.id}`}
          className="btn-secondary w-full justify-between text-xs"
        >
          <span>View Details</span>
          <ArrowUpRight className="h-3.5 w-3.5" />
        </Link>
      </div>
    </div>
  );
}
