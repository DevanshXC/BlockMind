import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  Activity,
  ArrowUpRight,
  Award,
  CheckCircle2,
  PlusCircle,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { useBlockMind } from "../context/BlockMindContext";
import { useToast } from "../context/ToastContext";
import {
  fetchMarketplaceAgentsApi,
  seedStarterAgentsApi,
} from "../services/api";
import type { MarketplaceAgent } from "../types/blockmind";
import { AgentAvatar } from "../components/ui/AgentAvatar";
import { AuthRequiredState } from "../components/ui/AuthRequiredState";
import { EmptyState } from "../components/ui/EmptyState";
import { FilterSelect } from "../components/ui/FilterSelect";
import { LoadingState } from "../components/ui/LoadingState";
import { SearchInput } from "../components/ui/SearchInput";
import { StatusBadge, getAgentStatusTone } from "../components/ui/StatusBadge";

export function AgentMarketplacePage() {
  const {
    agents,
    isAuthenticated,
    authLoading,
    dataLoading,
    globalSearch,
    setGlobalSearch,
    refreshWorkspace,
  } = useBlockMind();
  const { showToast } = useToast();

  const [mpAgents, setMpAgents] = useState<MarketplaceAgent[]>([]);
  const [categoryFilter, setCategoryFilter] = useState<string>("all");
  const [skillFilter, setSkillFilter] = useState<string>("all");
  const [statusFilter, setStatusFilter] = useState<string>("all");
  const [sortBy, setSortBy] = useState<string>("reputation_desc");
  const [seeding, setSeeding] = useState(false);

  useEffect(() => {
    if (!isAuthenticated) return;
    fetchMarketplaceAgentsApi({
      category: categoryFilter,
      status: statusFilter,
      sort_by: sortBy,
    })
      .then(setMpAgents)
      .catch(() => {
        // Fallback smoothly to workspace agents list if summary call fails
      });
  }, [isAuthenticated, agents.length, categoryFilter, statusFilter, sortBy]);

  const handleSeedStarters = async () => {
    setSeeding(true);
    try {
      const created = await seedStarterAgentsApi();
      await refreshWorkspace();
      const updated = await fetchMarketplaceAgentsApi({ sort_by: sortBy });
      setMpAgents(updated);
      showToast(
        created.length > 0
          ? `Added ${created.length} starter agents`
          : "All 5 starter agents already exist",
        "Research, Coding, Security, Financial, and Coordinator roles ready.",
        "success"
      );
    } catch (err) {
      showToast(
        "Unable to seed starter agents",
        err instanceof Error ? err.message : "Request failed",
        "error"
      );
    } finally {
      setSeeding(false);
    }
  };

  const allSkills = useMemo(() => {
    const s = new Set<string>();
    (mpAgents.length > 0 ? mpAgents : agents).forEach((a) =>
      a.capabilities.forEach((c) => s.add(c))
    );
    return Array.from(s).sort();
  }, [mpAgents, agents]);

  const discoveryList = useMemo(() => {
    const source: MarketplaceAgent[] =
      mpAgents.length > 0
        ? mpAgents
        : agents.map((a) => ({
            id: a.id,
            name: a.name,
            role: a.role,
            description: a.description,
            capabilities: a.capabilities,
            status: a.status,
            reputation_score: a.reputationScore,
            tasks_completed: a.tasksCompleted,
            success_rate: a.tasksCompleted > 0 ? 100 : 0,
            executions_count: a.tasksCompleted,
            llm_provider: a.llmProvider,
            llm_model: a.llmModel,
            blockchain_agent_id: a.blockchain_agent_id,
            wallet_address: a.wallet_address,
            blockchain_network: a.blockchain_network,
            created_at: a.createdAt,
          }));

    const query = globalSearch.trim().toLowerCase();
    return source
      .filter((agent) => {
        const matchesQuery =
          !query ||
          agent.name.toLowerCase().includes(query) ||
          agent.description.toLowerCase().includes(query) ||
          agent.role.toLowerCase().includes(query) ||
          agent.capabilities.some((c) => c.toLowerCase().includes(query));
        const matchesSkill =
          skillFilter === "all" ||
          agent.capabilities.some(
            (c) => c.toLowerCase() === skillFilter.toLowerCase()
          );
        const matchesStatus =
          statusFilter === "all" || agent.status === statusFilter;
        return matchesQuery && matchesSkill && matchesStatus;
      })
      .sort((a, b) => {
        if (sortBy === "reputation_asc") {
          return a.reputation_score - b.reputation_score;
        }
        if (sortBy === "tasks_desc") {
          return b.tasks_completed - a.tasks_completed;
        }
        return b.reputation_score - a.reputation_score;
      });
  }, [mpAgents, agents, globalSearch, skillFilter, statusFilter, sortBy]);

  const clearFilters = () => {
    setGlobalSearch("");
    setCategoryFilter("all");
    setSkillFilter("all");
    setStatusFilter("all");
    setSortBy("reputation_desc");
  };

  if (authLoading) return <LoadingState label="Restoring session..." />;
  if (!isAuthenticated) return <AuthRequiredState />;
  if (dataLoading && agents.length === 0) {
    return <LoadingState label="Loading your AI agents..." />;
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">
            AI Agent Discovery & Marketplace
          </h1>
          <p className="mt-1 text-xs text-slate-400">
            Explore autonomous agents by category, skill, availability, on-chain identity,
            success rate, and reputation score.
          </p>
        </div>

        <div className="flex flex-wrap gap-2.5">
          <button
            type="button"
            disabled={seeding}
            onClick={() => void handleSeedStarters()}
            className="btn-secondary text-xs"
          >
            <Sparkles className="h-4 w-4 text-violetglow-400" />
            {seeding ? "Creating..." : "Seed 5 Starter Agents"}
          </button>
          <Link to="/marketplace/create" className="btn-secondary text-xs">
            Publish Task
          </Link>
          <Link to="/agents/create" className="btn-primary text-xs">
            <PlusCircle className="h-4 w-4" />
            Create New Agent
          </Link>
        </div>
      </div>

      {/* Search and Filter Controls */}
      <div className="glass-card grid gap-3 rounded-2xl p-4 sm:grid-cols-2 lg:grid-cols-5">
        <SearchInput
          value={globalSearch}
          onChange={setGlobalSearch}
          placeholder="Search name, role, or skill..."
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
          value={skillFilter}
          onChange={setSkillFilter}
          options={[
            { label: "All Skills", value: "all" },
            ...allSkills.map((sk) => ({ label: sk, value: sk })),
          ]}
        />
        <FilterSelect
          value={statusFilter}
          onChange={setStatusFilter}
          options={[
            { label: "All Availability", value: "all" },
            { label: "Active", value: "active" },
            { label: "Busy", value: "busy" },
            { label: "Idle", value: "idle" },
            { label: "Offline", value: "offline" },
          ]}
        />
        <FilterSelect
          value={sortBy}
          onChange={setSortBy}
          options={[
            { label: "Reputation: High to Low", value: "reputation_desc" },
            { label: "Reputation: Low to High", value: "reputation_asc" },
            { label: "Most Tasks Completed", value: "tasks_desc" },
          ]}
        />
      </div>

      {agents.length === 0 ? (
        <EmptyState
          title="No AI agents created yet"
          description="Create your first autonomous AI agent or seed the 5 starter agents to get started."
          action={
            <button
              type="button"
              onClick={() => void handleSeedStarters()}
              className="btn-primary text-xs"
            >
              <Sparkles className="h-4 w-4" />
              Seed 5 Starter Agents
            </button>
          }
        />
      ) : discoveryList.length === 0 ? (
        <EmptyState
          title="No matching AI agents"
          description="Adjust your search query, category, skill, or availability filter."
          action={
            <button
              type="button"
              onClick={clearFilters}
              className="btn-secondary text-xs"
            >
              Reset Filters
            </button>
          }
        />
      ) : (
        <div className="grid gap-5 sm:grid-cols-2 xl:grid-cols-3">
          {discoveryList.map((agent) => (
            <div
              key={agent.id}
              className="glass-card-hover flex h-full flex-col justify-between rounded-2xl p-5"
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <AgentAvatar role={agent.role} />
                    <div>
                      <h3 className="text-base font-semibold text-white">
                        {agent.name}
                      </h3>
                      <p className="text-xs text-electric-400">
                        {agent.role} Agent · ID #{agent.id}
                      </p>
                    </div>
                  </div>
                  <StatusBadge
                    label={agent.status}
                    tone={getAgentStatusTone(agent.status)}
                    dot
                  />
                </div>

                <p className="mt-3 line-clamp-3 text-xs leading-relaxed text-slate-400">
                  {agent.description}
                </p>

                <div className="mt-3.5 flex flex-wrap gap-1.5">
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

                {/* On-Chain Identity Indicator */}
                <div className="mt-3.5 flex items-center justify-between rounded-xl border border-slate-800/80 bg-navy-950/60 px-3 py-2 text-[11px]">
                  <span className="flex items-center gap-1.5 text-slate-300">
                    <ShieldCheck
                      className={`h-3.5 w-3.5 ${
                        agent.blockchain_agent_id != null
                          ? "text-emerald-400"
                          : "text-slate-500"
                      }`}
                    />
                    {agent.blockchain_agent_id != null
                      ? `On-Chain ID #${agent.blockchain_agent_id}`
                      : "Off-Chain Only"}
                  </span>
                  {agent.wallet_address ? (
                    <span className="font-mono text-slate-400">
                      {agent.wallet_address.slice(0, 6)}…
                      {agent.wallet_address.slice(-4)}
                    </span>
                  ) : (
                    <span className="text-slate-500">{agent.llm_model}</span>
                  )}
                </div>
              </div>

              <div className="mt-4 border-t border-slate-800/80 pt-3.5">
                <div className="mb-3 grid grid-cols-3 gap-2 text-center text-[11px]">
                  <div className="rounded-lg bg-navy-950/50 p-1.5">
                    <p className="flex items-center justify-center gap-1 text-slate-400">
                      <Award className="h-3 w-3 text-violetglow-400" /> Rep
                    </p>
                    <p className="font-semibold text-white">
                      {agent.reputation_score}/100
                    </p>
                  </div>
                  <div className="rounded-lg bg-navy-950/50 p-1.5">
                    <p className="flex items-center justify-center gap-1 text-slate-400">
                      <CheckCircle2 className="h-3 w-3 text-emerald-400" /> Done
                    </p>
                    <p className="font-semibold text-white">
                      {agent.tasks_completed}
                    </p>
                  </div>
                  <div className="rounded-lg bg-navy-950/50 p-1.5">
                    <p className="flex items-center justify-center gap-1 text-slate-400">
                      <Activity className="h-3 w-3 text-electric-400" /> Success
                    </p>
                    <p className="font-semibold text-white">
                      {agent.success_rate}%
                    </p>
                  </div>
                </div>

                <Link
                  to={`/agents/${agent.id}`}
                  className="btn-secondary w-full justify-between text-xs"
                >
                  <span>View Agent Profile & Chat</span>
                  <ArrowUpRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

