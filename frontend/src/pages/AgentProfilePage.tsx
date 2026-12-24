import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft,
  Award,
  Blocks,
  CheckCircle2,
  Clock,
  Cpu,
  Edit3,
  ShieldAlert,
  ShieldCheck,
  Terminal,
  Trash2,
} from "lucide-react";
import { useBlockMind } from "../context/BlockMindContext";
import { useToast } from "../context/ToastContext";
import { useWallet } from "../context/WalletContext";
import {
  ApiError,
  fetchAgentByIdApi,
  fetchAgentExecutionHistoryApi,
  fetchAgentHistoryApi,
  fetchAgentReputationHistoryApi,
  fetchBlockchainNetworkApi,
  registerAgentOnchainApi,
} from "../services/api";
import type {
  AIExecutionLog,
  Agent,
  AgentActivityItem,
  AgentStatus,
  ReputationLogItem,
} from "../types/blockmind";
import { AgentAvatar } from "../components/ui/AgentAvatar";
import { AgentChatPanel } from "../components/ui/AgentChatPanel";
import { AuthRequiredState } from "../components/ui/AuthRequiredState";
import { DemoNoticeBanner } from "../components/ui/DemoNoticeBanner";
import { EmptyState } from "../components/ui/EmptyState";
import { FormField } from "../components/ui/FormField";
import { LoadingState } from "../components/ui/LoadingState";
import { Modal } from "../components/ui/Modal";
import { StatCard } from "../components/ui/StatCard";
import {
  getAgentStatusTone,
  getTaskStatusTone,
  StatusBadge,
} from "../components/ui/StatusBadge";

