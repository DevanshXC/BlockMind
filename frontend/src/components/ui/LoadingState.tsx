import { Loader2 } from "lucide-react";

export function LoadingState({
  label = "Loading BlockMind data...",
}: {
  label?: string;
}) {
  return (
    <div className="glass-card flex flex-col items-center justify-center rounded-2xl p-12 text-center">
      <Loader2 className="h-7 w-7 animate-spin text-electric-400" />
      <p className="mt-3 text-sm text-slate-300">{label}</p>
    </div>
  );
}
