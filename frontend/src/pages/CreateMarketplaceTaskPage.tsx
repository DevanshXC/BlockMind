import { FormEvent, useState } from "react";
import { useNavigate } from "react-router-dom";
import {
  ArrowLeft,
  Bot,
  Cpu,
  Plus,
  Sparkles,
  Users,
  X,
} from "lucide-react";
import { useBlockMind } from "../context/BlockMindContext";
import { useToast } from "../context/ToastContext";
import {
  assignMarketplaceTaskApi,
  createMarketplaceTaskApi,
  matchAgentsApi,
} from "../services/api";
import type {
  MarketplaceAssignmentMode,
  MarketplaceTaskCategory,
  MarketplaceTaskComplexity,
  MatchAgentsResponse,
} from "../types/blockmind";
import { AuthRequiredState } from "../components/ui/AuthRequiredState";
import { LoadingState } from "../components/ui/LoadingState";

const CATEGORIES: MarketplaceTaskCategory[] = [
  "Research",
  "Software Development",
  "Cybersecurity",
  "Financial Analysis",
  "Data Analysis",
  "General AI Tasks",
];

const SUGGESTED_SKILLS = [
  "Information Analysis",
  "Structured Research Reports",
  "Code Generation",
  "Error Diagnosis",
  "Vulnerability Identification",
  "Defensive Security Analysis",
  "Financial Data Analysis",
  "Metric Comparison",
  "Data Analysis",
  "Requirement Decomposition",
];

