export type AgentRole =
  | "Research"
  | "Coding"
  | "Security"
  | "Financial"
  | "Coordinator";

export type AgentStatus = "active" | "busy" | "idle" | "offline";

export type LLMProvider = "gemini" | "openai";

export interface AuthUser {
  id: number;
  username: string;
  email: string;
  created_at: string;
}

export interface AgentActivityItem {
  id: number;
  agent_id: number;
  action: string;
  outcome: string;
  created_at: string;
}

export interface Agent {
  id: number;
  owner_id: number;
  name: string;
  role: AgentRole | string;
  description: string;
  capabilities: string[];
  status: AgentStatus;
  reputationScore: number;
  tasksCompleted: number;
  llmProvider: LLMProvider;
  llmModel: string;
  systemPrompt: string;
  blockchainIdentityPlaceholder: string;
  blockchain_agent_id?: number | null;
  wallet_address?: string | null;
  contract_address?: string | null;
  registration_tx_hash?: string | null;
  blockchain_network?: string | null;
  createdAt: string;
}

export type TaskStatus =
  | "Pending"
  | "Assigned"
  | "In Progress"
  | "Completed"
  | "Failed";

export type TaskPriority = "low" | "medium" | "high" | "critical";

export interface TaskItem {
  id: number;
  owner_id: number;
  title: string;
  description: string;
  requiredCapabilities: string[];
  assignedAgentId: number | null;
  status: TaskStatus;
  priority: TaskPriority;
  escrowNote: string;
  blockchain_task_id?: number | null;
  result_hash?: string | null;
  verification_status?: string | null;
  blockchain_tx_hash?: string | null;
  blockchain_network?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DashboardStats {
  total_agents: number;
  active_agents: number;
  total_tasks: number;
  completed_tasks: number;
  pending_tasks: number;
  average_reputation: number;
}

export interface DashboardActivityItem {
  id: number;
  agent_id: number;
  agent_name: string;
  action: string;
  outcome: string;
  created_at: string;
}

export interface DashboardPerformanceItem {
  agent_id: number;
  name: string;
  role: string;
  reputation_score: number;
  tasks_completed: number;
  assigned_tasks_count: number;
  status: string;
}

export interface AgentReputationSummary {
  agent_id: number;
  agent_name: string;
  role: string;
  reputation_score: number;
  tasks_completed: number;
  is_blockchain_verified: boolean;
  verification_note: string;
}

export interface ReputationLogItem {
  id: number;
  agent_id: number;
  score_change: number;
  reason: string;
  event_key: string | null;
  created_at: string;
}

export type MockEventType =
  | "AgentRegistered"
  | "TaskCompleted"
  | "ReputationUpdated";

export interface MockBlockchainEvent {
  id: string;
  eventType: MockEventType;
  agentOrTaskName: string;
  summary: string;
  txHashPlaceholder: string;
  blockPlaceholder: string;
  status: "mock_preview";
  timestamp: string;
}

export interface AgentCommLog {
  id: string;
  fromAgentId: string;
  toAgentId: string;
  messageType: "delegation" | "analysis" | "audit" | "synthesis";
  content: string;
  timestamp: string;
}

export interface AppNotification {
  id: string;
  title: string;
  description: string;
  timestamp: string;
  read: boolean;
  kind: "info" | "success" | "warning";
}

export interface ChatToolCall {
  tool: string;
  status: string;
  input?: Record<string, unknown>;
  output?: string;
  error?: string;
}

export interface ChatMessage {
  id: number;
  conversation_id: number;
  sender: "user" | "assistant" | string;
  content: string;
  tool_calls?: ChatToolCall[] | null;
  token_usage?: Record<string, number | null> | null;
  created_at: string;
}

export interface ConversationSummary {
  id: number;
  user_id: number;
  agent_id: number;
  title: string;
  summary?: string | null;
  created_at: string;
  updated_at: string;
}

export interface ConversationDetail extends ConversationSummary {
  messages: ChatMessage[];
}

export interface AIExecutionLog {
  id: number;
  agent_id: number;
  user_id: number;
  conversation_id: number | null;
  llm_provider: string;
  model: string;
  status: string;
  duration_ms: number;
  token_usage?: Record<string, number | null> | null;
  tool_calls?: ChatToolCall[] | null;
  error_message?: string | null;
  created_at: string;
}

export interface ChatTurnResponse {
  conversation_id: number;
  conversation_title: string;
  user_message: ChatMessage;
  assistant_message: ChatMessage;
  execution_log: AIExecutionLog;
  provider_used: string;
  model_used: string;
}

export interface LLMProviderStatus {
  default_provider: string;
  default_model: string;
  gemini_configured: boolean;
  openai_configured: boolean;
  temperature: number;
  max_tokens: number;
  timeout_seconds: number;
  context_window_messages: number;
}

export interface OrchestrationSubtask {
  id: number;
  execution_id: number;
  linked_task_id: number | null;
  subtask_key: string;
  title: string;
  description: string;
  required_role: string;
  required_capabilities: string[];
  assigned_agent_id: number | null;
  depends_on: string[];
  execution_mode: "parallel" | "sequential" | string;
  status: string;
  retry_count: number;
  output?: string | null;
  review_status?: string | null;
  review_reason?: string | null;
  created_at: string;
  updated_at: string;
}

export interface OrchestrationMessage {
  id: number;
  execution_id: number;
  sender_agent_id: number | null;
  receiver_agent_id: number | null;
  task_id: number | null;
  message_type: string;
  content: string;
  execution_status: string;
  created_at: string;
}

export interface ParticipatingAgent {
  id: number;
  name: string;
  role: string;
  status: string;
  llm_provider: string;
  llm_model: string;
  reputation_score: number;
}

export interface ExecutionSummary {
  id: number;
  owner_id: number;
  parent_task_id: number | null;
  coordinator_agent_id: number | null;
  user_request: string;
  status: string;
  total_executions: number;
  human_approval_required: boolean;
  human_approved: boolean | null;
  cancel_requested: boolean;
  created_at: string;
  started_at: string | null;
  completed_at: string | null;
}

export interface ExecutionDetail extends ExecutionSummary {
  execution_plan?: {
    analysis?: string;
    requires_multi_agent?: boolean;
    waves?: string[][];
    subtasks_count?: number;
  } | null;
  shared_context: Record<string, string>;
  participating_agent_ids: number[];
  review_summary?: {
    decisions?: Record<
      string,
      { status?: string; reason?: string; retries?: number }
    >;
  } | null;
  final_output?: string | null;
  error_message?: string | null;
  token_usage?: Record<string, number> | null;
  subtasks: OrchestrationSubtask[];
  messages: OrchestrationMessage[];
}

export interface BlockchainNetworkStatus {
  connected: boolean;
  chain_id: number | null;
  network_name: string;
  latest_block: number | null;
  contracts: {
    agent_identity?: string | null;
    task_registry?: string | null;
    agent_reputation?: string | null;
  };
  operator_configured: boolean;
  error?: string | null;
}

export interface OnchainAgentRecord {
  db_agent_id: number;
  name: string;
  role: string;
  registered_onchain: boolean;
  blockchain_agent_id?: number | null;
  wallet_address?: string | null;
  contract_address?: string | null;
  registration_tx_hash?: string | null;
  blockchain_network?: string | null;
  onchain_active?: boolean | null;
  onchain_registered_at?: number | null;
}

export interface OnchainReputationEntry {
  task_id: number;
  score_delta: number;
  new_score: number;
  success: boolean;
  reason: string;
  timestamp: number;
}

export interface OnchainReputationRecord {
  db_agent_id: number;
  blockchain_agent_id?: number | null;
  agent_name: string;
  onchain_score?: number | null;
  successful_tasks: number;
  failed_tasks: number;
  verified_tasks: number;
  initialized: boolean;
  history: OnchainReputationEntry[];
  note: string;
}

export interface OnchainTaskRecord {
  db_task_id: number;
  title: string;
  db_status: string;
  blockchain_task_id?: number | null;
  assigned_blockchain_agent_id?: number | null;
  result_hash?: string | null;
  verification_status?: string | null;
  blockchain_tx_hash?: string | null;
  blockchain_network?: string | null;
  onchain_status?: string | null;
  onchain_verified?: boolean | null;
}

export interface BlockchainTransactionRecord {
  id: number;
  event_type: string;
  related_agent_id?: number | null;
  related_task_id?: number | null;
  transaction_hash?: string | null;
  block_number?: number | null;
  network?: string | null;
  contract_address?: string | null;
  status: string;
  error_message?: string | null;
  created_at: string;
}

// --- Phase 7: Decentralised AI Agent Task Marketplace ---
export type MarketplaceTaskCategory =
  | "Research"
  | "Software Development"
  | "Cybersecurity"
  | "Financial Analysis"
  | "Data Analysis"
  | "General AI Tasks";

export type MarketplaceTaskComplexity = "low" | "medium" | "high" | "critical";
export type MarketplaceAssignmentMode = "manual" | "auto" | "multi_agent";

export type MarketplaceTaskStatus =
  | "CREATED"
  | "PUBLISHED"
  | "ASSIGNED"
  | "ACCEPTED"
  | "IN_PROGRESS"
  | "SUBMITTED"
  | "UNDER_REVIEW"
  | "VERIFIED"
  | "COMPLETED"
  | "REJECTED"
  | "REVISION_REQUESTED"
  | "CANCELLED"
  | "FAILED"
  | "EXPIRED";

export interface MarketplaceAgent {
  id: number;
  name: string;
  role: string;
  description: string;
  capabilities: string[];
  status: string;
  reputation_score: number;
  tasks_completed: number;
  success_rate: number;
  executions_count: number;
  llm_provider: string;
  llm_model: string;
  blockchain_agent_id?: number | null;
  wallet_address?: string | null;
  blockchain_network?: string | null;
  created_at: string;
}

export interface AgentMatchRecommendation {
  agent_id: number;
  agent_name: string;
  role: string;
  status: string;
  total_score: number;
  skill_score: number;
  reputation_score: number;
  availability_score: number;
  performance_score: number;
  explanation: string;
  recommended_for_multi_agent: boolean;
}

export interface MatchAgentsResponse {
  extracted_skills: string[];
  recommended_multi_agent: boolean;
  recommendations: AgentMatchRecommendation[];
}

export interface TaskBudget {
  amount?: number | null;
  currency: string;
  payment_status: string;
  tx_reference?: string | null;
}

export interface MarketplaceTaskAssignment {
  id: number;
  agent_id: number;
  assignment_type: string;
  status: string;
  match_score: number;
  match_reason: string;
  assigned_at: string;
  accepted_at?: string | null;
}

export interface MarketplaceTaskDeliverable {
  id: number;
  submitted_by_agent_id?: number | null;
  version: number;
  content: string;
  summary: string;
  result_hash: string;
  execution_mode: string;
  created_at: string;
}

export interface MarketplaceTaskReview {
  id: number;
  deliverable_id: number;
  reviewer_type: string;
  reviewer_agent_id?: number | null;
  reviewer_user_id?: number | null;
  decision: string;
  quality_score: number;
  comments: string;
  verified_onchain: boolean;
  tx_hash?: string | null;
  created_at: string;
}

export interface MarketplaceTaskStatusHistory {
  id: number;
  from_status?: string | null;
  to_status: string;
  changed_by_user_id?: number | null;
  note: string;
  created_at: string;
}

export interface MarketplaceBlockchainTaskRef {
  id: number;
  event_type: string;
  blockchain_task_id?: number | null;
  tx_hash?: string | null;
  block_number?: number | null;
  network?: string | null;
  result_hash?: string | null;
  status: string;
  error_message?: string | null;
  created_at: string;
}

export interface MarketplaceTask {
  id: number;
  owner_id: number;
  linked_task_id?: number | null;
  execution_id?: number | null;
  title: string;
  description: string;
  category: MarketplaceTaskCategory | string;
  required_skills: string[];
  complexity: MarketplaceTaskComplexity;
  expected_deliverables: string;
  deadline?: string | null;
  assignment_mode: MarketplaceAssignmentMode;
  preferred_agent_id?: number | null;
  assigned_agent_id?: number | null;
  status: MarketplaceTaskStatus;
  blockchain_task_id?: number | null;
  blockchain_tx_hash?: string | null;
  blockchain_network?: string | null;
  result_hash?: string | null;
  created_at: string;
  updated_at: string;
  budget?: TaskBudget | null;
  assignments: MarketplaceTaskAssignment[];
  deliverables: MarketplaceTaskDeliverable[];
  reviews: MarketplaceTaskReview[];
  status_history: MarketplaceTaskStatusHistory[];
  blockchain_refs: MarketplaceBlockchainTaskRef[];
}

export interface MarketplaceSummary {
  total_agents: number;
  active_agents: number;
  total_tasks: number;
  published_tasks: number;
  in_progress_tasks: number;
  completed_tasks: number;
  needs_review_tasks: number;
  verified_onchain_tasks: number;
  popular_categories: { category: string; count: number }[];
}
