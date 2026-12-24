import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { Loader2, Plus, RotateCcw, Sparkles, X } from "lucide-react";
import { useBlockMind } from "../context/BlockMindContext";
import { useToast } from "../context/ToastContext";
import { ApiError } from "../services/api";
import type { AgentRole, LLMProvider } from "../types/blockmind";
import { AuthRequiredState } from "../components/ui/AuthRequiredState";
import { DemoNoticeBanner } from "../components/ui/DemoNoticeBanner";
import { FormField } from "../components/ui/FormField";
import { LoadingState } from "../components/ui/LoadingState";

const PRESET_CAPABILITIES = [
  "Web Research",
  "Smart Contract Audit",
  "Python & FastAPI",
  "React & TypeScript",
  "Financial Modelling",
  "Task Delegation",
];

const MODEL_BY_PROVIDER: Record<LLMProvider, string[]> = {
  gemini: ["gemini-2.5-flash", "gemini-2.5-pro"],
  openai: ["gpt-4o", "gpt-4o-mini"],
};

interface FormErrors {
  name?: string;
  description?: string;
  capabilities?: string;
  systemPrompt?: string;
}

export function CreateAgentPage() {
  const navigate = useNavigate();
  const { createAgent, isAuthenticated, authLoading } = useBlockMind();
  const { showToast } = useToast();

  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [role, setRole] = useState<AgentRole>("Research");
  const [capInput, setCapInput] = useState("");
  const [capabilities, setCapabilities] = useState<string[]>(["Web Research"]);
  const [systemPrompt, setSystemPrompt] = useState("");
  const [llmProvider, setLlmProvider] = useState<LLMProvider>("gemini");
  const [llmModel, setLlmModel] = useState<string>("gemini-2.5-flash");
  const [errors, setErrors] = useState<FormErrors>({});
  const [submitting, setSubmitting] = useState(false);

  if (authLoading) return <LoadingState label="Restoring session..." />;
  if (!isAuthenticated) return <AuthRequiredState />;

  const addCapability = (value: string) => {
    const cleaned = value.trim();
    if (!cleaned || capabilities.includes(cleaned)) return;
    setCapabilities((prev) => [...prev, cleaned]);
    setCapInput("");
    setErrors((prev) => ({ ...prev, capabilities: undefined }));
  };

  const removeCapability = (value: string) => {
    setCapabilities((prev) => prev.filter((item) => item !== value));
  };

  const handleProviderChange = (provider: LLMProvider) => {
    setLlmProvider(provider);
    setLlmModel(MODEL_BY_PROVIDER[provider][0]);
  };

  const handleReset = () => {
    setName("");
    setDescription("");
    setRole("Research");
    setCapInput("");
    setCapabilities([]);
    setSystemPrompt("");
    setLlmProvider("gemini");
    setLlmModel("gemini-2.5-flash");
    setErrors({});
  };

  const validate = (): boolean => {
    const nextErrors: FormErrors = {};
    if (name.trim().length < 3) {
      nextErrors.name = "Agent name must be at least 3 characters.";
    }
    if (description.trim().length < 10) {
      nextErrors.description =
        "Provide a clear description of at least 10 characters.";
    }
    if (capabilities.length === 0) {
      nextErrors.capabilities = "Add at least one capability tag.";
    }
    if (systemPrompt.trim().length < 10) {
      nextErrors.systemPrompt =
        "System instructions must be at least 10 characters.";
    }
    setErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!validate()) return;

    setSubmitting(true);
    try {
      const created = await createAgent({
        name,
        description,
        role,
        capabilities,
        systemPrompt,
        llmProvider,
        llmModel,
      });

      showToast(
        `Agent "${created.name}" saved`,
        "Persisted in SQLite database.",
        "success"
      );
      navigate(`/agents/${created.id}`);
    } catch (err) {
      const msg =
        err instanceof ApiError || err instanceof Error
          ? err.message
          : "Failed to create agent";
      showToast("Creation failed", msg, "error");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-white">
          Create AI Agent
        </h1>
        <p className="mt-1 text-xs text-slate-400">
          Persist a new autonomous agent configuration in the FastAPI + SQLite
          backend.
        </p>
      </div>

      <DemoNoticeBanner
        title="Backend Persistence Active"
        message="Agents created here are stored in SQLite and scoped to your account. Live LLM runtime execution (Phase 4) and on-chain identity minting (Phase 6) activate in later phases."
      />

      <form
        onSubmit={(e) => void handleSubmit(e)}
        noValidate
        className="glass-card space-y-5 rounded-2xl p-6 sm:p-8"
      >
        <div className="grid gap-5 sm:grid-cols-2">
          <FormField
            label="Agent Name"
            htmlFor="agent-name"
            error={errors.name}
            required
          >
            <input
              id="agent-name"
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g., Atlas-Research-02"
              className="input-field"
            />
          </FormField>

          <FormField label="Agent Role" htmlFor="agent-role" required>
            <select
              id="agent-role"
              value={role}
              onChange={(e) => setRole(e.target.value as AgentRole)}
              className="input-field"
            >
              <option value="Research">Research</option>
              <option value="Coding">Coding</option>
              <option value="Security">Security</option>
              <option value="Financial">Financial</option>
              <option value="Coordinator">Coordinator</option>
            </select>
          </FormField>
        </div>

        <FormField
          label="Agent Description"
          htmlFor="agent-description"
          error={errors.description}
          required
        >
          <textarea
            id="agent-description"
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Describe what tasks this agent handles and its domain specialization..."
            className="input-field"
          />
        </FormField>

        <FormField
          label="Capabilities"
          htmlFor="agent-capability"
          error={errors.capabilities}
          hint="Press Enter or click Add. You can also click presets below."
          required
        >
          <div className="flex gap-2">
            <input
              id="agent-capability"
              type="text"
              value={capInput}
              onChange={(e) => setCapInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  addCapability(capInput);
                }
              }}
              placeholder="Add capability (e.g., Solidity Audit)"
              className="input-field"
            />
            <button
              type="button"
              onClick={() => addCapability(capInput)}
              className="btn-secondary shrink-0 px-3.5 text-xs"
            >
              <Plus className="h-4 w-4" />
              Add
            </button>
          </div>

          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {capabilities.map((cap) => (
              <span
                key={cap}
                className="inline-flex items-center gap-1.5 rounded-lg border border-electric-400/30 bg-electric-500/15 px-2.5 py-1 text-xs text-electric-400"
              >
                {cap}
                <button
                  type="button"
                  onClick={() => removeCapability(cap)}
                  aria-label={`Remove ${cap}`}
                  className="hover:text-white"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
          </div>

          <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
            <span className="text-[11px] text-slate-500">Presets:</span>
            {PRESET_CAPABILITIES.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => addCapability(preset)}
                className="rounded-md border border-slate-700/60 bg-navy-950/70 px-2 py-0.5 text-[11px] text-slate-400 hover:border-electric-400/40 hover:text-slate-200"
              >
                + {preset}
              </button>
            ))}
          </div>
        </FormField>

        <div className="grid gap-5 sm:grid-cols-2">
          <FormField label="LLM Provider" htmlFor="llm-provider" required>
            <select
              id="llm-provider"
              value={llmProvider}
              onChange={(e) =>
                handleProviderChange(e.target.value as LLMProvider)
              }
              className="input-field"
            >
              <option value="gemini">Google Gemini (Configured via API)</option>
              <option value="openai">OpenAI (Configured via API)</option>
            </select>
          </FormField>

          <FormField label="Model Selection" htmlFor="llm-model" required>
            <select
              id="llm-model"
              value={llmModel}
              onChange={(e) => setLlmModel(e.target.value)}
              className="input-field"
            >
              {MODEL_BY_PROVIDER[llmProvider].map((model) => (
                <option key={model} value={model}>
                  {model}
                </option>
              ))}
            </select>
          </FormField>
        </div>

        <FormField
          label="System Instructions"
          htmlFor="system-prompt"
          error={errors.systemPrompt}
          required
        >
          <textarea
            id="system-prompt"
            rows={4}
            value={systemPrompt}
            onChange={(e) => setSystemPrompt(e.target.value)}
            placeholder="Define persona, reasoning style, safety guardrails, and expected output structure..."
            className="input-field font-mono text-xs"
          />
        </FormField>

        <div className="flex flex-wrap items-center justify-end gap-3 border-t border-slate-800 pt-5">
          <button
            type="button"
            onClick={handleReset}
            disabled={submitting}
            className="btn-secondary text-xs"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reset
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="btn-primary text-xs"
          >
            {submitting ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Sparkles className="h-3.5 w-3.5" />
            )}
            {submitting ? "Saving..." : "Create Agent"}
          </button>
        </div>
      </form>
    </div>
  );
}
