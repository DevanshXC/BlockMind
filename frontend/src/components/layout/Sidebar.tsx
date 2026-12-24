import { NavLink, Link } from "react-router-dom";
import {
  Award,
  Blocks,
  Bot,
  BrainCircuit,
  Briefcase,
  ChevronLeft,
  ChevronRight,
  LayoutDashboard,
  Network,
  PlusCircle,
  Store,
  Workflow,
  X,
} from "lucide-react";

const NAV_ITEMS = [
  { to: "/dashboard", label: "Overview", icon: LayoutDashboard },
  { to: "/marketplace", label: "Marketplace Hub", icon: Store },
  { to: "/orchestration", label: "Multi-Agent Studio", icon: Workflow },
  { to: "/agents", label: "AI Agents", icon: Bot },
  { to: "/agents/create", label: "Create Agent", icon: PlusCircle },
  { to: "/tasks", label: "My Tasks", icon: Briefcase },
  { to: "/network", label: "Agent Network", icon: Network },
  { to: "/explorer", label: "Blockchain Explorer", icon: Blocks },
  { to: "/reputation", label: "Reputation", icon: Award },
];

interface SidebarProps {
  collapsed: boolean;
  onToggleCollapse: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export function Sidebar({
  collapsed,
  onToggleCollapse,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const navContent = (isMobile: boolean) => (
    <div className="flex h-full flex-col justify-between">
      <div>
        <div className="flex h-16 items-center justify-between border-b border-slate-800/80 px-4">
          <Link
            to="/"
            onClick={isMobile ? onCloseMobile : undefined}
            className="flex items-center gap-3 overflow-hidden"
          >
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-electric-500 to-violetglow-500 shadow-lg shadow-electric-500/25">
              <BrainCircuit className="h-5 w-5 text-white" />
            </div>
            {(!collapsed || isMobile) && (
              <div className="truncate">
                <p className="text-sm font-bold tracking-tight text-white">
                  BlockMind
                </p>
                <p className="text-[10px] font-medium uppercase tracking-wider text-electric-400">
                  Phase 5 Multi-Agent
                </p>
              </div>
            )}
          </Link>

          {isMobile ? (
            <button
              type="button"
              onClick={onCloseMobile}
              aria-label="Close navigation menu"
              className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          ) : (
            <button
              type="button"
              onClick={onToggleCollapse}
              aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
              className="hidden rounded-lg p-1.5 text-slate-400 transition hover:bg-white/10 hover:text-white lg:inline-flex"
            >
              {collapsed ? (
                <ChevronRight className="h-4 w-4" />
              ) : (
                <ChevronLeft className="h-4 w-4" />
              )}
            </button>
          )}
        </div>

        <nav className="mt-4 space-y-1 px-3" aria-label="Primary navigation">
          {NAV_ITEMS.map(({ to, label, icon: Icon }) => (
            <NavLink
              key={to}
              to={to}
              end={to === "/agents"}
              onClick={isMobile ? onCloseMobile : undefined}
              title={collapsed && !isMobile ? label : undefined}
              className={({ isActive }) =>
                `flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition ${
                  isActive
                    ? "border border-electric-400/30 bg-electric-500/15 text-white shadow-sm"
                    : "border border-transparent text-slate-400 hover:bg-white/5 hover:text-slate-100"
                } ${collapsed && !isMobile ? "justify-center px-2" : ""}`
              }
            >
              <Icon className="h-4 w-4 shrink-0 text-electric-400" />
              {(!collapsed || isMobile) && <span className="truncate">{label}</span>}
            </NavLink>
          ))}
        </nav>
      </div>

      {(!collapsed || isMobile) && (
        <div className="m-3 rounded-xl border border-slate-800/80 bg-navy-950/70 p-3.5 text-xs">
          <p className="font-semibold text-slate-200">Connected Backend</p>
          <p className="mt-1 leading-relaxed text-slate-400">
            FastAPI + SQLite persistence active. LLM orchestration &amp; Hardhat
            contracts arrive in Phases 4–7.
          </p>
        </div>
      )}
    </div>
  );

  return (
    <>
      {/* Desktop Sidebar */}
      <aside
        className={`hidden shrink-0 border-r border-slate-800/80 bg-navy-950/90 backdrop-blur-xl transition-all duration-200 lg:block ${
          collapsed ? "w-20" : "w-64"
        }`}
      >
        <div className="sticky top-0 h-screen">{navContent(false)}</div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden">
          <div
            onClick={onCloseMobile}
            className="fixed inset-0 bg-black/70 backdrop-blur-sm"
          />
          <aside className="relative z-10 h-full w-72 border-r border-slate-800 bg-navy-950">
            {navContent(true)}
          </aside>
        </div>
      )}
    </>
  );
}
