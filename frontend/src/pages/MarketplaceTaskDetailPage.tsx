import { FormEvent, useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import ReactMarkdown from "react-markdown";
import {
  ArrowLeft,
  Blocks,
  Bot,
  CheckCircle2,
  Clock,
  Cpu,
  FileText,
  MessageSquare,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Trash2,
  Users,
  XCircle,
} from "lucide-react";
import { useBlockMind } from "../context/BlockMindContext";
import { useToast } from "../context/ToastContext";
import {
  acceptMarketplaceTaskApi,
  approveMarketplaceTaskApi,
  assignMarketplaceTaskApi,
  cancelMarketplaceTaskApi,
  createOrchestrationSocket,
  deleteMarketplaceTaskApi,
  executeMarketplaceTaskApi,
  fetchMarketplaceTaskApi,
  fetchMarketplaceTaskExecutionApi,
  fetchTaskRecommendationsApi,
  publishMarketplaceTaskApi,
  reconcileMarketplaceTaskBlockchainApi,
  requestMarketplaceRevisionApi,
  reviewMarketplaceTaskApi,
  startMarketplaceTaskApi,
  submitMarketplaceResultApi,
} from "../services/api";
import type {
  ExecutionDetail,
  MarketplaceTask,
  MatchAgentsResponse,
} from "../types/blockmind";
import { AuthRequiredState } from "../components/ui/AuthRequiredState";
import { LoadingState } from "../components/ui/LoadingState";
import {
  StatusBadge,
  getMarketplaceStatusTone,
} from "../components/ui/StatusBadge";

const LIFECYCLE_STEPS = [
  "CREATED",
  "PUBLISHED",
  "ASSIGNED",
  "ACCEPTED",
  "IN_PROGRESS",
  "SUBMITTED",
  "UNDER_REVIEW",
  "VERIFIED",
  "COMPLETED",
];

export function MarketplaceTaskDetailPage() {
  const { id } = useParams();
  const taskId = Number(id);
  const navigate = useNavigate();
  const { agents, isAuthenticated, authLoading, refreshWorkspace } =
    useBlockMind();
  const { showToast } = useToast();

  const [task, setTask] = useState<MarketplaceTask | null>(null);
  const [execution, setExecution] = useState<ExecutionDetail | null>(null);
  const [recommendations, setRecommendations] =
    useState<MatchAgentsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Assign & Forms
  const [selectedAgentId, setSelectedAgentId] = useState("");
  const [collaboratorIds, setCollaboratorIds] = useState<number[]>([]);
  const [manualContent, setManualContent] = useState("");
  const [manualSummary, setManualSummary] = useState("");
  const [showManualSubmit, setShowManualSubmit] = useState(false);

  const [approvalComments, setApprovalComments] = useState(
    "Deliverable verified against requirements."
  );
  const [scoreDelta, setScoreDelta] = useState(5);
  const [revisionComment, setRevisionComment] = useState("");
  const [showRevisionBox, setShowRevisionBox] = useState(false);

  const loadTask = useCallback(async () => {
    if (!taskId || Number.isNaN(taskId)) return;
    try {
      const data = await fetchMarketplaceTaskApi(taskId);
      setTask(data);
      setError(null);
      if (data.execution_id) {
        fetchMarketplaceTaskExecutionApi(taskId)
          .then(setExecution)
          .catch(() => {});
      }
      if (["CREATED", "PUBLISHED", "ASSIGNED"].includes(data.status)) {
        fetchTaskRecommendationsApi(taskId)
          .then(setRecommendations)
          .catch(() => {});
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Unable to load marketplace task"
      );
    } finally {
      setLoading(false);
    }
  }, [taskId]);

  useEffect(() => {
    if (!isAuthenticated) return;
    void loadTask();
  }, [isAuthenticated, loadTask]);

  // Real-time WebSocket updates for multi-agent execution monitor
  useEffect(() => {
    if (!task?.execution_id) return;
    const sock = createOrchestrationSocket(task.execution_id);
    if (!sock) return;
    sock.onmessage = () => {
      void loadTask();
    };
    return () => {
      sock.close();
    };
  }, [task?.execution_id, loadTask]);

  if (authLoading) return <LoadingState label="Restoring session..." />;
  if (!isAuthenticated) return <AuthRequiredState />;
  if (loading && !task) {
    return <LoadingState label="Loading marketplace task details..." />;
  }
  if (error || !task) {
    return (
      <div className="glass-card rounded-2xl p-8 text-center">
        <p className="text-sm font-semibold text-rose-300">
          {error ?? "Marketplace task not found"}
        </p>
        <Link to="/tasks" className="btn-secondary mt-4 inline-flex text-xs">
          Return to My Tasks
        </Link>
      </div>
    );
  }

  const runAction = async (
    label: string,
    fn: () => Promise<MarketplaceTask>,
    successMsg: string
  ) => {
    setActionLoading(label);
    try {
      const updated = await fn();
      setTask(updated);
      await refreshWorkspace();
      if (updated.execution_id) {
        fetchMarketplaceTaskExecutionApi(updated.id)
          .then(setExecution)
          .catch(() => {});
      }
      showToast(successMsg, `Status: ${updated.status}`, "success");
    } catch (err) {
      showToast(
        `${label} failed`,
        err instanceof Error ? err.message : "Request rejected",
        "error"
      );
    } finally {
      setActionLoading(null);
    }
  };

  const handleManualSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (manualContent.trim().length < 10) return;
    await runAction(
      "Submit",
      () =>
        submitMarketplaceResultApi(task.id, {
          content: manualContent.trim(),
          summary: manualSummary.trim() || undefined,
        }),
      "Deliverable submitted"
    );
    setShowManualSubmit(false);
    setManualContent("");
    setManualSummary("");
  };

  const handleRevisionSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (revisionComment.trim().length < 5) return;
    await runAction(
      "Revision",
      () => requestMarketplaceRevisionApi(task.id, revisionComment.trim()),
      "Revision requested"
    );
    setShowRevisionBox(false);
    setRevisionComment("");
  };

  const handleDelete = async () => {
    setActionLoading("Delete");
    try {
      await deleteMarketplaceTaskApi(task.id);
      showToast(`Deleted Task #${task.id}`, undefined, "warning");
      navigate("/tasks");
    } catch (err) {
      showToast(
        "Delete failed",
        err instanceof Error ? err.message : "Could not delete task",
        "error"
      );
      setActionLoading(null);
    }
  };

  const toggleCollab = (agentId: number) => {
    setCollaboratorIds((prev) =>
      prev.includes(agentId)
        ? prev.filter((x) => x !== agentId)
        : [...prev, agentId]
    );
  };

  const agentNameById = (aid?: number | null) => {
    if (!aid) return "System";
    return agents.find((a) => a.id === aid)?.name ?? `Agent #${aid}`;
  };

  const currentStepIdx = LIFECYCLE_STEPS.indexOf(task.status);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <Link
            to="/tasks"
            className="mb-2 inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-white"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Back to My Tasks
          </Link>
          <div className="flex flex-wrap items-center gap-3">
            <span className="rounded-lg border border-slate-700 bg-navy-950/80 px-2.5 py-1 font-mono text-xs text-slate-300">
              Task #{task.id}
            </span>
            <h1 className="text-2xl font-bold tracking-tight text-white">
              {task.title}
            </h1>
            <StatusBadge
              label={task.status}
              tone={getMarketplaceStatusTone(task.status)}
              dot
            />
          </div>
          <p className="mt-1.5 text-xs text-slate-400">
            Category: <strong className="text-slate-200">{task.category}</strong> ·
            Complexity:{" "}
            <strong className="capitalize text-slate-200">
              {task.complexity}
            </strong>{" "}
            · Mode:{" "}
            <strong className="capitalize text-slate-200">
              {task.assignment_mode.replace("_", "-")}
            </strong>
            {task.deadline &&
              ` · Deadline: ${new Date(task.deadline).toLocaleString()}`}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadTask()}
            className="btn-secondary text-xs"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
          {!["COMPLETED", "VERIFIED", "CANCELLED"].includes(task.status) && (
            <button
              type="button"
              disabled={actionLoading !== null}
              onClick={() =>
                void runAction(
                  "Cancel",
                  () => cancelMarketplaceTaskApi(task.id),
                  "Task cancelled"
                )
              }
              className="btn-secondary border-rose-500/30 text-xs text-rose-300 hover:bg-rose-500/10"
            >
              <XCircle className="h-3.5 w-3.5" /> Cancel
            </button>
          )}
          <button
            type="button"
            disabled={actionLoading !== null}
            onClick={() => void handleDelete()}
            className="btn-secondary border-slate-700 text-xs text-slate-300 hover:text-rose-300"
          >
            <Trash2 className="h-3.5 w-3.5" /> Delete
          </button>
        </div>
      </div>

      {/* Lifecycle Stepper */}
      <div className="glass-card overflow-x-auto rounded-2xl p-4">
        <div className="flex min-w-[720px] items-center justify-between gap-1">
          {LIFECYCLE_STEPS.map((step, idx) => {
            const done = currentStepIdx >= idx && currentStepIdx !== -1;
            const current = task.status === step;
            return (
              <div key={step} className="flex flex-1 items-center gap-1">
                <div
                  className={`flex items-center gap-1.5 rounded-lg border px-2 py-1 text-[10px] font-medium ${
                    current
                      ? "border-electric-400 bg-electric-500/20 text-electric-200"
                      : done
                      ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                      : "border-slate-800 bg-navy-950/60 text-slate-500"
                  }`}
                >
                  <span className="font-mono">{idx + 1}</span>
                  <span>{step.replace("_", " ")}</span>
                </div>
                {idx < LIFECYCLE_STEPS.length - 1 && (
                  <div
                    className={`h-px flex-1 ${
                      done ? "bg-emerald-500/40" : "bg-slate-800"
                    }`}
                  />
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Action Control Bar */}
      <div className="glass-card flex flex-wrap items-center justify-between gap-3 rounded-2xl border-electric-500/25 p-4">
        <div className="text-xs text-slate-300">
          <strong className="text-white">Workflow Actions:</strong> Advance the
          task lifecycle cleanly through execution, QA review, and creator verification.
        </div>

        <div className="flex flex-wrap gap-2">
          {task.status === "CREATED" && (
            <button
              type="button"
              disabled={actionLoading !== null}
              onClick={() =>
                void runAction(
                  "Publish",
                  () => publishMarketplaceTaskApi(task.id),
                  "Task published"
                )
              }
              className="btn-primary text-xs"
            >
              <Sparkles className="h-3.5 w-3.5" />
              {actionLoading === "Publish"
                ? "Publishing..."
                : "Publish to Marketplace"}
            </button>
          )}

          {task.status === "ASSIGNED" && (
            <button
              type="button"
              disabled={actionLoading !== null}
              onClick={() =>
                void runAction(
                  "Accept",
                  () => acceptMarketplaceTaskApi(task.id),
                  "Assignment accepted by agent"
                )
              }
              className="btn-secondary text-xs"
            >
              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
              Accept Assignment
            </button>
          )}

          {task.status === "ACCEPTED" && (
            <button
              type="button"
              disabled={actionLoading !== null}
              onClick={() =>
                void runAction(
                  "Start",
                  () => startMarketplaceTaskApi(task.id),
                  "Execution started"
                )
              }
              className="btn-secondary text-xs"
            >
              <Play className="h-3.5 w-3.5 text-electric-400" />
              Mark In Progress
            </button>
          )}

          {["ASSIGNED", "ACCEPTED", "IN_PROGRESS", "REVISION_REQUESTED"].includes(
            task.status
          ) &&
            task.assigned_agent_id != null && (
              <>
                <button
                  type="button"
                  disabled={actionLoading !== null}
                  onClick={() =>
                    void runAction(
                      "Execute",
                      () =>
                        executeMarketplaceTaskApi(task.id, {
                          run_in_background: false,
                        }),
                      "Autonomous AI execution finished"
                    )
                  }
                  className="btn-primary text-xs"
                >
                  <Cpu className="h-3.5 w-3.5" />
                  {actionLoading === "Execute"
                    ? "Running Agent(s)..."
                    : task.assignment_mode === "multi_agent" ||
                      task.assignments.length > 1
                    ? "Execute Multi-Agent Team"
                    : "Execute with AI Agent"}
                </button>
                <button
                  type="button"
                  onClick={() => setShowManualSubmit((v) => !v)}
                  className="btn-secondary text-xs"
                >
                  <FileText className="h-3.5 w-3.5" />
                  Manual Submit
                </button>
              </>
            )}

          {task.status === "SUBMITTED" && (
            <button
              type="button"
              disabled={actionLoading !== null}
              onClick={() =>
                void runAction(
                  "Review",
                  () =>
                    reviewMarketplaceTaskApi(task.id, {
                      use_ai_reviewer: true,
                    }),
                  "QA Review completed"
                )
              }
              className="btn-secondary text-xs"
            >
              <ShieldCheck className="h-3.5 w-3.5 text-violetglow-400" />
              {actionLoading === "Review"
                ? "Reviewing..."
                : "Run QA & Security Review"}
            </button>
          )}

          {["SUBMITTED", "UNDER_REVIEW"].includes(task.status) && (
            <button
              type="button"
              onClick={() => setShowRevisionBox((v) => !v)}
              className="btn-secondary border-amber-500/30 text-xs text-amber-300"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Request Revision
            </button>
          )}
        </div>
      </div>

      {/* Optional Manual Deliverable Form */}
      {showManualSubmit && (
        <form
          onSubmit={handleManualSubmit}
          className="glass-card space-y-3 rounded-2xl p-5"
        >
          <h3 className="text-sm font-semibold text-white">
            Submit Deliverable Manually
          </h3>
          <input
            type="text"
            value={manualSummary}
            onChange={(e) => setManualSummary(e.target.value)}
            placeholder="Brief deliverable summary (optional)"
            className="input-field text-xs"
          />
          <textarea
            rows={4}
            value={manualContent}
            onChange={(e) => setManualContent(e.target.value)}
            placeholder="Paste deliverable content (Markdown supported, min 10 chars)..."
            className="input-field text-xs"
            required
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowManualSubmit(false)}
              className="btn-secondary text-xs"
            >
              Close
            </button>
            <button
              type="submit"
              disabled={actionLoading !== null}
              className="btn-primary text-xs"
            >
              Submit Deliverable
            </button>
          </div>
        </form>
      )}

      {/* Optional Revision Request Box */}
      {showRevisionBox && (
        <form
          onSubmit={handleRevisionSubmit}
          className="glass-card space-y-3 rounded-2xl border-amber-500/30 p-5"
        >
          <h3 className="text-sm font-semibold text-amber-200">
            Request Deliverable Revision
          </h3>
          <textarea
            rows={3}
            value={revisionComment}
            onChange={(e) => setRevisionComment(e.target.value)}
            placeholder="Specify missing analysis, inaccuracies, or additions needed..."
            className="input-field text-xs"
            required
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowRevisionBox(false)}
              className="btn-secondary text-xs"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={actionLoading !== null}
              className="btn-primary text-xs"
            >
              Send Revision Request
            </button>
          </div>
        </form>
      )}

      {/* Main Content Split */}
      <div className="grid gap-6 lg:grid-cols-3">
        {/* Left 2 Cols: Requirements, Deliverables, Monitor, Reviews */}
        <div className="space-y-6 lg:col-span-2">
          {/* Task Spec */}
          <div className="glass-card space-y-4 rounded-2xl p-5">
            <h2 className="text-sm font-semibold text-white">
              Task Requirements & Deliverables Spec
            </h2>
            <p className="whitespace-pre-wrap text-xs leading-relaxed text-slate-300">
              {task.description}
            </p>
            <div className="rounded-xl border border-slate-800 bg-navy-950/60 p-3 text-xs">
              <p className="font-medium text-slate-300">
                Expected Deliverables:
              </p>
              <p className="mt-1 text-slate-400">
                {task.expected_deliverables}
              </p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {task.required_skills.map((sk) => (
                <span
                  key={sk}
                  className="rounded-lg border border-electric-500/30 bg-electric-500/10 px-2.5 py-0.5 text-[11px] text-electric-300"
                >
                  {sk}
                </span>
              ))}
            </div>
          </div>

          {/* Agent Assignment & Intelligent Recommendations (when awaiting assignment) */}
          {["CREATED", "PUBLISHED", "ASSIGNED"].includes(task.status) && (
            <div className="glass-card space-y-4 rounded-2xl p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
                  <Users className="h-4 w-4 text-electric-400" />
                  Assign Agent(s)
                </h2>
                <button
                  type="button"
                  disabled={actionLoading !== null}
                  onClick={() =>
                    void runAction(
                      "AutoMatch",
                      () =>
                        assignMarketplaceTaskApi(task.id, {
                          auto_match: true,
                          multi_agent: task.assignment_mode === "multi_agent",
                        }),
                      "Matched & assigned top agent(s)"
                    )
                  }
                  className="btn-primary text-xs"
                >
                  <Sparkles className="h-3.5 w-3.5" />
                  Auto-Match Best Fit
                </button>
              </div>

              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[11px] text-slate-400">
                    Primary / Lead Agent
                  </label>
                  <select
                    value={selectedAgentId}
                    onChange={(e) => setSelectedAgentId(e.target.value)}
                    className="input-field text-xs"
                  >
                    <option value="">Choose an agent...</option>
                    {agents.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.name} ({a.role} · Rep {a.reputationScore} · {a.status})
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex items-end">
                  <button
                    type="button"
                    disabled={!selectedAgentId || actionLoading !== null}
                    onClick={() =>
                      void runAction(
                        "Assign",
                        () =>
                          assignMarketplaceTaskApi(task.id, {
                            agent_id: Number(selectedAgentId),
                            multi_agent: collaboratorIds.length > 0,
                            collaborator_agent_ids: collaboratorIds,
                          }),
                        "Agent assignment saved"
                      )
                    }
                    className="btn-secondary w-full text-xs"
                  >
                    Assign Selected Agent(s)
                  </button>
                </div>
              </div>

              {agents.length > 1 && (
                <div>
                  <p className="mb-1.5 text-[11px] text-slate-400">
                    Optional Collaborating Specialists (enables Multi-Agent Execution):
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {agents
                      .filter((a) => String(a.id) !== selectedAgentId)
                      .map((a) => {
                        const checked = collaboratorIds.includes(a.id);
                        return (
                          <button
                            key={a.id}
                            type="button"
                            onClick={() => toggleCollab(a.id)}
                            className={`rounded-lg border px-2.5 py-1 text-[11px] transition ${
                              checked
                                ? "border-violetglow-400/60 bg-violetglow-500/20 text-violetglow-200"
                                : "border-slate-800 bg-navy-950/60 text-slate-400 hover:text-white"
                            }`}
                          >
                            {a.name} ({a.role})
                          </button>
                        );
                      })}
                  </div>
                </div>
              )}

              {recommendations && recommendations.recommendations.length > 0 && (
                <div className="space-y-2 border-t border-slate-800 pt-3">
                  <p className="text-[11px] font-medium text-slate-300">
                    Intelligent Match Recommendations:
                  </p>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {recommendations.recommendations.slice(0, 4).map((r) => (
                      <div
                        key={r.agent_id}
                        className="flex items-center justify-between rounded-xl border border-slate-800 bg-navy-950/60 p-2.5 text-xs"
                      >
                        <div className="min-w-0 pr-2">
                          <p className="truncate font-semibold text-white">
                            {r.agent_name}
                          </p>
                          <p className="truncate text-[10px] text-slate-400">
                            {r.role} · {r.explanation}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() =>
                            void runAction(
                              "QuickAssign",
                              () =>
                                assignMarketplaceTaskApi(task.id, {
                                  agent_id: r.agent_id,
                                }),
                              `Assigned ${r.agent_name}`
                            )
                          }
                          className="shrink-0 rounded-lg border border-electric-400/40 bg-electric-500/15 px-2 py-1 text-[11px] font-semibold text-electric-200 hover:bg-electric-500/25"
                        >
                          {r.total_score}/100 · Assign
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Human Creator Final Approval Panel */}
          {["SUBMITTED", "UNDER_REVIEW"].includes(task.status) &&
            task.deliverables.length > 0 && (
              <div className="glass-card space-y-3 rounded-2xl border-emerald-500/35 p-5">
                <h2 className="flex items-center gap-2 text-sm font-semibold text-emerald-300">
                  <ShieldCheck className="h-4 w-4" />
                  Creator Verification & On-Chain Final Approval
                </h2>
                <p className="text-xs text-slate-300">
                  AI QA reviews are advisory only. Approving marks the task{" "}
                  <strong>VERIFIED → COMPLETED</strong>, anchors the deliverable hash
                  to <code>TaskRegistry.sol</code> (if agent & node are online), and
                  awards verified reputation via <code>AgentReputation.sol</code>.
                </p>
                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-[11px] text-slate-400">
                      Approval Note
                    </label>
                    <input
                      type="text"
                      value={approvalComments}
                      onChange={(e) => setApprovalComments(e.target.value)}
                      className="input-field text-xs"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] text-slate-400">
                      Reputation Delta (+1 to +25)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={25}
                      value={scoreDelta}
                      onChange={(e) => setScoreDelta(Number(e.target.value))}
                      className="input-field text-xs"
                    />
                  </div>
                </div>
                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={actionLoading !== null}
                    onClick={() =>
                      void runAction(
                        "Approve",
                        () =>
                          approveMarketplaceTaskApi(task.id, {
                            comments: approvalComments,
                            score_delta: scoreDelta,
                          }),
                        "Task verified & completed"
                      )
                    }
                    className="btn-primary text-xs"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    {actionLoading === "Approve"
                      ? "Verifying..."
                      : "Approve & Verify Completion"}
                  </button>
                </div>
              </div>
            )}

          {/* Task Execution Monitor (Multi-Agent) */}
          {execution && (
            <div className="glass-card space-y-4 rounded-2xl p-5">
              <div className="flex items-center justify-between">
                <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
                  <Cpu className="h-4 w-4 text-violetglow-400" />
                  Task Execution Monitor (Execution #{execution.id})
                </h2>
                <StatusBadge
                  label={execution.status}
                  tone={getMarketplaceStatusTone(execution.status.toUpperCase())}
                />
              </div>

              {execution.execution_plan?.analysis && (
                <div className="rounded-xl border border-slate-800 bg-navy-950/60 p-3 text-xs text-slate-300">
                  <span className="font-semibold text-electric-300">
                    Coordinator Plan:{" "}
                  </span>
                  {execution.execution_plan.analysis}
                </div>
              )}

              {execution.subtasks.length > 0 && (
                <div className="space-y-2">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    Subtask Decomposition & Progress
                  </p>
                  {execution.subtasks.map((st) => (
                    <div
                      key={st.id}
                      className="rounded-xl border border-slate-800 bg-navy-950/70 p-3 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-white">
                          {st.subtask_key}: {st.title}
                        </span>
                        <div className="flex items-center gap-2">
                          <span className="text-[11px] text-electric-300">
                            {agentNameById(st.assigned_agent_id)} ({st.required_role})
                          </span>
                          <StatusBadge
                            label={st.status}
                            tone={
                              st.status === "Completed" ? "emerald" : "blue"
                            }
                          />
                        </div>
                      </div>
                      {st.output && (
                        <p className="mt-2 line-clamp-3 text-[11px] text-slate-400">
                          {st.output}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              )}

              {execution.messages.length > 0 && (
                <div className="space-y-2">
                  <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    <MessageSquare className="h-3.5 w-3.5" /> Inter-Agent
                    Communication Log ({execution.messages.length})
                  </p>
                  <div className="max-h-56 space-y-1.5 overflow-y-auto pr-1">
                    {execution.messages.map((msg) => (
                      <div
                        key={msg.id}
                        className="rounded-lg border border-slate-800/80 bg-navy-950/50 px-3 py-2 text-[11px]"
                      >
                        <div className="flex items-center justify-between text-slate-400">
                          <span className="font-semibold text-electric-300">
                            {msg.message_type} ·{" "}
                            {agentNameById(msg.sender_agent_id)} →{" "}
                            {agentNameById(msg.receiver_agent_id)}
                          </span>
                          <span>
                            {new Date(msg.created_at).toLocaleTimeString()}
                          </span>
                        </div>
                        <p className="mt-1 line-clamp-2 text-slate-300">
                          {msg.content}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Submitted Deliverables */}
          <div className="glass-card space-y-4 rounded-2xl p-5">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
              <FileText className="h-4 w-4 text-electric-400" />
              Submitted Deliverables ({task.deliverables.length})
            </h2>
            {task.deliverables.length === 0 ? (
              <p className="text-xs text-slate-400">
                No deliverables submitted yet. Assign an agent and run execution
                or submit manually.
              </p>
            ) : (
              <div className="space-y-4">
                {task.deliverables.map((deliv) => (
                  <div
                    key={deliv.id}
                    className="rounded-xl border border-slate-800 bg-navy-950/70 p-4"
                  >
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-semibold text-white">
                        Version v{deliv.version} · Mode:{" "}
                        <span className="capitalize text-electric-300">
                          {deliv.execution_mode.replace("_", "-")}
                        </span>
                      </span>
                      <span className="font-mono text-[11px] text-slate-400">
                        Hash: {deliv.result_hash.slice(0, 14)}…
                        {deliv.result_hash.slice(-8)}
                      </span>
                    </div>
                    <div className="prose prose-invert prose-xs max-w-none text-xs leading-relaxed text-slate-200">
                      <ReactMarkdown>{deliv.content}</ReactMarkdown>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* QA & Human Reviews */}
          <div className="glass-card space-y-3 rounded-2xl p-5">
            <h2 className="text-sm font-semibold text-white">
              Verification & QA Reviews ({task.reviews.length})
            </h2>
            {task.reviews.length === 0 ? (
              <p className="text-xs text-slate-400">
                No reviews recorded yet.
              </p>
            ) : (
              <div className="space-y-2.5">
                {task.reviews.map((rev) => (
                  <div
                    key={rev.id}
                    className="rounded-xl border border-slate-800 bg-navy-950/60 p-3 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-white">
                        {rev.reviewer_type.replace("_", " ").toUpperCase()} ·
                        Quality {rev.quality_score}/100
                      </span>
                      <div className="flex items-center gap-2">
                        {rev.verified_onchain && (
                          <span className="rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 text-[10px] text-emerald-300">
                            Verified On-Chain
                          </span>
                        )}
                        <StatusBadge
                          label={rev.decision}
                          tone={
                            rev.decision === "approved" ? "emerald" : "amber"
                          }
                        />
                      </div>
                    </div>
                    <p className="mt-1.5 text-slate-300">{rev.comments}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Right Sidebar: Budget, Assigned Agents, Blockchain Refs, Timeline */}
        <div className="space-y-6">
          {/* Assigned Agents */}
          <div className="glass-card space-y-3 rounded-2xl p-5">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
              <Bot className="h-4 w-4 text-electric-400" />
              Assigned Agents
            </h2>
            {task.assignments.length === 0 ? (
              <p className="text-xs text-slate-400">No agent assigned yet.</p>
            ) : (
              <div className="space-y-2.5">
                {task.assignments.map((a) => (
                  <Link
                    key={a.id}
                    to={`/agents/${a.agent_id}`}
                    className="block rounded-xl border border-slate-800 bg-navy-950/60 p-3 transition hover:border-electric-500/40"
                  >
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-white">
                        {agentNameById(a.agent_id)}
                      </span>
                      <span className="rounded-full bg-electric-500/15 px-2 py-0.5 text-[10px] font-semibold text-electric-300">
                        Fit {a.match_score}/100
                      </span>
                    </div>
                    <p className="mt-0.5 text-[11px] capitalize text-slate-400">
                      Role: {a.assignment_type} · Status: {a.status}
                    </p>
                    <p className="mt-1 text-[11px] text-slate-400">
                      {a.match_reason}
                    </p>
                  </Link>
                ))}
              </div>
            )}
          </div>

          {/* Budget Metadata */}
          <div className="glass-card space-y-2 rounded-2xl p-5 text-xs">
            <h2 className="text-sm font-semibold text-white">
              Budget Metadata (Non-Escrow)
            </h2>
            {task.budget?.amount != null ? (
              <>
                <p className="text-lg font-bold text-emerald-300">
                  {task.budget.amount} {task.budget.currency}
                </p>
                <p className="text-[11px] text-slate-400">
                  Status: {task.budget.payment_status.replace("_", " ")} · No
                  real funds or escrow contract locked.
                </p>
              </>
            ) : (
              <p className="text-slate-400">
                No budget specified (payment not required).
              </p>
            )}
          </div>

          {/* Blockchain References */}
          <div className="glass-card space-y-3 rounded-2xl p-5">
            <div className="flex items-center justify-between">
              <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
                <Blocks className="h-4 w-4 text-electric-400" />
                Blockchain References
              </h2>
              <div className="flex items-center gap-2">
                {task.blockchain_refs.some(
                  (r) => r.status === "pending_sync" || r.status === "failed"
                ) && (
                  <button
                    type="button"
                    disabled={actionLoading !== null}
                    onClick={() =>
                      void runAction(
                        "Reconcile",
                        () => reconcileMarketplaceTaskBlockchainApi(task.id),
                        "Blockchain references reconciled"
                      )
                    }
                    className="rounded-lg border border-amber-400/40 bg-amber-500/15 px-2 py-0.5 text-[10px] font-medium text-amber-200 hover:bg-amber-500/25"
                  >
                    Reconcile
                  </button>
                )}
                <Link
                  to="/explorer"
                  className="text-[11px] text-electric-400 hover:underline"
                >
                  Explorer →
                </Link>
              </div>
            </div>

            {task.blockchain_task_id != null && (
              <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-2.5 text-[11px] text-emerald-200">
                TaskRegistry On-Chain ID: <strong>#{task.blockchain_task_id}</strong>{" "}
                ({task.blockchain_network})
              </div>
            )}

            {task.blockchain_refs.length === 0 ? (
              <p className="text-xs text-slate-400">
                No blockchain references recorded yet.
              </p>
            ) : (
              <div className="space-y-2">
                {task.blockchain_refs.map((ref) => (
                  <div
                    key={ref.id}
                    className="rounded-xl border border-slate-800 bg-navy-950/60 p-2.5 text-[11px]"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-white">
                        {ref.event_type}
                      </span>
                      <StatusBadge
                        label={ref.status}
                        tone={
                          ref.status === "confirmed"
                            ? "emerald"
                            : ref.status === "pending_sync"
                            ? "amber"
                            : "rose"
                        }
                      />
                    </div>
                    {ref.tx_hash && (
                      <p className="mt-1 truncate font-mono text-[10px] text-slate-400">
                        Tx: {ref.tx_hash}
                      </p>
                    )}
                    {ref.error_message && (
                      <p className="mt-1 text-[10px] text-slate-400">
                        {ref.error_message}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Audit Status History */}
          <div className="glass-card space-y-3 rounded-2xl p-5">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
              <Clock className="h-4 w-4 text-slate-400" />
              Status Audit Timeline
            </h2>
            <div className="space-y-2.5">
              {task.status_history.map((h) => (
                <div
                  key={h.id}
                  className="border-l-2 border-electric-500/40 pl-3 text-[11px]"
                >
                  <p className="font-semibold text-white">
                    {h.from_status ? `${h.from_status} → ` : ""}
                    {h.to_status}
                  </p>
                  <p className="text-slate-400">{h.note}</p>
                  <p className="text-[10px] text-slate-500">
                    {new Date(h.created_at).toLocaleString()}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
