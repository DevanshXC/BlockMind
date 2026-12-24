import {
  Bot,
  Code2,
  LineChart,
  Network,
  Search,
  ShieldCheck,
} from "lucide-react";

const ROLE_STYLES: Record<
  string,
  { bg: string; iconColor: string; ring: string }
> = {
  Research: {
    bg: "from-sky-500/20 to-blue-600/20",
    iconColor: "text-electric-400",
    ring: "border-electric-400/30",
  },
  Coding: {
    bg: "from-violet-500/20 to-indigo-600/20",
    iconColor: "text-violetglow-400",
    ring: "border-violetglow-400/30",
  },
  Security: {
    bg: "from-emerald-500/20 to-teal-600/20",
    iconColor: "text-emerald-400",
    ring: "border-emerald-400/30",
  },
  Financial: {
    bg: "from-amber-500/20 to-orange-600/20",
    iconColor: "text-amber-400",
    ring: "border-amber-400/30",
  },
  Coordinator: {
    bg: "from-electric-500/25 to-violetglow-500/25",
    iconColor: "text-white",
    ring: "border-electric-400/40",
  },
};

export function AgentAvatar({
  role,
  size = "md",
}: {
  role: string;
  size?: "sm" | "md" | "lg";
}) {
  const style = ROLE_STYLES[role] ?? ROLE_STYLES.Coordinator;
  const sizeClass =
    size === "lg"
      ? "h-14 w-14 rounded-2xl"
      : size === "sm"
      ? "h-8 w-8 rounded-lg"
      : "h-11 w-11 rounded-xl";
  const iconClass =
    size === "lg" ? "h-7 w-7" : size === "sm" ? "h-4 w-4" : "h-5 w-5";

  const Icon =
    role === "Research"
      ? Search
      : role === "Coding"
      ? Code2
      : role === "Security"
      ? ShieldCheck
      : role === "Financial"
      ? LineChart
      : role === "Coordinator"
      ? Network
      : Bot;

  return (
    <div
      className={`flex shrink-0 items-center justify-center border bg-gradient-to-br ${style.bg} ${style.ring} ${sizeClass}`}
    >
      <Icon className={`${iconClass} ${style.iconColor}`} />
    </div>
  );
}
