import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import ReactMarkdown from "react-markdown";
import { Link } from "react-router-dom";
import {
  CheckCircle2,
  GitBranch,
  History,
  Loader2,
  MessageSquare,
  Play,
  PlusCircle,
  ShieldCheck,
  Sparkles,
  StopCircle,
  Workflow,
  XCircle,
} from "lucide-react";
import { useBlockMind } from "../context/BlockMindContext";
import { useToast } from "../context/ToastContext";
import {
  ApiError,
  approveOrchestrationApi,
  cancelOrchestrationApi,
  createOrchestrationSocket,
  fetchOrchestrationAgentsApi,
  fetchOrchestrationDetailApi,
  fetchOrchestrationHistoryApi,
  startOrchestrationApi,
} from "../services/api";
import type {
  ExecutionDetail,
  ExecutionSummary,
  ParticipatingAgent,
} from "../types/blockmind";
import { AgentAvatar } from "../components/ui/AgentAvatar";
import { AuthRequiredState } from "../components/ui/AuthRequiredState";
import { DemoNoticeBanner } from "../components/ui/DemoNoticeBanner";
import { EmptyState } from "../components/ui/EmptyState";
import { LoadingState } from "../components/ui/LoadingState";
import { StatusBadge } from "../components/ui/StatusBadge";

function getExecStatusTone(status: string) {
  if (status === "Completed") return "emerald";
  if (status === "Running" || status === "In Progress") return "blue";
  if (status === "Awaiting Approval" || status === "Under Review") return "violet";
  if (status === "Needs Revision" || status === "Pending") return "amber";
  return "rose";
}

