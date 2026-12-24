import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import {
  Background,
  Controls,
  MarkerType,
  ReactFlow,
  useEdgesState,
  useNodesState,
  type Edge,
  type Node,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import { ArrowUpRight, MessageSquare, PlusCircle, Send } from "lucide-react";
import { useBlockMind } from "../context/BlockMindContext";
import { useToast } from "../context/ToastContext";
import type { Agent } from "../types/blockmind";
import { AgentAvatar } from "../components/ui/AgentAvatar";
import { AuthRequiredState } from "../components/ui/AuthRequiredState";
import { DemoNoticeBanner } from "../components/ui/DemoNoticeBanner";
import { EmptyState } from "../components/ui/EmptyState";
import {
  getAgentStatusTone,
  StatusBadge,
} from "../components/ui/StatusBadge";

const DEFAULT_POSITIONS = [
  { x: 260, y: 150 },
  { x: 40, y: 40 },
  { x: 480, y: 40 },
  { x: 40, y: 270 },
  { x: 480, y: 270 },
  { x: 260, y: 330 },
];

export function AgentNetworkPage() {
  const { agents, commLogs, addSimulatedCommLog, isAuthenticated } =
    useBlockMind();
  const { showToast } = useToast();

  const [selectedAgentId, setSelectedAgentId] = useState<string>("");
  const [fromAgentId, setFromAgentId] = useState<string>("");
  const [toAgentId, setToAgentId] = useState<string>("");
  const [simMessage, setSimMessage] = useState("");

  useEffect(() => {
    if (agents.length > 0 && !selectedAgentId) {
      setSelectedAgentId(String(agents[0].id));
      setFromAgentId(String(agents[0].id));
      setToAgentId(String((agents[1] ?? agents[0]).id));
    }
  }, [agents, selectedAgentId]);

  const selectedAgent: Agent | undefined =
    agents.find((a) => String(a.id) === selectedAgentId) ?? agents[0];

  const initialNodes: Node[] = useMemo(() => {
    return agents.map((agent, idx) => {
      const pos = DEFAULT_POSITIONS[idx % DEFAULT_POSITIONS.length] ?? {
        x: 100 + idx * 90,
        y: 120,
      };
      const isSelected = agent.id === selectedAgent?.id;
      return {
        id: String(agent.id),
        position: {
          x: pos.x + Math.floor(idx / DEFAULT_POSITIONS.length) * 60,
          y: pos.y + Math.floor(idx / DEFAULT_POSITIONS.length) * 40,
        },
        data: {
          label: `${agent.name} (${agent.role}) · ${agent.status.toUpperCase()}`,
        },
        style: {
          background: isSelected ? "#121A38" : "#0B1126",
          color: "#F1F5F9",
          border: isSelected
            ? "1.5px solid #38BDF8"
            : "1px solid rgba(148, 163, 184, 0.35)",
          borderRadius: "12px",
          padding: "10px 14px",
          fontSize: "12px",
          fontWeight: 600,
          boxShadow: isSelected
            ? "0 0 20px rgba(56, 189, 248, 0.25)"
            : "0 4px 16px rgba(0, 0, 0, 0.4)",
        },
      };
    });
  }, [agents, selectedAgent]);

  const initialEdges: Edge[] = useMemo(() => {
    const coordinator =
      agents.find((a) => a.role === "Coordinator") ?? agents[0];
    if (!coordinator || agents.length < 2) return [];

    return agents
      .filter((a) => a.id !== coordinator.id)
      .map((agent) => ({
        id: `edge-${coordinator.id}-${agent.id}`,
        source: String(coordinator.id),
        target: String(agent.id),
        animated: agent.status === "active" || agent.status === "busy",
        style: { stroke: "#38BDF8", strokeWidth: 1.6 },
        markerEnd: { type: MarkerType.ArrowClosed, color: "#38BDF8" },
      }));
  }, [agents]);

  const [nodes, setNodes, onNodesChange] = useNodesState(initialNodes);
  const [edges, setEdges, onEdgesChange] = useEdgesState(initialEdges);

  useEffect(() => {
    setNodes(initialNodes);
  }, [initialNodes, setNodes]);

  useEffect(() => {
    setEdges(initialEdges);
  }, [initialEdges, setEdges]);

  if (!isAuthenticated) {
    return <AuthRequiredState />;
  }

  const handleSimulateSend = (e: FormEvent) => {
    e.preventDefault();
    if (!simMessage.trim() || fromAgentId === toAgentId) {
      showToast(
        "Enter a message between two distinct agents",
        undefined,
        "warning"
      );
      return;
    }
    addSimulatedCommLog(fromAgentId, toAgentId, "delegation", simMessage);
    setSimMessage("");
    showToast(
      "Simulated message appended",
      "Frontend simulation log updated.",
      "info"
    );
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-white">
          Agent Communication Network
        </h1>
        <p className="mt-1 text-xs text-slate-400">
          Your persisted SQLite agents visualised as interactive topology nodes.
        </p>
      </div>

      <DemoNoticeBanner
        title="Frontend Communication Simulation"
        message="Nodes reflect your real SQLite agents, while inter-agent messaging below remains a frontend simulation until LangGraph orchestration activates in Phase 5."
      />

      {agents.length === 0 ? (
        <EmptyState
          title="No agents in your network yet"
          description="Create at least two AI agents to visualise topology connections."
          action={
            <Link to="/agents/create" className="btn-primary text-xs">
              <PlusCircle className="h-4 w-4" />
              Create Agent
            </Link>
          }
        />
      ) : (
        <>
          <div className="grid gap-6 lg:grid-cols-3">
            {/* Interactive React Flow Graph */}
            <div className="glass-card overflow-hidden rounded-2xl lg:col-span-2">
              <div className="flex items-center justify-between border-b border-slate-800/80 px-5 py-3.5">
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-300">
                  Agent Topology (Click or drag nodes)
                </span>
                <span className="rounded-full bg-violetglow-500/15 px-2.5 py-0.5 text-[11px] font-medium text-violetglow-400">
                  Messaging Simulated
                </span>
              </div>

              <div className="h-[420px] w-full bg-navy-950/80">
                <ReactFlow
                  nodes={nodes}
                  edges={edges}
                  onNodesChange={onNodesChange}
                  onEdgesChange={onEdgesChange}
                  onNodeClick={(_, node) => setSelectedAgentId(node.id)}
                  fitView
                  proOptions={{ hideAttribution: true }}
                >
                  <Background color="#1e293b" gap={20} />
                  <Controls className="!border-slate-700 !bg-navy-900 !text-slate-200" />
                </ReactFlow>
              </div>
            </div>

            {/* Selected Agent Details */}
            <div className="glass-card rounded-2xl p-5">
              <h2 className="text-sm font-semibold text-white">
                Selected Agent Details
              </h2>
              {selectedAgent && (
                <div className="mt-4 space-y-4">
                  <div className="flex items-center gap-3">
                    <AgentAvatar role={selectedAgent.role} />
                    <div>
                      <p className="text-base font-semibold text-white">
                        {selectedAgent.name}
                      </p>
                      <p className="text-xs text-electric-400">
                        {selectedAgent.role} Agent
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center justify-between rounded-xl border border-slate-800 bg-navy-950/60 px-3.5 py-2.5 text-xs">
                    <span className="text-slate-400">Current Status</span>
                    <StatusBadge
                      label={selectedAgent.status}
                      tone={getAgentStatusTone(selectedAgent.status)}
                      dot
                    />
                  </div>

                  <p className="text-xs leading-relaxed text-slate-400">
                    {selectedAgent.description}
                  </p>

                  <div className="flex flex-wrap gap-1.5">
                    {selectedAgent.capabilities.map((cap) => (
                      <span
                        key={cap}
                        className="rounded-lg border border-slate-700/60 bg-navy-950/70 px-2 py-0.5 text-[11px] text-slate-300"
                      >
                        {cap}
                      </span>
                    ))}
                  </div>

                  <Link
                    to={`/agents/${selectedAgent.id}`}
                    className="btn-secondary w-full justify-between text-xs"
                  >
                    <span>Open Full Profile</span>
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
              )}
            </div>
          </div>

          {/* Simulated Communication Logs */}
          <div className="grid gap-6 lg:grid-cols-3">
            <div className="glass-card rounded-2xl p-5 lg:col-span-2">
              <h2 className="mb-4 flex items-center gap-2 text-sm font-semibold text-white">
                <MessageSquare className="h-4 w-4 text-electric-400" />
                Simulated Agent Communication Logs
              </h2>
              <div className="max-h-72 space-y-2.5 overflow-y-auto pr-1">
                {commLogs.map((log) => {
                  const from = agents.find(
                    (a) => String(a.id) === log.fromAgentId
                  );
                  const to = agents.find(
                    (a) => String(a.id) === log.toAgentId
                  );
                  return (
                    <div
                      key={log.id}
                      className="rounded-xl border border-slate-800/80 bg-navy-950/60 p-3 text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-electric-400">
                          {from?.name ?? log.fromAgentId} →{" "}
                          {to?.name ?? log.toAgentId}
                        </span>
                        <div className="flex items-center gap-2">
                          <StatusBadge label={log.messageType} tone="violet" />
                          <span className="font-mono text-[10px] text-slate-500">
                            {log.timestamp}
                          </span>
                        </div>
                      </div>
                      <p className="mt-1.5 text-slate-300">{log.content}</p>
                    </div>
                  );
                })}
              </div>
            </div>

            <form
              onSubmit={handleSimulateSend}
              className="glass-card space-y-3.5 rounded-2xl p-5"
            >
              <h2 className="text-sm font-semibold text-white">
                Simulate Message Exchange
              </h2>
              <p className="text-[11px] text-slate-400">
                Appends a simulated message in UI only (live LangGraph activates
                in Phase 5).
              </p>

              <div>
                <label className="mb-1 block text-xs text-slate-400">
                  From
                </label>
                <select
                  value={fromAgentId}
                  onChange={(e) => setFromAgentId(e.target.value)}
                  className="input-field py-2 text-xs"
                >
                  {agents.map((a) => (
                    <option key={a.id} value={String(a.id)}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs text-slate-400">To</label>
                <select
                  value={toAgentId}
                  onChange={(e) => setToAgentId(e.target.value)}
                  className="input-field py-2 text-xs"
                >
                  {agents.map((a) => (
                    <option key={a.id} value={String(a.id)}>
                      {a.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="mb-1 block text-xs text-slate-400">
                  Message
                </label>
                <textarea
                  rows={2}
                  value={simMessage}
                  onChange={(e) => setSimMessage(e.target.value)}
                  placeholder="e.g., Requesting risk verification..."
                  className="input-field text-xs"
                />
              </div>

              <button type="submit" className="btn-primary w-full py-2 text-xs">
                <Send className="h-3.5 w-3.5" />
                Append Simulated Log
              </button>
            </form>
          </div>
        </>
      )}
    </div>
  );
}
