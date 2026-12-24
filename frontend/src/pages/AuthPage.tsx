import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowLeft, BrainCircuit, Loader2, Shield } from "lucide-react";
import { useBlockMind } from "../context/BlockMindContext";
import { useToast } from "../context/ToastContext";
import { ApiError } from "../services/api";
import { FormField } from "../components/ui/FormField";

export function AuthPage() {
  const navigate = useNavigate();
  const { login, register } = useBlockMind();
  const { showToast } = useToast();

  const [mode, setMode] = useState<"login" | "register">("login");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (mode === "register" && username.trim().length < 3) {
      setError("Username must be at least 3 characters.");
      return;
    }
    if (!email.includes("@") || password.length < 8) {
      setError(
        "Enter a valid email address and a password of at least 8 characters."
      );
      return;
    }

    setError(null);
    setSubmitting(true);
    try {
      if (mode === "register") {
        await register(username.trim(), email.trim(), password);
        showToast(
          "Account registered",
          "Authenticated with JWT session.",
          "success"
        );
      } else {
        await login(email.trim(), password);
        showToast("Signed in", "Loaded your persistent workspace.", "success");
      }
      navigate("/dashboard");
    } catch (err) {
      const msg =
        err instanceof ApiError || err instanceof Error
          ? err.message
          : "Authentication failed";
      setError(msg);
      showToast("Authentication failed", msg, "error");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-obsidian px-4 py-12">
      <div className="w-full max-w-md space-y-6">
        <div className="flex items-center justify-between">
          <Link
            to="/"
            className="inline-flex items-center gap-2 text-xs font-medium text-slate-400 hover:text-white"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Landing
          </Link>
          <div className="flex items-center gap-2">
            <BrainCircuit className="h-5 w-5 text-electric-400" />
            <span className="text-sm font-bold text-white">BlockMind</span>
          </div>
        </div>

        <div className="glass-card rounded-2xl p-6 sm:p-8">
          <h1 className="text-lg font-bold text-white">
            {mode === "login"
              ? "Sign In to BlockMind"
              : "Create Your BlockMind Account"}
          </h1>
          <p className="mt-1 text-xs text-slate-400">
            JWT-authenticated FastAPI + SQLite workspace
          </p>

          <div className="my-6 flex rounded-xl border border-slate-800 bg-navy-950 p-1">
            <button
              type="button"
              onClick={() => {
                setMode("login");
                setError(null);
              }}
              className={`flex-1 rounded-lg py-2 text-xs font-medium transition ${
                mode === "login"
                  ? "bg-electric-500/20 text-electric-400"
                  : "text-slate-400 hover:text-white"
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setMode("register");
                setError(null);
              }}
              className={`flex-1 rounded-lg py-2 text-xs font-medium transition ${
                mode === "register"
                  ? "bg-electric-500/20 text-electric-400"
                  : "text-slate-400 hover:text-white"
              }`}
            >
              Register
            </button>
          </div>

          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
            {mode === "register" && (
              <FormField label="Username" htmlFor="auth-username" required>
                <input
                  id="auth-username"
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="e.g., alice_architect"
                  className="input-field"
                  required
                />
              </FormField>
            )}

            <FormField label="Email Address" htmlFor="auth-email" required>
              <input
                id="auth-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="input-field"
                required
              />
            </FormField>

            <FormField
              label="Password"
              htmlFor="auth-password"
              hint="Minimum 8 characters"
              error={error ?? undefined}
              required
            >
              <input
                id="auth-password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="input-field"
                required
              />
            </FormField>

            <button
              type="submit"
              disabled={submitting}
              className="btn-primary w-full py-2.5"
            >
              {submitting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Shield className="h-4 w-4" />
              )}
              {submitting
                ? "Authenticating..."
                : mode === "login"
                ? "Sign In"
                : "Create Account"}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