export function AgentProfilePage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const {
    isAuthenticated,
    authLoading,
    tasks,
    updateAgent,
    deleteAgent,
    recordReputationUpdate,
    refreshWorkspace,
  } = useBlockMind();
  const { showToast } = useToast();
  const { account, registerAgentWithMetaMask } = useWallet();

  const agentId = Number(id);
  const [agent, setAgent] = useState<Agent | null>(null);
  const [history, setHistory] = useState<AgentActivityItem[]>([]);
  const [repHistory, setRepHistory] = useState<ReputationLogItem[]>([]);
  const [execHistory, setExecHistory] = useState<AIExecutionLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Edit / Delete / Reputation Modals
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [repOpen, setRepOpen] = useState(false);

  const [editName, setEditName] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editStatus, setEditStatus] = useState<AgentStatus>("active");
  const [editPrompt, setEditPrompt] = useState("");

  const [repDelta, setRepDelta] = useState("5");
  const [repReason, setRepReason] = useState("");
  const [repEventKey, setRepEventKey] = useState("");
  const [busy, setBusy] = useState(false);

  const loadAgentDetail = useCallback(async () => {
    if (!isAuthenticated || Number.isNaN(agentId)) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [agentData, actLogs, repLogs, execLogs] = await Promise.all([
        fetchAgentByIdApi(agentId),
        fetchAgentHistoryApi(agentId),
        fetchAgentReputationHistoryApi(agentId),
        fetchAgentExecutionHistoryApi(agentId),
      ]);
      setAgent(agentData);
      setHistory(actLogs);
      setRepHistory(repLogs);
      setExecHistory(execLogs);
      setEditName(agentData.name);
      setEditDescription(agentData.description);
      setEditStatus(agentData.status);
      setEditPrompt(agentData.systemPrompt);
    } catch (err) {
      setError(
        err instanceof ApiError || err instanceof Error
          ? err.message
          : "Unable to load agent"
      );
    } finally {
      setLoading(false);
    }
  }, [agentId, isAuthenticated]);

  useEffect(() => {
    void loadAgentDetail();
  }, [loadAgentDetail]);

  if (authLoading) return <LoadingState label="Restoring session..." />;
  if (!isAuthenticated) return <AuthRequiredState />;
  if (loading) return <LoadingState label="Loading agent profile..." />;

  if (error || !agent) {
    return (
      <EmptyState
        title="Agent unavailable"
        description={
          error ?? "The requested agent does not exist or belongs to another user."
        }
        action={
          <Link to="/agents" className="btn-primary text-xs">
            Back to AI Agent Marketplace
          </Link>
        }
      />
    );
  }

  const agentTasks = tasks.filter((t) => t.assignedAgentId === agent.id);

  const handleEditSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await updateAgent(agent.id, {
        name: editName,
        description: editDescription,
        status: editStatus,
        systemPrompt: editPrompt,
      });
      showToast("Agent updated", "Saved changes to SQLite.", "success");
      setEditOpen(false);
      await loadAgentDetail();
    } catch (err) {
      showToast(
        "Update failed",
        err instanceof Error ? err.message : "Failed to update agent",
        "error"
      );
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async () => {
    setBusy(true);
    try {
      await deleteAgent(agent.id);
      showToast("Agent deleted", undefined, "warning");
      navigate("/agents");
    } catch (err) {
      showToast(
        "Delete failed",
        err instanceof Error ? err.message : "Failed to delete agent",
        "error"
      );
      setBusy(false);
    }
  };

  const handleRepSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const deltaNum = Number(repDelta);
    if (Number.isNaN(deltaNum) || deltaNum === 0) {
      showToast("Enter a non-zero score change", undefined, "warning");
      return;
    }
    setBusy(true);
    try {
      await recordReputationUpdate(
        agent.id,
        deltaNum,
        repReason,
        repEventKey.trim() || undefined
      );
      showToast("Reputation recorded", undefined, "success");
      setRepReason("");
      setRepEventKey("");
      setRepOpen(false);
      await loadAgentDetail();
    } catch (err) {
      showToast(
        "Reputation update failed",
        err instanceof Error ? err.message : "Request rejected",
        "error"
      );
    } finally {
      setBusy(false);
    }
  };

  const handleRegisterOnchain = async () => {
    setBusy(true);
    try {
      let txHash: string | undefined;
      if (account) {
        const net = await fetchBlockchainNetworkApi();
        const identityAddr = net.contracts.agent_identity;
        if (!identityAddr) {
          throw new Error("AgentIdentity contract address not configured.");
        }
        txHash = await registerAgentWithMetaMask(
          identityAddr,
          agent.name,
          agent.role,
          agent.capabilities
        );
      }
      await registerAgentOnchainApi({
        agent_id: agent.id,
        wallet_address: account ?? undefined,
        tx_hash: txHash,
      });
      await loadAgentDetail();
      await refreshWorkspace();
      showToast("Agent registered on-chain", undefined, "success");
    } catch (err) {
      showToast(
        "On-chain registration failed",
        err instanceof Error ? err.message : "Transaction failed",
        "error"
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          to="/agents"
          className="inline-flex items-center gap-2 text-xs font-medium text-slate-400 hover:text-white"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to AI Agents
        </Link>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setRepOpen(true)}
            className="btn-secondary py-2 text-xs"
          >
            <Award className="h-3.5 w-3.5 text-violetglow-400" />
            Update Reputation
          </button>
          <button
            type="button"
            onClick={() => setEditOpen(true)}
            className="btn-secondary py-2 text-xs"
          >
            <Edit3 className="h-3.5 w-3.5 text-electric-400" />
            Edit Agent
          </button>
          <button
            type="button"
            onClick={() => setDeleteOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2 text-xs font-medium text-rose-300 hover:bg-rose-500/20"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Delete
          </button>
        </div>
      </div>

      <DemoNoticeBanner
        title="Backend Persisted Profile"
        message="Agent profile, history, and reputation are served from SQLite. Blockchain identity remains a placeholder until Phase 6."
      />

      {/* Profile Header */}
      <section className="glass-card rounded-2xl p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-4">
            <AgentAvatar role={agent.role} size="lg" />
            <div>
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="text-2xl font-bold text-white">{agent.name}</h1>
                <StatusBadge
                  label={agent.status}
                  tone={getAgentStatusTone(agent.status)}
                  dot
                />
              </div>
              <p className="mt-1 text-sm font-medium text-electric-400">
                {agent.role} Agent
              </p>
              <p className="mt-2 max-w-2xl text-xs leading-relaxed text-slate-400">
                {agent.description}
              </p>
            </div>
          </div>

          <div
            className={`rounded-xl border px-3.5 py-2.5 text-xs ${
              agent.blockchain_agent_id
                ? "border-emerald-400/30 bg-emerald-500/10"
                : "border-amber-400/30 bg-amber-500/10"
            }`}
          >
            <p
              className={`flex items-center gap-1.5 font-semibold ${
                agent.blockchain_agent_id ? "text-emerald-300" : "text-amber-300"
              }`}
            >
              {agent.blockchain_agent_id ? (
                <ShieldCheck className="h-3.5 w-3.5" />
              ) : (
                <ShieldAlert className="h-3.5 w-3.5" />
              )}
              {agent.blockchain_agent_id
                ? `On-Chain Identity #${agent.blockchain_agent_id}`
                : "Not Registered On-Chain"}
            </p>
            <p className="mt-1 font-mono text-[11px] text-slate-300">
              {agent.blockchain_agent_id
                ? `${agent.blockchain_network ?? "Hardhat"} · ${agent.wallet_address ?? ""}`
                : "Register via MetaMask or operator key"}
            </p>
            {agent.registration_tx_hash ? (
              <p className="mt-1 truncate font-mono text-[10px] text-emerald-300/80">
                tx: {agent.registration_tx_hash}
              </p>
            ) : (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleRegisterOnchain()}
                className="mt-2 inline-flex items-center gap-1.5 rounded-lg border border-electric-400/40 bg-electric-500/15 px-2.5 py-1 text-[11px] font-medium text-electric-300 hover:bg-electric-500/25 disabled:opacity-50"
              >
                <Blocks className="h-3 w-3" />
                {account ? "Register via MetaMask" : "Register On-Chain"}
              </button>
            )}
          </div>
        </div>

        <div className="mt-5 flex flex-wrap gap-2 border-t border-slate-800/80 pt-4">
          {agent.capabilities.map((cap) => (
            <span
              key={cap}
              className="rounded-lg border border-slate-700/60 bg-navy-950/80 px-3 py-1 text-xs text-slate-200"
            >
              {cap}
            </span>
          ))}
        </div>
      </section>

      {/* Performance Metrics */}
      <section className="grid gap-4 sm:grid-cols-3">
        <StatCard
          label="Reputation Score"
          value={`${agent.reputationScore} / 100`}
          subtext="Backend-controlled (Not on-chain)"
          icon={Award}
          accent="violet"
        />
        <StatCard
          label="Tasks Completed"
          value={agent.tasksCompleted}
          subtext={`${agentTasks.length} currently assigned`}
          icon={CheckCircle2}
          accent="emerald"
        />
        <StatCard
          label="Created"
          value={new Date(agent.createdAt).toLocaleDateString()}
          subtext={`Agent ID #${agent.id}`}
          icon={Clock}
          accent="blue"
        />
      </section>

      {/* Phase 4 AI Agent Chat Interface */}
      <AgentChatPanel agent={agent} onExecutionComplete={loadAgentDetail} />

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Agent Configuration */}
        <section className="glass-card rounded-2xl p-6">
          <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
            <Terminal className="h-4 w-4 text-electric-400" />
            Agent Configuration
          </h2>
          <dl className="mt-4 space-y-3 text-xs">
            <div className="flex justify-between border-b border-slate-800/70 pb-2">
              <dt className="text-slate-400">Database ID</dt>
              <dd className="font-mono text-slate-200">#{agent.id}</dd>
            </div>
            <div className="flex justify-between border-b border-slate-800/70 pb-2">
              <dt className="text-slate-400">LLM Provider</dt>
              <dd className="uppercase text-electric-400">
                {agent.llmProvider}
              </dd>
            </div>
            <div className="flex justify-between border-b border-slate-800/70 pb-2">
              <dt className="text-slate-400">Configured Model</dt>
              <dd className="font-mono text-slate-200">{agent.llmModel}</dd>
            </div>
          </dl>

          <div className="mt-4">
            <p className="mb-2 text-xs font-medium text-slate-400">
              System Instructions
            </p>
            <pre className="whitespace-pre-wrap rounded-xl border border-slate-800 bg-navy-950/80 p-3.5 font-mono text-xs leading-relaxed text-slate-300">
              {agent.systemPrompt}
            </pre>
          </div>
        </section>

        {/* Task, Reputation & Activity History */}
        <div className="space-y-6">
          <section className="glass-card rounded-2xl p-6">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
              <Cpu className="h-4 w-4 text-violetglow-400" />
              Assigned Tasks ({agentTasks.length})
            </h2>
            {agentTasks.length === 0 ? (
              <p className="mt-3 text-xs text-slate-400">
                No tasks assigned to this agent yet.
              </p>
            ) : (
              <div className="mt-3 space-y-2.5">
                {agentTasks.map((task) => (
                  <div
                    key={task.id}
                    className="rounded-xl border border-slate-800 bg-navy-950/60 p-3 text-xs"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-electric-400">
                        #{task.id}
                      </span>
                      <StatusBadge
                        label={task.status}
                        tone={getTaskStatusTone(task.status)}
                        dot
                      />
                    </div>
                    <p className="mt-1 font-medium text-slate-200">
                      {task.title}
                    </p>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="glass-card rounded-2xl p-6">
            <h2 className="text-sm font-semibold text-white">
              Reputation History ({repHistory.length})
            </h2>
            {repHistory.length === 0 ? (
              <p className="mt-3 text-xs text-slate-400">
                No reputation adjustments recorded yet.
              </p>
            ) : (
              <div className="mt-3 space-y-2.5">
                {repHistory.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-start justify-between gap-3 rounded-xl border border-slate-800/80 bg-navy-950/60 p-3 text-xs"
                  >
                    <div>
                      <p className="text-slate-200">{item.reason}</p>
                      {item.event_key && (
                        <p className="font-mono text-[10px] text-slate-500">
                          event: {item.event_key}
                        </p>
                      )}
                    </div>
                    <span
                      className={`font-mono font-semibold ${
                        item.score_change >= 0
                          ? "text-emerald-400"
                          : "text-rose-400"
                      }`}
                    >
                      {item.score_change >= 0 ? "+" : ""}
                      {item.score_change}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="glass-card rounded-2xl p-6">
            <h2 className="text-sm font-semibold text-white">
              AI Execution Logs ({execHistory.length})
            </h2>
            {execHistory.length === 0 ? (
              <p className="mt-3 text-xs text-slate-400">
                No LLM executions recorded for this agent yet.
              </p>
            ) : (
              <div className="mt-3 max-h-64 space-y-2.5 overflow-y-auto pr-1">
                {execHistory.map((log) => (
                  <div
                    key={log.id}
                    className="rounded-xl border border-slate-800/80 bg-navy-950/60 p-3 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-mono text-electric-400">
                        {log.llm_provider}/{log.model}
                      </span>
                      <StatusBadge
                        label={log.status}
                        tone={log.status === "success" ? "emerald" : "rose"}
                      />
                    </div>
                    <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                      <span>{log.duration_ms} ms</span>
                      {log.token_usage?.total_tokens && (
                        <span>{log.token_usage.total_tokens} tokens</span>
                      )}
                      <span className="font-mono text-[10px]">
                        {new Date(log.created_at).toLocaleString()}
                      </span>
                    </div>
                    {log.error_message && (
                      <p className="mt-1.5 text-[11px] text-rose-300">
                        {log.error_message}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="glass-card rounded-2xl p-6">
            <h2 className="text-sm font-semibold text-white">
              Activity History ({history.length})
            </h2>
            <div className="mt-3 space-y-2.5">
              {history.map((item) => (
                <div
                  key={item.id}
                  className="flex items-start justify-between gap-3 rounded-xl border border-slate-800/80 bg-navy-950/60 p-3 text-xs"
                >
                  <p className="text-slate-300">{item.action}</p>
                  <span className="shrink-0 font-mono text-[10px] text-slate-500">
                    {new Date(item.created_at).toLocaleString()}
                  </span>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>

      {/* Edit Modal */}
      <Modal
        open={editOpen}
        onClose={() => setEditOpen(false)}
        title={`Edit ${agent.name}`}
        subtitle="Updates persisted in SQLite"
      >
        <form onSubmit={(e) => void handleEditSubmit(e)} className="space-y-4">
          <FormField label="Agent Name" htmlFor="edit-name" required>
            <input
              id="edit-name"
              type="text"
              value={editName}
              onChange={(e) => setEditName(e.target.value)}
              className="input-field"
              required
            />
          </FormField>

          <FormField label="Status" htmlFor="edit-status">
            <select
              id="edit-status"
              value={editStatus}
              onChange={(e) => setEditStatus(e.target.value as AgentStatus)}
              className="input-field"
            >
              <option value="active">Active</option>
              <option value="busy">Busy</option>
              <option value="idle">Idle</option>
              <option value="offline">Offline</option>
            </select>
          </FormField>

          <FormField label="Description" htmlFor="edit-desc" required>
            <textarea
              id="edit-desc"
              rows={3}
              value={editDescription}
              onChange={(e) => setEditDescription(e.target.value)}
              className="input-field"
              required
            />
          </FormField>

          <FormField label="System Prompt" htmlFor="edit-prompt" required>
            <textarea
              id="edit-prompt"
              rows={3}
              value={editPrompt}
              onChange={(e) => setEditPrompt(e.target.value)}
              className="input-field font-mono text-xs"
              required
            />
          </FormField>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditOpen(false)}
              className="btn-secondary text-xs"
            >
              Cancel
            </button>
            <button type="submit" disabled={busy} className="btn-primary text-xs">
              {busy ? "Saving..." : "Save Changes"}
            </button>
          </div>
        </form>
      </Modal>

      {/* Delete Modal */}
      <Modal
        open={deleteOpen}
        onClose={() => setDeleteOpen(false)}
        title="Delete Agent"
        subtitle="This permanently removes the agent from SQLite"
      >
        <div className="space-y-4 text-xs text-slate-300">
          <p>
            Are you sure you want to delete <strong>{agent.name}</strong>? Any
            tasks assigned to this agent will have their assignment cleared.
          </p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setDeleteOpen(false)}
              className="btn-secondary text-xs"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleDelete()}
              className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-medium text-white hover:bg-rose-500 disabled:opacity-50"
            >
              {busy ? "Deleting..." : "Confirm Delete"}
            </button>
          </div>
        </div>
      </Modal>

      {/* Controlled Reputation Update Modal */}
      <Modal
        open={repOpen}
        onClose={() => setRepOpen(false)}
        title="Record Controlled Reputation Update"
        subtitle="Backend-controlled update (blockchain verification arrives in Phase 6)"
      >
        <form onSubmit={(e) => void handleRepSubmit(e)} className="space-y-4">
          <FormField
            label="Score Change (-25 to +25)"
            htmlFor="rep-delta"
            required
          >
            <input
              id="rep-delta"
              type="number"
              step="0.5"
              min="-25"
              max="25"
              value={repDelta}
              onChange={(e) => setRepDelta(e.target.value)}
              className="input-field"
              required
            />
          </FormField>

          <FormField label="Reason" htmlFor="rep-reason" required>
            <input
              id="rep-reason"
              type="text"
              value={repReason}
              onChange={(e) => setRepReason(e.target.value)}
              placeholder="e.g., Completed audit verification"
              className="input-field"
              required
            />
          </FormField>

          <FormField
            label="Event Key (Optional deduplication key)"
            htmlFor="rep-key"
          >
            <input
              id="rep-key"
              type="text"
              value={repEventKey}
              onChange={(e) => setRepEventKey(e.target.value)}
              placeholder="e.g., task:12:completed"
              className="input-field font-mono text-xs"
            />
          </FormField>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setRepOpen(false)}
              className="btn-secondary text-xs"
            >
              Cancel
            </button>
            <button type="submit" disabled={busy} className="btn-primary text-xs">
              {busy ? "Recording..." : "Record Update"}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
