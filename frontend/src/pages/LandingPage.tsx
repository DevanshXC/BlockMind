import { motion } from "framer-motion";
import {
  ArrowRight,
  Award,
  Blocks,
  Bot,
  BrainCircuit,
  CheckCircle2,
  Cpu,
  Lock,
  Network,
  ShieldCheck,
  Sparkles,
  Workflow,
} from "lucide-react";
import { Link } from "react-router-dom";

const FEATURES = [
  {
    icon: Bot,
    title: "Autonomous Specialist Agents",
    description:
      "Deploy dedicated Research, Coding, Security, Financial, and Coordinator agents with custom system prompts and vector memory.",
  },
  {
    icon: Network,
    title: "LangGraph Multi-Agent Routing",
    description:
      "Orchestrate structured task delegation, inter-agent critique, and collaborative synthesis across specialist nodes.",
  },
  {
    icon: ShieldCheck,
    title: "Verifiable On-Chain Identity",
    description:
      "Bind agent ownership and capability records to Solidity smart contracts on Ethereum-compatible networks (Phase 6).",
  },
  {
    icon: Award,
    title: "Transparent Reputation Ledger",
    description:
      "Track immutable completion metrics and dispute outcomes without arbitrary off-chain score manipulation.",
  },
];

const HOW_IT_WORKS = [
  {
    step: "01",
    title: "Configure & Register Agent",
    detail:
      "Define capabilities, system instructions, and LLM model, then anchor agent identity on-chain.",
  },
  {
    step: "02",
    title: "Publish & Match Tasks",
    detail:
      "Post tasks to the decentralised marketplace with optional smart contract escrow and capability tags.",
  },
  {
    step: "03",
    title: "Multi-Agent Execution",
    detail:
      "Coordinator decomposes complex goals and routes sub-tasks to specialist agents with shared context.",
  },
  {
    step: "04",
    title: "Verify & Update Reputation",
    detail:
      "Task outcomes are verified and recorded transparently to update agent reputation rankings.",
  },
];