export function MultiAgentWorkspacePage() {
  const { agents, isAuthenticated, authLoading, refreshWorkspace } =
    useBlockMind();
  const { showToast } = useToast();

  const [requestText, setRequestText] = useState("");
  const [taskTitle, setTaskTitle] = useState("");
  const [requireApproval, setRequireApproval] = useState(false);

  const [history, setHistory] = useState<ExecutionSummary[]>([]);
  const [activeExec, setActiveExec] = useState<ExecutionDetail | null>(null);
  const [participants, setParticipants] = useState<ParticipatingAgent[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [liveStatus, setLiveStatus] = useState<string>("idle");

  const socketRef = useRef<WebSocket | null>(null);

  const loadHistory = useCallback(async () => {
    if (!isAuthenticated) return;
    setLoadingHistory(true);
    try {
      const items = await fetchOrchestrationHistoryApi();
      setHistory(items);
    } catch {
      // Handled gracefully
    } finally {
      setLoadingHistory(false);
    }
  }, [isAuthenticated]);

  const loadExecutionDetail = useCallback(async (execId: number) => {
    try {
      const [detail, partAgents] = await Promise.all([
        fetchOrchestrationDetailApi(execId),
        fetchOrchestrationAgentsApi(execId),
      ]);
      setActiveExec(detail);
      setParticipants(partAgents);
      return detail;
    } catch {
      return null;
    }
  }, []);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  // WebSocket + graceful polling while active
  useEffect(() => {
    const execId = activeExec?.id;
    const status = activeExec?.status;
    if (
      !execId ||
      !status ||
      ["Completed", "Failed", "Cancelled", "Timed Out"].includes(status)
    ) {
      return;
    }

    const ws = createOrchestrationSocket(execId);
    socketRef.current = ws;
    if (ws) {
      ws.onopen = () => setLiveStatus("ws_connected");
      ws.onmessage = () => {
        void loadExecutionDetail(execId);
        void loadHistory();
      };
      ws.onclose = () => setLiveStatus("polling");
      ws.onerror = () => setLiveStatus("polling");
    }

    const interval = window.setInterval(async () => {
      const updated = await loadExecutionDetail(execId);
      if (
        updated &&
        ["Completed", "Failed", "Cancelled", "Timed Out"].includes(
          updated.status
        )
      ) {
        void loadHistory();
        void refreshWorkspace();
        window.clearInterval(interval);
      }
    }, 2000);

    return () => {
      window.clearInterval(interval);
      if (socketRef.current) {
        socketRef.current.close();
        socketRef.current = null;
      }
    };
  }, [activeExec?.id, activeExec?.status, loadExecutionDetail, loadHistory, refreshWorkspace]);

  if (authLoading) return <LoadingState label="Restoring session..." />;
  if (!isAuthenticated) return <AuthRequiredState />;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (requestText.trim().length < 5) {
      showToast("Enter a task prompt of at least 5 characters", undefined, "warning");
      return;
    }
    setSubmitting(true);
    try {
      const started = await startOrchestrationApi({
        request: requestText.trim(),
        title: taskTitle.trim() || undefined,
        require_human_approval: requireApproval,
      });
      setActiveExec(started);
      setRequestText("");
      setTaskTitle("");
      await loadHistory();
      showToast(
        `Multi-Agent Execution #${started.id} launched`,
        "Coordinator is decomposing subtasks via LangGraph.",
        "success"
      );
    } catch (err) {
      const msg =
        err instanceof ApiError || err instanceof Error
          ? err.message
          : "Unable to launch orchestration";
      showToast("Orchestration failed", msg, "error");
    } finally {
      setSubmitting(false);
    }
  };

  const handleCancel = async () => {
    if (!activeExec) return;
    try {
      await cancelOrchestrationApi(activeExec.id);
      await loadExecutionDetail(activeExec.id);
      await loadHistory();
      showToast("Cancellation requested", undefined, "warning");
    } catch (err) {
      showToast(
        "Cancel failed",
        err instanceof Error ? err.message : "Unable to cancel",
        "error"
      );
    }
  };

  const handleApproval = async (approved: boolean) => {
    if (!activeExec) return;
    try {
      const updated = await approveOrchestrationApi(activeExec.id, approved);
      setActiveExec(updated);
      await loadHistory();
      showToast(
        approved ? "Execution approved & resumed" : "Execution rejected",
        undefined,
        approved ? "success" : "warning"
      );
    } catch (err) {
      showToast(
        "Approval update failed",
        err instanceof Error ? err.message : "Request failed",
        "error"
      );
    }
  };

  const agentLookup = new Map(agents.map((a) => [a.id, a]));
  const stages = [
    { key: "decompose", label: "1. Coordinator Decomposition" },
    { key: "execute", label: "2. Parallel / Sequential Agents" },
    { key: "review", label: "3. Quality Review & Retry" },
    { key: "synthesize", label: "4. Final Combined Output" },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">
            Multi-Agent Orchestration Studio
          </h1>
          <p className="mt-1 text-xs text-slate-400">
            LangGraph coordinator decomposing tasks across your specialist AI
            agents with review gates &amp; live WebSocket telemetry.
          </p>
        </div>

        <Link to="/agents" className="btn-secondary text-xs">
          Manage Agents ({agents.length})
        </Link>
      </div>

      <DemoNoticeBanner
        title="Phase 5 Centralised LangGraph Orchestration"
        message="Multi-agent collaboration runs on FastAPI + LangGraph with configurable execution, retry, and token limits. On-chain settlement & decentralisation arrive in Phases 6–7."
      />

      {agents.length === 0 ? (
        <EmptyState
          title="No AI agents available for collaboration"
          description="Seed the 5 starter agents (Research, Coding, Security, Financial, Coordinator) or create custom agents before launching multi-agent execution."
          action={
            <Link to="/agents" className="btn-primary text-xs">
              <PlusCircle className="h-4 w-4" />
              Go to AI Agents to Seed Starters
            </Link>
          }
        />
      ) : (
        <div className="grid gap-6 xl:grid-cols-3">
          {/* Left: Task Submission + Execution History */}
          <div className="space-y-6">
            <form
              onSubmit={(e) => void handleSubmit(e)}
              className="glass-card space-y-4 rounded-2xl p-5"
            >
              <div className="flex items-center gap-2">
                <Workflow className="h-4 w-4 text-electric-400" />
                <h2 className="text-sm font-semibold text-white">
                  Submit Complex Task
                </h2>
              </div>

              <div>
                <label className="mb-1 block text-xs text-slate-400">
                  Task Title (Optional)
                </label>
                <input
                  type="text"
                  value={taskTitle}
                  onChange={(e) => setTaskTitle(e.target.value)}
                  placeholder="e.g., Blockchain Security Audit & Fix"
                  className="input-field text-xs"
                />
              </div>

              <div>
                <label className="mb-1 block text-xs text-slate-400">
                  Complex Goal Prompt
                </label>
                <textarea
                  rows={4}
                  value={requestText}
                  onChange={(e) => setRequestText(e.target.value)}
                  placeholder="e.g., Research blockchain security vulnerabilities and prepare a report with mitigated Solidity patterns."
                  className="input-field text-xs"
                  required
                />
              </div>

              <label className="flex cursor-pointer items-center gap-2.5 text-xs text-slate-300">
                <input
                  type="checkbox"
                  checked={requireApproval}
                  onChange={(e) => setRequireApproval(e.target.checked)}
                  className="rounded border-slate-700 bg-navy-950 text-electric-500"
                />
                Pause for human approval before agent execution
              </label>

              <button
                type="submit"
                disabled={submitting}
                className="btn-primary w-full py-2.5 text-xs"
              >
                {submitting ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Play className="h-4 w-4" />
                )}
                {submitting ? "Launching..." : "Launch Multi-Agent Workflow"}
              </button>
            </form>

            {/* Execution History */}
            <div className="glass-card rounded-2xl p-5">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
                  <History className="h-4 w-4 text-violetglow-400" />
                  Execution History ({history.length})
                </h2>
              </div>

              {loadingHistory ? (
                <p className="text-xs text-slate-500">Loading history...</p>
              ) : history.length === 0 ? (
                <p className="text-xs text-slate-500">
                  No orchestration runs yet.
                </p>
              ) : (
                <div className="max-h-96 space-y-2 overflow-y-auto pr-1">
                  {history.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => void loadExecutionDetail(item.id)}
                      className={`w-full rounded-xl border p-3 text-left text-xs transition ${
                        activeExec?.id === item.id
                          ? "border-electric-400/50 bg-electric-500/15"
                          : "border-slate-800 bg-navy-950/60 hover:border-slate-700"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-electric-400">
                          Run #{item.id}
                        </span>
                        <StatusBadge
                          label={item.status}
                          tone={getExecStatusTone(item.status)}
                          dot
                        />
                      </div>
                      <p className="mt-1.5 line-clamp-2 text-slate-200">
                        {item.user_request}
                      </p>
                      <p className="mt-1 text-[10px] text-slate-500">
                        {new Date(item.created_at).toLocaleString()} ·{" "}
                        {item.total_executions} agent calls
                      </p>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Right: Live Workflow Canvas, Subtasks, Messages & Final Result */}
          <div className="space-y-6 xl:col-span-2">
            {!activeExec ? (
              <div className="glass-card flex min-h-[420px] flex-col items-center justify-center rounded-2xl p-10 text-center">
                <Sparkles className="h-9 w-9 text-electric-400/80" />
                <h3 className="mt-4 text-base font-semibold text-white">
                  Select an execution or launch a new collaborative workflow
                </h3>
                <p className="mt-1.5 max-w-md text-xs text-slate-400">
                  The Coordinator Agent will decompose your goal into parallel
                  and sequential subtasks, route them to your specialists, run
                  peer reviews, and synthesise a verified final output.
                </p>
              </div>
            ) : (
              <>
                {/* Execution Status & Controls */}
                <section className="glass-card rounded-2xl p-5">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div>
                      <div className="flex flex-wrap items-center gap-2.5">
                        <span className="font-mono text-sm font-bold text-electric-400">
                          Execution #{activeExec.id}
                        </span>
                        <StatusBadge
                          label={activeExec.status}
                          tone={getExecStatusTone(activeExec.status)}
                          dot
                        />
                        {liveStatus === "ws_connected" && (
                          <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] text-emerald-300">
                            WebSocket Live
                          </span>
                        )}
                      </div>
                      <p className="mt-2 text-xs text-slate-200">
                        {activeExec.user_request}
                      </p>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      {activeExec.status === "Awaiting Approval" && (
                        <>
                          <button
                            type="button"
                            onClick={() => void handleApproval(true)}
                            className="btn-primary py-1.5 text-xs"
                          >
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Approve &amp; Run
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleApproval(false)}
                            className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-1.5 text-xs text-rose-300 hover:bg-rose-500/20"
                          >
                            <XCircle className="h-3.5 w-3.5" />
                            Reject
                          </button>
                        </>
                      )}

                      {["Pending", "Running", "Awaiting Approval"].includes(
                        activeExec.status
                      ) && (
                        <button
                          type="button"
                          onClick={() => void handleCancel()}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-1.5 text-xs text-rose-300 hover:bg-rose-500/20"
                        >
                          <StopCircle className="h-3.5 w-3.5" />
                          Cancel
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Visual Stage Pipeline */}
                  <div className="mt-5 grid gap-2 sm:grid-cols-4">
                    {stages.map((st, idx) => {
                      const isComplete = activeExec.status === "Completed";
                      const isActive =
                        activeExec.status === "Running" &&
                        ((idx === 0 && activeExec.subtasks.length === 0) ||
                          (idx === 1 &&
                            activeExec.subtasks.some(
                              (s) => s.status === "In Progress"
                            )) ||
                          (idx === 2 &&
                            activeExec.subtasks.some(
                              (s) =>
                                s.status === "Under Review" ||
                                s.status === "Needs Revision"
                            )));
                      return (
                        <div
                          key={st.key}
                          className={`rounded-xl border px-3 py-2 text-[11px] font-medium ${
                            isComplete
                              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                              : isActive
                              ? "border-electric-400/50 bg-electric-500/15 text-electric-300"
                              : "border-slate-800 bg-navy-950/60 text-slate-400"
                          }`}
                        >
                          {st.label}
                        </div>
                      );
                    })}
                  </div>

                  {activeExec.error_message && (
                    <div className="mt-4 rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-200">
                      {activeExec.error_message}
                    </div>
                  )}
                </section>

                {/* Participating Agents */}
                {participants.length > 0 && (
                  <section className="glass-card rounded-2xl p-5">
                    <h3 className="mb-3 text-sm font-semibold text-white">
                      Participating Agents ({participants.length})
                    </h3>
                    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                      {participants.map((pa) => (
                        <Link
                          key={pa.id}
                          to={`/agents/${pa.id}`}
                          className="flex items-center gap-3 rounded-xl border border-slate-800 bg-navy-950/70 p-3 transition hover:border-electric-400/40"
                        >
                          <AgentAvatar role={pa.role} size="sm" />
                          <div className="min-w-0">
                            <p className="truncate text-xs font-semibold text-white">
                              {pa.name}
                            </p>
                            <p className="text-[11px] text-electric-400">
                              {pa.role} · {pa.llm_provider}
                            </p>
                          </div>
                        </Link>
                      ))}
                    </div>
                  </section>
                )}

                {/* Task Decomposition & Subtasks */}
                <section className="glass-card rounded-2xl p-5">
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <h3 className="flex items-center gap-2 text-sm font-semibold text-white">
                      <GitBranch className="h-4 w-4 text-electric-400" />
                      Task Decomposition &amp; Review Status (
                      {activeExec.subtasks.length})
                    </h3>
                    {activeExec.execution_plan?.analysis && (
                      <span className="text-[11px] text-slate-400">
                        {activeExec.execution_plan.analysis}
                      </span>
                    )}
                  </div>

                  {activeExec.subtasks.length === 0 ? (
                    <p className="text-xs text-slate-400">
                      Waiting for Coordinator decomposition...
                    </p>
                  ) : (
                    <div className="space-y-3">
                      {activeExec.subtasks.map((sub) => {
                        const assigned = sub.assigned_agent_id
                          ? agentLookup.get(sub.assigned_agent_id)
                          : undefined;
                        return (
                          <div
                            key={sub.id}
                            className="rounded-xl border border-slate-800 bg-navy-950/70 p-4 text-xs"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-mono font-semibold text-electric-400">
                                  {sub.subtask_key}
                                </span>
                                <span className="font-semibold text-white">
                                  {sub.title}
                                </span>
                              </div>
                              <div className="flex flex-wrap items-center gap-1.5">
                                <StatusBadge
                                  label={sub.execution_mode}
                                  tone="slate"
                                />
                                {sub.retry_count > 0 && (
                                  <StatusBadge
                                    label={`Retries: ${sub.retry_count}`}
                                    tone="amber"
                                  />
                                )}
                                <StatusBadge
                                  label={sub.status}
                                  tone={getExecStatusTone(sub.status)}
                                  dot
                                />
                              </div>
                            </div>

                            <p className="mt-2 text-slate-400">
                              {sub.description}
                            </p>

                            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                              <span>
                                Agent:{" "}
                                <strong className="text-slate-200">
                                  {assigned?.name ?? sub.required_role}
                                </strong>
                              </span>
                              {sub.depends_on.length > 0 && (
                                <span className="font-mono">
                                  Depends on: {sub.depends_on.join(", ")}
                                </span>
                              )}
                            </div>

                            {sub.review_status && (
                              <div className="mt-2.5 flex items-start gap-2 rounded-lg border border-slate-800 bg-obsidian/70 px-3 py-2 text-[11px]">
                                <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-violetglow-400" />
                                <div>
                                  <span className="font-semibold text-violetglow-400">
                                    Review ({sub.review_status}):{" "}
                                  </span>
                                  <span className="text-slate-300">
                                    {sub.review_reason ?? "Pending"}
                                  </span>
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>

                {/* Inter-Agent Communication Logs */}
                <section className="glass-card rounded-2xl p-5">
                  <h3 className="mb-3 flex items-center gap-2 text-sm font-semibold text-white">
                    <MessageSquare className="h-4 w-4 text-violetglow-400" />
                    Inter-Agent Communication Logs (
                    {activeExec.messages.length})
                  </h3>
                  {activeExec.messages.length === 0 ? (
                    <p className="text-xs text-slate-400">
                      No messages recorded yet.
                    </p>
                  ) : (
                    <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
                      {activeExec.messages.map((msg) => {
                        const sender = msg.sender_agent_id
                          ? agentLookup.get(msg.sender_agent_id)?.name
                          : "Coordinator";
                        const receiver = msg.receiver_agent_id
                          ? agentLookup.get(msg.receiver_agent_id)?.name
                          : "User";
                        return (
                          <div
                            key={msg.id}
                            className="rounded-xl border border-slate-800/80 bg-navy-950/60 p-3 text-xs"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span className="font-semibold text-electric-400">
                                {sender} → {receiver}
                              </span>
                              <div className="flex items-center gap-2">
                                <StatusBadge
                                  label={msg.message_type}
                                  tone={
                                    msg.message_type === "ERROR_REPORT"
                                      ? "rose"
                                      : "violet"
                                  }
                                />
                                <span className="font-mono text-[10px] text-slate-500">
                                  {new Date(msg.created_at).toLocaleTimeString()}
                                </span>
                              </div>
                            </div>
                            <p className="mt-1.5 whitespace-pre-wrap text-slate-300">
                              {msg.content}
                            </p>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>

                {/* Final Combined Result */}
                {activeExec.final_output && (
                  <section className="glass-card rounded-2xl p-6">
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-3">
                      <h3 className="text-sm font-semibold text-white">
                        Final Combined Output
                      </h3>
                      <div className="flex items-center gap-3 font-mono text-[11px] text-slate-400">
                        <span>Calls: {activeExec.total_executions}</span>
                        {activeExec.token_usage?.total_tokens && (
                          <span>
                            Tokens: {activeExec.token_usage.total_tokens}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="prose prose-invert prose-sm max-w-none prose-pre:overflow-x-auto prose-pre:rounded-xl prose-pre:border prose-pre:border-slate-700/60 prose-pre:bg-obsidian prose-pre:p-3 prose-code:text-electric-400">
                      <ReactMarkdown>{activeExec.final_output}</ReactMarkdown>
                    </div>
                  </section>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
