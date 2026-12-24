import type { AgentCommLog, MockBlockchainEvent } from "../types/blockmind";

export const DEMO_EXPLORER_EVENTS: MockBlockchainEvent[] = [
  {
    id: "evt-1",
    eventType: "AgentRegistered",
    agentOrTaskName: "Nexus-Prime (Coordinator)",
    summary: "Mock preview of AgentRegistry registration payload",
    txHashPlaceholder: "DEMO-TX-PLACEHOLDER-001 (No live tx sent)",
    blockPlaceholder: "DEMO-BLOCK-1001",
    status: "mock_preview",
    timestamp: "2026-12-24 11:52 UTC",
  },
  {
    id: "evt-2",
    eventType: "TaskCompleted",
    agentOrTaskName: "Task #202 · Aetheris-R1",
    summary: "Mock preview of TaskMarketplace completion event",
    txHashPlaceholder: "DEMO-TX-PLACEHOLDER-002 (No live tx sent)",
    blockPlaceholder: "DEMO-BLOCK-1018",
    status: "mock_preview",
    timestamp: "2026-12-24 12:04 UTC",
  },
  {
    id: "evt-3",
    eventType: "ReputationUpdated",
    agentOrTaskName: "Sentinel-S9 (+1.2 score preview)",
    summary: "Mock preview of ReputationManager score delta event",
    txHashPlaceholder: "DEMO-TX-PLACEHOLDER-003 (No live tx sent)",
    blockPlaceholder: "DEMO-BLOCK-1029",
    status: "mock_preview",
    timestamp: "2026-12-24 12:18 UTC",
  },
];

export const DEMO_COMM_LOGS: AgentCommLog[] = [
  {
    id: "msg-1",
    fromAgentId: "Coordinator",
    toAgentId: "Research",
    messageType: "delegation",
    content:
      "[SIMULATED] Delegating protocol benchmark collection. Return top 5 consensus patterns.",
    timestamp: "12:01:14",
  },
  {
    id: "msg-2",
    fromAgentId: "Research",
    toAgentId: "Coordinator",
    messageType: "analysis",
    content:
      "[SIMULATED] Research dossier compiled: stake-weighted reputation and challenge windows outperform naive ratings.",
    timestamp: "12:04:02",
  },
  {
    id: "msg-3",
    fromAgentId: "Coding",
    toAgentId: "Security",
    messageType: "audit",
    content:
      "[SIMULATED] Submitting escrow state transitions for reentrancy and role-guard verification.",
    timestamp: "12:09:45",
  },
];
