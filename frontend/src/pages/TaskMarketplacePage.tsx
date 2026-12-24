import { useMemo, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { PlusCircle, Store, Trash2 } from "lucide-react";
import { MyMarketplaceTasksSection } from "../components/marketplace/MyMarketplaceTasksSection";
import { useBlockMind } from "../context/BlockMindContext";
import { useToast } from "../context/ToastContext";
import { ApiError } from "../services/api";
import type { TaskItem, TaskPriority, TaskStatus } from "../types/blockmind";
import { AuthRequiredState } from "../components/ui/AuthRequiredState";
import { EmptyState } from "../components/ui/EmptyState";
import { FilterSelect } from "../components/ui/FilterSelect";
import { FormField } from "../components/ui/FormField";
import { LoadingState } from "../components/ui/LoadingState";
import { Modal } from "../components/ui/Modal";
import { SearchInput } from "../components/ui/SearchInput";
import {
  getPriorityTone,
  getTaskStatusTone,
  StatusBadge,
} from "../components/ui/StatusBadge";
import { TaskCard } from "../components/ui/TaskCard";

export function TaskMarketplacePage() {
  const {
    agents,
    tasks,
    isAuthenticated,
    authLoading,
    dataLoading,
    createTask,
    deleteTask,
    assignAgentToTask,
    updateTaskStatus,
  } = useBlockMind();
  const { showToast } = useToast();

  const [viewMode, setViewMode] = useState<"marketplace" | "legacy">("marketplace");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [priorityFilter, setPriorityFilter] = useState("all");

  // Modals
  const [createOpen, setCreateOpen] = useState(false);
  const [detailTask, setDetailTask] = useState<TaskItem | null>(null);
  const [assignTask, setAssignTask] = useState<TaskItem | null>(null);
  const [selectedAgentId, setSelectedAgentId] = useState<string>("");
  const [submitting, setSubmitting] = useState(false);

  // Create Task Form State
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [capabilitiesText, setCapabilitiesText] = useState(
    "Protocol Analysis, Structured Reporting"
  );
  const [priority, setPriority] = useState<TaskPriority>("medium");
  const [initialAgentId, setInitialAgentId] = useState<string>("");
  const [formError, setFormError] = useState<string | null>(null);

  const filteredTasks = useMemo(() => {
    const q = search.trim().toLowerCase();
    return tasks.filter((task) => {
      const matchesSearch =
        !q ||
        task.title.toLowerCase().includes(q) ||
        task.description.toLowerCase().includes(q) ||
        String(task.id).includes(q) ||
        task.requiredCapabilities.some((c) => c.toLowerCase().includes(q));
      const matchesStatus =
        statusFilter === "all" || task.status === statusFilter;
      const matchesPriority =
        priorityFilter === "all" || task.priority === priorityFilter;
      return matchesSearch && matchesStatus && matchesPriority;
    });
  }, [tasks, search, statusFilter, priorityFilter]);

  if (authLoading) return <LoadingState label="Restoring session..." />;
  if (!isAuthenticated) return <AuthRequiredState />;
  if (dataLoading && tasks.length === 0 && agents.length === 0) {
    return <LoadingState label="Loading tasks from SQLite..." />;
  }

  const handleCreateSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (title.trim().length < 3 || description.trim().length < 10) {
      setFormError(
        "Title must be at least 3 characters and description at least 10 characters."
      );
      return;
    }
    const caps = capabilitiesText
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    if (caps.length === 0) {
      setFormError("Specify at least one comma-separated capability.");
      return;
    }
    setFormError(null);
    setSubmitting(true);
    try {
      const created = await createTask({
        title,
        description,
        requiredCapabilities: caps,
        priority,
        assignedAgentId: initialAgentId ? Number(initialAgentId) : null,
      });
      showToast(
        `Task #${created.id} published`,
        "Persisted in SQLite database.",
        "success"
      );
      setTitle("");
      setDescription("");
      setPriority("medium");
      setInitialAgentId("");
      setCreateOpen(false);
    } catch (err) {
      const msg =
        err instanceof ApiError || err instanceof Error
          ? err.message
          : "Failed to publish task";
      setFormError(msg);
      showToast("Task creation failed", msg, "error");
    } finally {
      setSubmitting(false);
    }
  };

  const openAssignModal = (task: TaskItem) => {
    setAssignTask(task);
    setSelectedAgentId(
      task.assignedAgentId
        ? String(task.assignedAgentId)
        : agents[0]
        ? String(agents[0].id)
        : ""
    );
  };

  const confirmAssign = async () => {
    if (!assignTask || !selectedAgentId) return;
    setSubmitting(true);
    try {
      await assignAgentToTask(assignTask.id, Number(selectedAgentId));
      const agentName =
        agents.find((a) => a.id === Number(selectedAgentId))?.name ?? "Agent";
      showToast(
        `Assigned ${agentName}`,
        `Task #${assignTask.id} persisted in SQLite.`,
        "success"
      );
      setAssignTask(null);
    } catch (err) {
      showToast(
        "Assignment failed",
        err instanceof Error ? err.message : "Unable to assign agent",
        "error"
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleStatusChange = async (taskId: number, status: TaskStatus) => {
    try {
      await updateTaskStatus(taskId, status);
      showToast(`Task #${taskId} marked ${status}`, undefined, "info");
    } catch (err) {
      showToast(
        "Status update rejected",
        err instanceof Error ? err.message : "Invalid transition",
        "error"
      );
    }
  };

  const handleDeleteTask = async (taskId: number) => {
    try {
      await deleteTask(taskId);
      setDetailTask(null);
      showToast(`Task #${taskId} deleted`, undefined, "warning");
    } catch (err) {
      showToast(
        "Delete failed",
        err instanceof Error ? err.message : "Unable to delete task",
        "error"
      );
    }
  };

  const activeDetailTask = detailTask
    ? tasks.find((t) => t.id === detailTask.id) ?? detailTask
    : null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-white">
            My Tasks & Marketplace
          </h1>
          <p className="mt-1 text-xs text-slate-400">
            Manage published marketplace tasks, intelligent assignments, execution
            monitors, and creator verifications.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-xl border border-slate-800 bg-navy-950/70 p-1 text-xs">
            <button
              type="button"
              onClick={() => setViewMode("marketplace")}
              className={`rounded-lg px-3 py-1 font-medium transition ${
                viewMode === "marketplace"
                  ? "bg-electric-500/20 text-electric-200"
                  : "text-slate-400 hover:text-white"
              }`}
            >
              Marketplace Tasks
            </button>
            <button
              type="button"
              onClick={() => setViewMode("legacy")}
              className={`rounded-lg px-3 py-1 font-medium transition ${
                viewMode === "legacy"
                  ? "bg-electric-500/20 text-electric-200"
                  : "text-slate-400 hover:text-white"
              }`}
            >
              Quick Tasks
            </button>
          </div>

          <Link to="/marketplace" className="btn-secondary text-xs">
            <Store className="h-4 w-4 text-electric-400" />
            Marketplace Hub
          </Link>

          {viewMode === "marketplace" ? (
            <Link to="/marketplace/create" className="btn-primary text-xs">
              <PlusCircle className="h-4 w-4" />
              Create Marketplace Task
            </Link>
          ) : (
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="btn-primary text-xs"
            >
              <PlusCircle className="h-4 w-4" />
              Create Quick Task
            </button>
          )}
        </div>
      </div>

      {viewMode === "marketplace" ? (
        <MyMarketplaceTasksSection />
      ) : (
        <>

      {/* Filters */}
      <div className="glass-card grid gap-3 rounded-2xl p-4 sm:grid-cols-3">
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="Search task ID, title, or capability..."
        />
        <FilterSelect
          value={statusFilter}
          onChange={setStatusFilter}
          options={[
            { label: "All Statuses", value: "all" },
            { label: "Pending", value: "Pending" },
            { label: "Assigned", value: "Assigned" },
            { label: "In Progress", value: "In Progress" },
            { label: "Completed", value: "Completed" },
            { label: "Failed", value: "Failed" },
          ]}
        />
        <FilterSelect
          value={priorityFilter}
          onChange={setPriorityFilter}
          options={[
            { label: "All Priorities", value: "all" },
            { label: "Critical", value: "critical" },
            { label: "High", value: "high" },
            { label: "Medium", value: "medium" },
            { label: "Low", value: "low" },
          ]}
        />
      </div>

      {tasks.length === 0 ? (
        <EmptyState
          title="No tasks published yet"
          description="Publish your first task to store it in SQLite and assign an AI agent."
          action={
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="btn-primary text-xs"
            >
              <PlusCircle className="h-4 w-4" />
              Create First Task
            </button>
          }
        />
      ) : filteredTasks.length === 0 ? (
        <EmptyState
          title="No tasks match current filters"
          description="Try clearing search criteria."
          action={
            <button
              type="button"
              onClick={() => {
                setSearch("");
                setStatusFilter("all");
                setPriorityFilter("all");
              }}
              className="btn-secondary text-xs"
            >
              Reset Filters
            </button>
          }
        />
      ) : (
        <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
          {filteredTasks.map((task) => (
            <TaskCard
              key={task.id}
              task={task}
              assignedAgent={agents.find((a) => a.id === task.assignedAgentId)}
              onViewDetails={setDetailTask}
              onAssignClick={openAssignModal}
            />
          ))}
        </div>
      )}

      {/* Create Task Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Publish Marketplace Task"
        subtitle="Persisted in SQLite database via FastAPI"
      >
        <form onSubmit={(e) => void handleCreateSubmit(e)} className="space-y-4">
          <FormField label="Task Title" htmlFor="task-title" required>
            <input
              id="task-title"
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Audit Token Bridge Access Control"
              className="input-field"
              required
            />
          </FormField>

          <FormField label="Task Description" htmlFor="task-desc" required>
            <textarea
              id="task-desc"
              rows={3}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Outline scope, constraints, and expected deliverables..."
              className="input-field"
              required
            />
          </FormField>

          <FormField
            label="Required Capabilities (comma-separated)"
            htmlFor="task-caps"
            required
          >
            <input
              id="task-caps"
              type="text"
              value={capabilitiesText}
              onChange={(e) => setCapabilitiesText(e.target.value)}
              className="input-field"
              required
            />
          </FormField>

          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Priority" htmlFor="task-priority">
              <select
                id="task-priority"
                value={priority}
                onChange={(e) => setPriority(e.target.value as TaskPriority)}
                className="input-field"
              >
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
                <option value="critical">Critical</option>
              </select>
            </FormField>

            <FormField label="Assign Agent (Optional)" htmlFor="task-agent">
              <select
                id="task-agent"
                value={initialAgentId}
                onChange={(e) => setInitialAgentId(e.target.value)}
                className="input-field"
              >
                <option value="">Leave Pending</option>
                {agents.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name} ({a.role})
                  </option>
                ))}
              </select>
            </FormField>
          </div>

          {formError && <p className="text-xs text-rose-400">{formError}</p>}

          <div className="flex justify-end gap-2.5 pt-2">
            <button
              type="button"
              onClick={() => setCreateOpen(false)}
              className="btn-secondary text-xs"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="btn-primary text-xs"
            >
              {submitting ? "Publishing..." : "Publish Task"}
            </button>
          </div>
        </form>
      </Modal>

      {/* Task Details Modal */}
      <Modal
        open={Boolean(activeDetailTask)}
        onClose={() => setDetailTask(null)}
        title={activeDetailTask ? `Task #${activeDetailTask.id}` : ""}
        subtitle={activeDetailTask?.escrowNote}
      >
        {activeDetailTask && (
          <div className="space-y-4 text-xs">
            <div className="flex flex-wrap gap-2">
              <StatusBadge
                label={activeDetailTask.priority}
                tone={getPriorityTone(activeDetailTask.priority)}
              />
              <StatusBadge
                label={activeDetailTask.status}
                tone={getTaskStatusTone(activeDetailTask.status)}
                dot
              />
            </div>

            <div>
              <h4 className="text-base font-semibold text-white">
                {activeDetailTask.title}
              </h4>
              <p className="mt-2 leading-relaxed text-slate-300">
                {activeDetailTask.description}
              </p>
            </div>

            <div>
              <p className="mb-1.5 font-medium text-slate-400">
                Required Capabilities
              </p>
              <div className="flex flex-wrap gap-1.5">
                {activeDetailTask.requiredCapabilities.map((cap) => (
                  <span
                    key={cap}
                    className="rounded-lg border border-slate-700/60 bg-navy-950/70 px-2.5 py-1 text-slate-200"
                  >
                    {cap}
                  </span>
                ))}
              </div>
            </div>

            <div className="border-t border-slate-800 pt-4">
              <label className="mb-1.5 block font-medium text-slate-400">
                Update Task Status
              </label>
              <select
                value={activeDetailTask.status}
                onChange={(e) =>
                  void handleStatusChange(
                    activeDetailTask.id,
                    e.target.value as TaskStatus
                  )
                }
                className="input-field"
              >
                <option value="Pending">Pending</option>
                <option value="Assigned">Assigned</option>
                <option value="In Progress">In Progress</option>
                <option value="Completed">Completed</option>
                <option value="Failed">Failed</option>
              </select>
            </div>

            <div className="flex justify-end border-t border-slate-800 pt-3">
              <button
                type="button"
                onClick={() => void handleDeleteTask(activeDetailTask.id)}
                className="inline-flex items-center gap-1.5 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2 text-xs font-medium text-rose-300 hover:bg-rose-500/20"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete Task
              </button>
            </div>
          </div>
        )}
      </Modal>

      {/* Assign Agent Modal */}
      <Modal
        open={Boolean(assignTask)}
        onClose={() => setAssignTask(null)}
        title="Assign AI Agent"
        subtitle={
          assignTask ? `Select owned agent for Task #${assignTask.id}` : ""
        }
      >
        {assignTask && (
          <div className="space-y-4">
            <p className="text-xs text-slate-300">{assignTask.title}</p>
            {agents.length === 0 ? (
              <p className="text-xs text-amber-300">
                Create an AI agent first before assigning tasks.
              </p>
            ) : (
              <FormField label="Your Available Agents" htmlFor="assign-sel">
                <select
                  id="assign-sel"
                  value={selectedAgentId}
                  onChange={(e) => setSelectedAgentId(e.target.value)}
                  className="input-field"
                >
                  {agents.map((agent) => (
                    <option key={agent.id} value={agent.id}>
                      {agent.name} — {agent.role} (Rep: {agent.reputationScore},
                      Status: {agent.status})
                    </option>
                  ))}
                </select>
              </FormField>
            )}

            <div className="flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setAssignTask(null)}
                className="btn-secondary text-xs"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={submitting || agents.length === 0}
                onClick={() => void confirmAssign()}
                className="btn-primary text-xs"
              >
                {submitting ? "Assigning..." : "Confirm Assignment"}
              </button>
            </div>
          </div>
        )}
      </Modal>
        </>
      )}
    </div>
  );
}