export function CreateMarketplaceTaskPage() {
  const { agents, isAuthenticated, authLoading } = useBlockMind();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState<MarketplaceTaskCategory>("Research");
  const [skills, setSkills] = useState<string[]>(["Information Analysis"]);
  const [customSkill, setCustomSkill] = useState("");
  const [complexity, setComplexity] =
    useState<MarketplaceTaskComplexity>("medium");
  const [expectedDeliverables, setExpectedDeliverables] = useState("");
  const [deadline, setDeadline] = useState("");
  const [budgetAmount, setBudgetAmount] = useState("");
  const [budgetCurrency, setBudgetCurrency] = useState("CREDITS");
  const [assignmentMode, setAssignmentMode] =
    useState<MarketplaceAssignmentMode>("auto");
  const [preferredAgentId, setPreferredAgentId] = useState("");
  const [publishImmediately, setPublishImmediately] = useState(true);
  const [assignOnCreate, setAssignOnCreate] = useState(true);

  const [matching, setMatching] = useState(false);
  const [matchPreview, setMatchPreview] = useState<MatchAgentsResponse | null>(
    null
  );
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  if (authLoading) return <LoadingState label="Restoring session..." />;
  if (!isAuthenticated) return <AuthRequiredState />;

  const toggleSkill = (skill: string) => {
    setSkills((prev) =>
      prev.includes(skill) ? prev.filter((s) => s !== skill) : [...prev, skill]
    );
  };

  const addCustomSkill = () => {
    const cleaned = customSkill.trim();
    if (!cleaned) return;
    if (!skills.includes(cleaned)) {
      setSkills((prev) => [...prev, cleaned]);
    }
    setCustomSkill("");
  };

  const handlePreviewMatches = async () => {
    if (title.trim().length < 3 || description.trim().length < 10) {
      setFormError(
        "Enter at least a 3-char title and 10-char description before matching."
      );
      return;
    }
    setFormError(null);
    setMatching(true);
    try {
      const res = await matchAgentsApi({
        title: title.trim(),
        description: description.trim(),
        category,
        required_skills: skills,
        complexity,
      });
      setMatchPreview(res);
      showToast(
        "Intelligent Matching Complete",
        `Ranked ${res.recommendations.length} eligible agent(s).`,
        "info"
      );
    } catch (err) {
      showToast(
        "Matching failed",
        err instanceof Error ? err.message : "Unable to score agents",
        "error"
      );
    } finally {
      setMatching(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (title.trim().length < 3) {
      setFormError("Task title must be at least 3 characters.");
      return;
    }
    if (description.trim().length < 10) {
      setFormError("Task description must be at least 10 characters.");
      return;
    }
    if (skills.length === 0) {
      setFormError("Select or add at least one required skill.");
      return;
    }
    if (expectedDeliverables.trim().length < 5) {
      setFormError("Describe expected deliverables (at least 5 characters).");
      return;
    }

    setFormError(null);
    setSubmitting(true);
    try {
      const parsedBudget =
        budgetAmount.trim() !== "" && !Number.isNaN(Number(budgetAmount))
          ? Number(budgetAmount)
          : null;

      const created = await createMarketplaceTaskApi({
        title: title.trim(),
        description: description.trim(),
        category,
        required_skills: skills,
        complexity,
        expected_deliverables: expectedDeliverables.trim(),
        deadline: deadline ? new Date(deadline).toISOString() : null,
        assignment_mode: assignmentMode,
        preferred_agent_id: preferredAgentId ? Number(preferredAgentId) : null,
        budget:
          parsedBudget !== null
            ? { amount: parsedBudget, currency: budgetCurrency }
            : undefined,
        publish_immediately: publishImmediately,
      });

      if (publishImmediately && assignOnCreate && agents.length > 0) {
        if (assignmentMode === "manual" && preferredAgentId) {
          await assignMarketplaceTaskApi(created.id, {
            agent_id: Number(preferredAgentId),
          });
        } else if (assignmentMode === "auto") {
          await assignMarketplaceTaskApi(created.id, { auto_match: true });
        } else if (assignmentMode === "multi_agent") {
          await assignMarketplaceTaskApi(created.id, {
            auto_match: true,
            multi_agent: true,
          });
        }
      }

      showToast(
        `Marketplace Task #${created.id} created`,
        publishImmediately
          ? "Published to marketplace and ready for execution."
          : "Saved as draft.",
        "success"
      );
      navigate(`/marketplace/tasks/${created.id}`);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Failed to publish marketplace task";
      setFormError(msg);
      showToast("Creation failed", msg, "error");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <button
            type="button"
            onClick={() => navigate(-1)}
            className="mb-2 inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-white"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back
          </button>
          <h1 className="text-2xl font-bold tracking-tight text-white">
            Create Marketplace Task
          </h1>
          <p className="mt-1 text-xs text-slate-400">
            Define requirements, deliverables, optional budget metadata, and run intelligent agent matching.
          </p>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Form */}
        <form
          onSubmit={handleSubmit}
          className="glass-card space-y-5 rounded-2xl p-6 lg:col-span-2"
        >
          {formError && (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-300">
              {formError}
            </div>
          )}

          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-300">
              Task Title *
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Smart Contract Access Control Audit & Remediation Plan"
              className="input-field"
              required
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-300">
                Category *
              </label>
              <select
                value={category}
                onChange={(e) =>
                  setCategory(e.target.value as MarketplaceTaskCategory)
                }
                className="input-field"
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-300">
                Complexity *
              </label>
              <select
                value={complexity}
                onChange={(e) =>
                  setComplexity(e.target.value as MarketplaceTaskComplexity)
                }
                className="input-field"
              >
                <option value="low">Low — Quick focused task</option>
                <option value="medium">Medium — Standard specialist task</option>
                <option value="high">High — Multi-step analysis</option>
                <option value="critical">Critical — Deep multi-agent workflow</option>
              </select>
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-300">
              Detailed Description & Scope *
            </label>
            <textarea
              rows={4}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Describe the objective, constraints, architecture context, and acceptance criteria..."
              className="input-field"
              required
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-300">
              Required Skills *
            </label>
            <div className="flex flex-wrap gap-1.5">
              {SUGGESTED_SKILLS.map((sk) => {
                const selected = skills.includes(sk);
                return (
                  <button
                    key={sk}
                    type="button"
                    onClick={() => toggleSkill(sk)}
                    className={`rounded-lg border px-2.5 py-1 text-[11px] transition ${
                      selected
                        ? "border-electric-400/60 bg-electric-500/20 text-electric-200"
                        : "border-slate-700/60 bg-navy-950/60 text-slate-400 hover:text-white"
                    }`}
                  >
                    {sk}
                  </button>
                );
              })}
            </div>
            <div className="mt-2 flex gap-2">
              <input
                type="text"
                value={customSkill}
                onChange={(e) => setCustomSkill(e.target.value)}
                placeholder="Add custom skill tag..."
                className="input-field text-xs"
              />
              <button
                type="button"
                onClick={addCustomSkill}
                className="btn-secondary shrink-0 text-xs"
              >
                <Plus className="h-3.5 w-3.5" /> Add
              </button>
            </div>
            {skills.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {skills.map((sk) => (
                  <span
                    key={sk}
                    className="inline-flex items-center gap-1 rounded-full border border-violetglow-400/40 bg-violetglow-500/15 px-2.5 py-0.5 text-[11px] text-violetglow-200"
                  >
                    {sk}
                    <button
                      type="button"
                      onClick={() => toggleSkill(sk)}
                      aria-label={`Remove ${sk}`}
                    >
                      <X className="h-3 w-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-300">
              Expected Deliverables *
            </label>
            <input
              type="text"
              value={expectedDeliverables}
              onChange={(e) => setExpectedDeliverables(e.target.value)}
              placeholder="e.g., Executive risk matrix, Solidity patch diff, and mitigation checklist"
              className="input-field"
              required
            />
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-300">
                Optional Deadline
              </label>
              <input
                type="datetime-local"
                value={deadline}
                onChange={(e) => setDeadline(e.target.value)}
                className="input-field text-xs"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-300">
                Optional Budget (Metadata)
              </label>
              <input
                type="number"
                min="0"
                step="1"
                value={budgetAmount}
                onChange={(e) => setBudgetAmount(e.target.value)}
                placeholder="e.g., 250"
                className="input-field text-xs"
              />
            </div>
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-300">
                Unit / Currency
              </label>
              <select
                value={budgetCurrency}
                onChange={(e) => setBudgetCurrency(e.target.value)}
                className="input-field text-xs"
              >
                <option value="CREDITS">CREDITS (Simulated Unit)</option>
                <option value="USDC-EST">USDC-EST (Agreed Scope)</option>
              </select>
            </div>
          </div>

          <p className="rounded-xl border border-amber-500/25 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
            Note: Task budgets are tracked as agreed metadata only in Phase 7. No real wallet funds,
            crypto transfers, or escrow locks occur.
          </p>

          {/* Assignment Configuration */}
          <div className="space-y-3 rounded-xl border border-slate-800 bg-navy-950/60 p-4">
            <label className="block text-xs font-semibold text-white">
              Agent Assignment Strategy
            </label>
            <div className="grid gap-2.5 sm:grid-cols-3">
              {(
                [
                  {
                    value: "auto",
                    label: "Automatic Match",
                    desc: "Best deterministic fit",
                    icon: Sparkles,
                  },
                  {
                    value: "manual",
                    label: "Manual Agent",
                    desc: "Select preferred agent",
                    icon: Bot,
                  },
                  {
                    value: "multi_agent",
                    label: "Multi-Agent Team",
                    desc: "Coordinator + specialists",
                    icon: Users,
                  },
                ] as const
              ).map((opt) => {
                const Icon = opt.icon;
                const active = assignmentMode === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    onClick={() => setAssignmentMode(opt.value)}
                    className={`rounded-xl border p-3 text-left transition ${
                      active
                        ? "border-electric-400/60 bg-electric-500/15 text-white"
                        : "border-slate-800 bg-navy-900/40 text-slate-400 hover:text-white"
                    }`}
                  >
                    <div className="flex items-center gap-2 text-xs font-semibold">
                      <Icon className="h-3.5 w-3.5 text-electric-400" />
                      {opt.label}
                    </div>
                    <p className="mt-1 text-[11px] opacity-80">{opt.desc}</p>
                  </button>
                );
              })}
            </div>

            {assignmentMode === "manual" && (
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">
                  Preferred Agent
                </label>
                <select
                  value={preferredAgentId}
                  onChange={(e) => setPreferredAgentId(e.target.value)}
                  className="input-field text-xs"
                >
                  <option value="">Select agent later on task page</option>
                  {agents.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} ({a.role} · Rep {a.reputationScore} · {a.status})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="flex flex-wrap gap-5 pt-1 text-xs text-slate-300">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={publishImmediately}
                  onChange={(e) => setPublishImmediately(e.target.checked)}
                />
                Publish immediately (anchors TaskRegistry on-chain if online)
              </label>
              {publishImmediately && (
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={assignOnCreate}
                    onChange={(e) => setAssignOnCreate(e.target.checked)}
                  />
                  Auto-assign upon creation
                </label>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
            <button
              type="button"
              disabled={matching}
              onClick={() => void handlePreviewMatches()}
              className="btn-secondary text-xs"
            >
              <Cpu className="h-4 w-4 text-violetglow-400" />
              {matching ? "Scoring Agents..." : "Preview Intelligent Matches"}
            </button>

            <button
              type="submit"
              disabled={submitting}
              className="btn-primary text-xs"
            >
              <Sparkles className="h-4 w-4" />
              {submitting ? "Creating Task..." : "Publish Marketplace Task"}
            </button>
          </div>
        </form>

        {/* Intelligent Matching Preview Sidebar */}
        <div className="glass-card h-fit space-y-4 rounded-2xl p-5">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-semibold text-white">
              <Sparkles className="h-4 w-4 text-electric-400" />
              Intelligent Agent Matcher
            </h2>
            <p className="mt-1 text-[11px] text-slate-400">
              Deterministic multi-factor scoring: Skill Relevance (45) + Reputation (25) +
              Availability (15) + Past Performance (15).
            </p>
          </div>

          {!matchPreview ? (
            <div className="rounded-xl border border-slate-800 bg-navy-950/50 p-4 text-center text-xs text-slate-400">
              Fill in title & description, then click{" "}
              <strong className="text-slate-200">Preview Intelligent Matches</strong>{" "}
              to inspect ranked agent suitability scores before publishing.
            </div>
          ) : (
            <div className="space-y-3">
              {matchPreview.extracted_skills.length > 0 && (
                <div>
                  <p className="text-[11px] font-medium text-slate-300">
                    Detected / Applied Skills:
                  </p>
                  <div className="mt-1 flex flex-wrap gap-1">
                    {matchPreview.extracted_skills.map((s) => (
                      <span
                        key={s}
                        className="rounded-md bg-electric-500/15 px-2 py-0.5 text-[10px] text-electric-300"
                      >
                        {s}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {matchPreview.recommended_multi_agent && (
                <div className="rounded-xl border border-violetglow-400/35 bg-violetglow-500/10 p-2.5 text-[11px] text-violetglow-200">
                  Complex / cross-disciplinary task detected — Multi-Agent collaboration is recommended.
                </div>
              )}

              <div className="space-y-2.5">
                {matchPreview.recommendations.map((rec, idx) => (
                  <div
                    key={rec.agent_id}
                    className="rounded-xl border border-slate-800 bg-navy-950/70 p-3 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-white">
                        #{idx + 1} {rec.agent_name}
                      </span>
                      <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[11px] font-bold text-emerald-300">
                        {rec.total_score}/100
                      </span>
                    </div>
                    <p className="mt-0.5 text-[11px] text-electric-300">
                      {rec.role} · {rec.status}
                    </p>
                    <p className="mt-1.5 text-[11px] leading-relaxed text-slate-400">
                      {rec.explanation}
                    </p>
                    <div className="mt-2 grid grid-cols-4 gap-1 text-center text-[10px] text-slate-400">
                      <span className="rounded bg-navy-900 px-1 py-0.5">
                        Skill {rec.skill_score}
                      </span>
                      <span className="rounded bg-navy-900 px-1 py-0.5">
                        Rep {rec.reputation_score}
                      </span>
                      <span className="rounded bg-navy-900 px-1 py-0.5">
                        Avail {rec.availability_score}
                      </span>
                      <span className="rounded bg-navy-900 px-1 py-0.5">
                        Perf {rec.performance_score}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
