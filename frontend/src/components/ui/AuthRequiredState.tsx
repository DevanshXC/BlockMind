import { Link } from "react-router-dom";
import { Lock } from "lucide-react";

export function AuthRequiredState({
  title = "Sign in to access your BlockMind workspace",
  description = "Agents, tasks, and reputation metrics are persisted per account in SQLite via JWT-authenticated FastAPI endpoints.",
}: {
  title?: string;
  description?: string;
}) {
  return (
    <div className="glass-card mx-auto flex max-w-lg flex-col items-center rounded-2xl p-8 text-center">
      <div className="flex h-12 w-12 items-center justify-center rounded-2xl border border-electric-400/30 bg-electric-500/10 text-electric-400">
        <Lock className="h-6 w-6" />
      </div>
      <h2 className="mt-4 text-lg font-semibold text-white">{title}</h2>
      <p className="mt-2 text-xs leading-relaxed text-slate-400">
        {description}
      </p>
      <div className="mt-6 flex gap-3">
        <Link to="/auth" className="btn-primary text-xs">
          Sign In / Register
        </Link>
        <Link to="/" className="btn-secondary text-xs">
          Back to Landing
        </Link>
      </div>
    </div>
  );
}
