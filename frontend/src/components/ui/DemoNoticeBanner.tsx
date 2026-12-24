import { Info } from "lucide-react";

export function DemoNoticeBanner({
  title = "Phase 2 Demonstration Mode",
  message,
}: {
  title?: string;
  message: string;
}) {
  return (
    <div className="flex items-start gap-3 rounded-xl border border-electric-400/25 bg-electric-500/10 px-4 py-3 text-xs text-slate-200">
      <Info className="mt-0.5 h-4 w-4 shrink-0 text-electric-400" />
      <div>
        <span className="font-semibold text-electric-400">{title}: </span>
        <span className="text-slate-300">{message}</span>
      </div>
    </div>
  );
}