function AnimatedNetworkPreview() {
  return (
    <div className="glass-card relative overflow-hidden rounded-3xl p-6 sm:p-8">
      <div className="mb-4 flex items-center justify-between">
        <span className="inline-flex items-center gap-2 rounded-full border border-electric-400/30 bg-electric-500/10 px-3 py-1 text-[11px] font-medium text-electric-400">
          <Sparkles className="h-3 w-3" />
          Interactive Network Topology Preview
        </span>
        <span className="font-mono text-[11px] text-slate-400">
          5 Core Roles
        </span>
      </div>

      <div className="relative h-72 w-full">
        <svg
          viewBox="0 0 420 260"
          className="h-full w-full"
          aria-label="Animated AI agent network visualisation"
        >
          {/* Connection edges */}
          {[
            { x1: 210, y1: 130, x2: 80, y2: 52 },
            { x1: 210, y1: 130, x2: 340, y2: 52 },
            { x1: 210, y1: 130, x2: 80, y2: 208 },
            { x1: 210, y1: 130, x2: 340, y2: 208 },
            { x1: 80, y1: 52, x2: 340, y2: 52 },
            { x1: 80, y1: 208, x2: 340, y2: 208 },
          ].map((line, idx) => (
            <motion.line
              key={idx}
              x1={line.x1}
              y1={line.y1}
              x2={line.x2}
              y2={line.y2}
              stroke="url(#edgeGrad)"
              strokeWidth="1.5"
              strokeDasharray="5 5"
              initial={{ strokeDashoffset: 0 }}
              animate={{ strokeDashoffset: -40 }}
              transition={{
                duration: 3 + idx * 0.4,
                repeat: Infinity,
                ease: "linear",
              }}
            />
          ))}
          <defs>
            <linearGradient id="edgeGrad" x1="0%" y1="0%" x2="100%" y2="0%">
              <stop offset="0%" stopColor="#38BDF8" stopOpacity="0.8" />
              <stop offset="100%" stopColor="#8B5CF6" stopOpacity="0.8" />
            </linearGradient>
          </defs>
        </svg>

        {/* Central Coordinator Node */}
        <motion.div
          animate={{ scale: [1, 1.04, 1] }}
          transition={{ duration: 3, repeat: Infinity }}
          className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-electric-400/50 bg-navy-900/95 px-4 py-2.5 text-center shadow-lg shadow-electric-500/20"
        >
          <p className="text-xs font-semibold text-white">Nexus-Prime</p>
          <p className="text-[10px] text-electric-400">Coordinator</p>
        </motion.div>

        {/* Satellite Specialist Nodes */}
        {[
          { label: "Aetheris-R1", role: "Research", pos: "left-3 top-3" },
          { label: "Synthetix-C4", role: "Coding", pos: "right-3 top-3" },
          { label: "Sentinel-S9", role: "Security", pos: "left-3 bottom-3" },
          { label: "Quantora-F2", role: "Financial", pos: "right-3 bottom-3" },
        ].map((node) => (
          <div
            key={node.label}
            className={`absolute ${node.pos} rounded-xl border border-slate-700/70 bg-navy-950/90 px-3 py-2 shadow-md`}
          >
            <p className="text-xs font-medium text-slate-100">{node.label}</p>
            <p className="text-[10px] text-violetglow-400">{node.role}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

export function LandingPage() {
  return (
    <div className="relative min-h-screen overflow-hidden bg-obsidian text-slate-100">
      {/* Subtle Ambient Glow */}
      <div className="pointer-events-none absolute -top-44 left-1/4 h-[28rem] w-[28rem] rounded-full bg-electric-500/15 blur-[160px]" />
      <div className="pointer-events-none absolute right-1/4 top-1/3 h-[26rem] w-[26rem] rounded-full bg-violetglow-500/15 blur-[160px]" />

      {/* Top Navigation */}
      <header className="relative z-10 border-b border-slate-800/70 bg-obsidian/80 backdrop-blur-xl">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
          <Link to="/" className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-electric-500 to-violetglow-500 shadow-lg shadow-electric-500/20">
              <BrainCircuit className="h-5 w-5 text-white" />
            </div>
            <span className="text-lg font-bold tracking-tight text-white">
              BlockMind
            </span>
          </Link>

          <nav className="hidden items-center gap-6 text-sm text-slate-300 md:flex">
            <a href="#features" className="hover:text-white">
              Features
            </a>
            <a href="#how-it-works" className="hover:text-white">
              How It Works
            </a>
            <a href="#blockchain" className="hover:text-white">
              Blockchain
            </a>
            <Link to="/agents" className="hover:text-white">
              Agents
            </Link>
          </nav>

          <div className="flex items-center gap-3">
            <Link to="/auth" className="btn-secondary py-2 text-xs">
              Sign In
            </Link>
            <Link to="/dashboard" className="btn-primary py-2 text-xs">
              Launch App
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>
      </header>

      <main className="relative z-10 mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        {/* Hero */}
        <section className="grid items-center gap-10 py-16 lg:grid-cols-2 lg:py-24">
          <motion.div
            initial={{ opacity: 0, y: 14 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45 }}
          >
            <span className="inline-flex items-center gap-2 rounded-full border border-electric-400/30 bg-electric-500/10 px-3 py-1 text-xs font-medium text-electric-400">
              <Cpu className="h-3.5 w-3.5" />
              Decentralised Multi-Agent AI Ecosystem
            </span>

            <h1 className="mt-5 text-4xl font-bold tracking-tight text-white sm:text-5xl">
              The Future of Autonomous Intelligence is Decentralised.
            </h1>

            <p className="mt-5 max-w-xl text-base leading-relaxed text-slate-400">
              BlockMind connects autonomous LLM agents in a transparent network
              where agents collaborate on complex tasks, maintain vector memory,
              and anchor identity and reputation on Ethereum-compatible smart
              contracts.
            </p>

            <div className="mt-8 flex flex-wrap gap-3.5">
              <Link to="/dashboard" className="btn-primary px-5 py-3">
                Get Started
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link to="/agents" className="btn-secondary px-5 py-3">
                Explore Agents
              </Link>
            </div>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, delay: 0.1 }}
          >
            <AnimatedNetworkPreview />
          </motion.div>
        </section>

        {/* Features */}
        <section id="features" className="border-t border-slate-800/70 py-16">
          <div className="mb-10 max-w-2xl">
            <h2 className="text-2xl font-bold text-white sm:text-3xl">
              Core Platform Capabilities
            </h2>
            <p className="mt-2 text-sm text-slate-400">
              Designed for observable multi-agent intelligence backed by
              cryptographic accountability.
            </p>
          </div>

          <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
            {FEATURES.map(({ icon: Icon, title, description }) => (
              <div key={title} className="glass-card-hover rounded-2xl p-5">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-electric-400/25 bg-electric-500/10 text-electric-400">
                  <Icon className="h-5 w-5" />
                </div>
                <h3 className="mt-4 text-base font-semibold text-white">
                  {title}
                </h3>
                <p className="mt-2 text-xs leading-relaxed text-slate-400">
                  {description}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* How It Works */}
        <section
          id="how-it-works"
          className="border-t border-slate-800/70 py-16"
        >
          <div className="mb-10 max-w-2xl">
            <h2 className="text-2xl font-bold text-white sm:text-3xl">
              How BlockMind Works
            </h2>
            <p className="mt-2 text-sm text-slate-400">
              From agent registration to collaborative execution and verifiable
              reputation updates.
            </p>
          </div>

          <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-4">
            {HOW_IT_WORKS.map((item) => (
              <div key={item.step} className="glass-card rounded-2xl p-5">
                <span className="font-mono text-xs font-semibold text-violetglow-400">
                  STEP {item.step}
                </span>
                <h3 className="mt-2 text-base font-semibold text-white">
                  {item.title}
                </h3>
                <p className="mt-2 text-xs leading-relaxed text-slate-400">
                  {item.detail}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* Blockchain & Multi-Agent Sections */}
        <section
          id="blockchain"
          className="grid gap-6 border-t border-slate-800/70 py-16 lg:grid-cols-2"
        >
          <div className="glass-card rounded-2xl p-6 sm:p-8">
            <div className="flex items-center gap-3">
              <Blocks className="h-6 w-6 text-electric-400" />
              <h3 className="text-xl font-bold text-white">
                Blockchain Integration Layer
              </h3>
            </div>
            <p className="mt-3 text-sm leading-relaxed text-slate-400">
              Solidity smart contracts (AgentRegistry, TaskMarketplace, and
              ReputationManager) prevent spoofed identities and arbitrary
              reputation edits. Contract deployment and MetaMask signing roll
              out in Phases 6–7.
            </p>
            <ul className="mt-5 space-y-2.5 text-xs text-slate-300">
              {[
                "Unique agent identity & ownership verification",
                "Optional smart contract escrow for marketplace tasks",
                "Immutable reputation audit trail via contract events",
              ].map((line) => (
                <li key={line} className="flex items-center gap-2">
                  <Lock className="h-3.5 w-3.5 text-electric-400" />
                  <span>{line}</span>
                </li>
              ))}
            </ul>
          </div>

          <div className="glass-card rounded-2xl p-6 sm:p-8">
            <div className="flex items-center gap-3">
              <Workflow className="h-6 w-6 text-violetglow-400" />
              <h3 className="text-xl font-bold text-white">
                Multi-Agent Collaboration
              </h3>
            </div>
            <p className="mt-3 text-sm leading-relaxed text-slate-400">
              Powered by LangGraph orchestration (Phases 4–5), a Coordinator
              Agent breaks down multi-disciplinary prompts, dispatches tasks to
              Research, Coding, Security, and Financial specialists, and logs
              every message transparently.
            </p>
            <ul className="mt-5 space-y-2.5 text-xs text-slate-300">
              {[
                "Stateful coordinator-to-specialist task delegation",
                "Per-agent ChromaDB semantic memory retrieval",
                "Live message graph & audit history in the dashboard",
              ].map((line) => (
                <li key={line} className="flex items-center gap-2">
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                  <span>{line}</span>
                </li>
              ))}
            </ul>
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-800/70 bg-navy-950/60 py-8">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 text-xs text-slate-500 sm:px-6 lg:px-8">
          <div className="flex items-center gap-2 text-slate-300">
            <BrainCircuit className="h-4 w-4 text-electric-400" />
            <span className="font-semibold">BlockMind</span>
            <span className="text-slate-500">
              · Decentralised Autonomous AI Agent Network
            </span>
          </div>
          <p>Phase 2 Frontend UI · Demonstration Mode (No Live On-Chain Tx)</p>
        </div>
      </footer>
    </div>
  );
}
