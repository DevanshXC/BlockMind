import type { ReactNode } from "react";

interface ChartCardProps {
  title: string;
  subtitle?: string;
  badge?: string;
  children: ReactNode;
}

export function ChartCard({ title, subtitle, badge, children }: ChartCardProps) {
  return (
    <div className="glass-card rounded-2xl p-5">
      <div className="mb-4 flex items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-white">{title}</h3>
          {subtitle && (
            <p className="mt-0.5 text-xs text-slate-400">{subtitle}</p>
          )}
        </div>
        {badge && (
          <span className="rounded-full border border-slate-700/60 bg-navy-950/70 px-2.5 py-0.5 text-[11px] text-slate-400">
            {badge}
          </span>
        )}
      </div>
      <div className="h-64 w-full">{children}</div>
    </div>
  );
}
