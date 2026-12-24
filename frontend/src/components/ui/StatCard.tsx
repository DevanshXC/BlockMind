import type { LucideIcon } from "lucide-react";

interface StatCardProps {
  label: string;
  value: string | number;
  subtext?: string;
  icon: LucideIcon;
  accent?: "blue" | "violet" | "emerald" | "amber";
}

const ACCENT_CLASSES = {
  blue: "text-electric-400 bg-electric-500/10 border-electric-400/20",
  violet: "text-violetglow-400 bg-violetglow-500/10 border-violetglow-400/20",
  emerald: "text-emerald-400 bg-emerald-500/10 border-emerald-400/20",
  amber: "text-amber-400 bg-amber-500/10 border-amber-400/20",
};

export function StatCard({
  label,
  value,
  subtext,
  icon: Icon,
  accent = "blue",
}: StatCardProps) {
  return (
    <div className="glass-card rounded-2xl p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-slate-400">
            {label}
          </p>
          <p className="mt-2 text-2xl font-bold tracking-tight text-white">
            {value}
          </p>
          {subtext && <p className="mt-1 text-xs text-slate-400">{subtext}</p>}
        </div>
        <div
          className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border ${ACCENT_CLASSES[accent]}`}
        >
          <Icon className="h-5 w-5" />
        </div>
      </div>
    </div>
  );
}
