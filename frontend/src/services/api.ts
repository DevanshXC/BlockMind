import type {
  AIExecutionLog,
  Agent,
  AgentActivityItem,
  AgentReputationSummary,
  AgentStatus,
  AuthUser,
  BlockchainNetworkStatus,
  BlockchainTransactionRecord,
  ChatTurnResponse,
  ConversationDetail,
  ConversationSummary,
  DashboardActivityItem,
  DashboardPerformanceItem,
  DashboardStats,
  ExecutionDetail,
  ExecutionSummary,
  LLMProvider,
  LLMProviderStatus,
  MarketplaceAgent,
  MarketplaceSummary,
  MarketplaceTask,
  MatchAgentsResponse,
  OnchainAgentRecord,
  OnchainReputationRecord,
  OnchainTaskRecord,
  OrchestrationSubtask,
  ParticipatingAgent,
  ReputationLogItem,
  TaskItem,
  TaskPriority,
  TaskStatus,
} from "../types/blockmind";
import type { HealthResponse } from "../types/health";

const API_BASE_URL =
  import.meta.env.VITE_API_BASE_URL ?? "http://localhost:8000";

const TOKEN_STORAGE_KEY = "blockmind_access_token";

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export function getStoredToken(): string | null {
  try {
    return window.localStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token: string | null): void {
  try {
    if (token) {
      window.localStorage.setItem(TOKEN_STORAGE_KEY, token);
    } else {
      window.localStorage.removeItem(TOKEN_STORAGE_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

let onUnauthorizedHandler: (() => void) | null = null;
export function registerUnauthorizedHandler(handler: () => void): void {
  onUnauthorizedHandler = handler;
}

async function extractErrorMessage(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as {
      detail?: string | Array<{ msg?: string; loc?: unknown[] }>;
    };
    if (typeof body.detail === "string") {
      return body.detail;
    }
    if (Array.isArray(body.detail) && body.detail.length > 0) {
      return body.detail.map((d) => d.msg ?? "Validation error").join("; ");
    }
  } catch {
    // Ignore parse errors
  }
  return `Request failed with HTTP ${response.status}`;
}

async function apiRequest<T>(
  path: string,
  options: RequestInit = {},
  requiresAuth = true
): Promise<T> {
  const headers = new Headers(options.headers);
  headers.set("Accept", "application/json");
  if (options.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  if (requiresAuth) {
    const token = getStoredToken();
    if (token) {
      headers.set("Authorization", `Bearer ${token}`);
    }
  }

  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...options,
    headers,
  });

  if (response.status === 401 && requiresAuth && onUnauthorizedHandler) {
    onUnauthorizedHandler();
  }

  if (!response.ok) {
    const msg = await extractErrorMessage(response);
    throw new ApiError(msg, response.status);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return response.json() as Promise<T>;
}

// --- DTO Mappers ---
interface ApiAgentDto {
  id: number;
  owner_id: number;
  name: string;
  description: string;
  role: string;
  capabilities: string[];
  system_prompt: string;
  llm_provider: string;
  llm_model: string;
  status: string;
  reputation_score: number;
  tasks_completed: number;
  blockchain_agent_id?: number | null;
  wallet_address?: string | null;
  contract_address?: string | null;
  registration_tx_hash?: string | null;
  blockchain_network?: string | null;
  created_at: string;
}

interface ApiTaskDto {
  id: number;
  title: string;
  description: string;
  required_capabilities: string[];
  assigned_agent_id: number | null;
  owner_id: number;
  priority: string;
  status: string;
  blockchain_task_id?: number | null;
  result_hash?: string | null;
  verification_status?: string | null;
  blockchain_tx_hash?: string | null;
  blockchain_network?: string | null;
  created_at: string;
  updated_at: string;
}

function mapAgent(dto: ApiAgentDto): Agent {
  return {
    id: dto.id,
    owner_id: dto.owner_id,
    name: dto.name,
    description: dto.description,
    role: dto.role,
    capabilities: dto.capabilities,
    systemPrompt: dto.system_prompt,
    llmProvider: (dto.llm_provider === "openai" ? "openai" : "gemini") as LLMProvider,
    llmModel: dto.llm_model,
    status: (dto.status as AgentStatus) ?? "active",
    reputationScore: dto.reputation_score,
    tasksCompleted: dto.tasks_completed,
    blockchainIdentityPlaceholder: dto.blockchain_agent_id
      ? `On-Chain ID #${dto.blockchain_agent_id} (${dto.blockchain_network ?? "Hardhat"})`
      : "Unregistered on-chain (Register in Blockchain Explorer or Agent Profile)",
    blockchain_agent_id: dto.blockchain_agent_id ?? null,
    wallet_address: dto.wallet_address ?? null,
    contract_address: dto.contract_address ?? null,
    registration_tx_hash: dto.registration_tx_hash ?? null,
    blockchain_network: dto.blockchain_network ?? null,
    createdAt: dto.created_at,
  };
}

function mapTask(dto: ApiTaskDto): TaskItem {
  return {
    id: dto.id,
    owner_id: dto.owner_id,
    title: dto.title,
    description: dto.description,
    requiredCapabilities: dto.required_capabilities,
    assignedAgentId: dto.assigned_agent_id,
    priority: dto.priority as TaskPriority,
    status: dto.status as TaskStatus,
    escrowNote: "Escrow Marketplace scheduled for Phase 7",
    blockchain_task_id: dto.blockchain_task_id ?? null,
    result_hash: dto.result_hash ?? null,
    verification_status: dto.verification_status ?? null,
    blockchain_tx_hash: dto.blockchain_tx_hash ?? null,
    blockchain_network: dto.blockchain_network ?? null,
    createdAt: dto.created_at,
    updatedAt: dto.updated_at,
  };
}

// --- Health ---
export async function fetchSystemHealth(): Promise<HealthResponse> {
  return apiRequest<HealthResponse>("/api/v1/health", {}, false);
}

// --- Auth & Users ---
export interface AuthResponse {
  access_token: string;
  token_type: string;
  user: AuthUser;
}

export async function registerUserApi(payload: {
  username: string;
  email: string;
  password: string;
}): Promise<AuthResponse> {
  return apiRequest<AuthResponse>(
    "/api/auth/register",
    { method: "POST", body: JSON.stringify(payload) },
    false
  );
}

export async function loginUserApi(payload: {
  email: string;
  password: string;
}): Promise<AuthResponse> {
  return apiRequest<AuthResponse>(
    "/api/auth/login",
    { method: "POST", body: JSON.stringify(payload) },
    false
  );
}

export async function fetchCurrentUserApi(): Promise<AuthUser> {
  return apiRequest<AuthUser>("/api/users/me");
}

// --- Agents ---
export async function fetchAgentsApi(params?: {
  search?: string;
  role?: string;
  status?: string;
  sort_by?: string;
}): Promise<Agent[]> {
  const qs = new URLSearchParams();
  if (params?.search) qs.set("search", params.search);
  if (params?.role && params.role !== "all") qs.set("role", params.role);
  if (params?.status && params.status !== "all") qs.set("status", params.status);
  if (params?.sort_by) qs.set("sort_by", params.sort_by);
  const query = qs.toString() ? `?${qs.toString()}` : "";
  const data = await apiRequest<{ items: ApiAgentDto[] }>(`/api/agents${query}`);
  return data.items.map(mapAgent);
}

export async function createAgentApi(payload: {
  name: string;
  description: string;
  role: string;
  capabilities: string[];
  system_prompt: string;
  llm_provider: LLMProvider;
  llm_model: string;
  status?: AgentStatus;
}): Promise<Agent> {
  const dto = await apiRequest<ApiAgentDto>("/api/agents", {
    method: "POST",
    body: JSON.stringify(payload),
  });
  return mapAgent(dto);
}

export async function fetchAgentByIdApi(agentId: number): Promise<Agent> {
  const dto = await apiRequest<ApiAgentDto>(`/api/agents/${agentId}`);
  return mapAgent(dto);
}

export async function updateAgentApi(
  agentId: number,
  payload: Partial<{
    name: string;
    description: string;
    role: string;
    capabilities: string[];
    system_prompt: string;
    llm_provider: LLMProvider;
    llm_model: string;
    status: AgentStatus;
  }>
): Promise<Agent> {
  const dto = await apiRequest<ApiAgentDto>(`/api/agents/${agentId}`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
  return mapAgent(dto);
}

export async function deleteAgentApi(agentId: number): Promise<void> {
  await apiRequest<void>(`/api/agents/${agentId}`, { method: "DELETE" });
}

export async function fetchAgentHistoryApi(
  agentId: number
): Promise<AgentActivityItem[]> {
  return apiRequest<AgentActivityItem[]>(`/api/agents/${agentId}/history`);
}

// --- Tasks ---
export async function fetchTasksApi(params?: {
  search?: string;
  status?: string;
  priority?: string;
}): Promise<TaskItem[]> {
  const qs = new URLSearchParams();
  if (params?.search) qs.set("search", params.search);
  if (params?.status && params.status !== "all") qs.set("status", params.status);
  if (params?.priority && params.priority !== "all") {
    qs.set("priority", params.priority);
  }
  const query = qs.toString() ? `?${qs.toString()}` : "";
  const data = await apiRequest<{ items: ApiTaskDto[] }>(`/api/tasks${query}`);
  return data.items.map(mapTask);
}

export async function createTaskApi(payload: {
  title: string;
  description: string;
  required_capabilities: string[];
  priority: TaskPriority;
  assigned_agent_id: number | null;
}): Promise<TaskItem> {
  const dto = await apiRequest<ApiTaskDto>("/api/tasks", {
    method: "POST",
    body: JSON.stringify(payload),
  });
  return mapTask(dto);
}

export async function updateTaskApi(
  taskId: number,
  payload: Partial<{
    title: string;
    description: string;
    required_capabilities: string[];
    priority: TaskPriority;
  }>
): Promise<TaskItem> {
  const dto = await apiRequest<ApiTaskDto>(`/api/tasks/${taskId}`, {
    method: "PUT",
    body: JSON.stringify(payload),
  });
  return mapTask(dto);
}

export async function deleteTaskApi(taskId: number): Promise<void> {
  await apiRequest<void>(`/api/tasks/${taskId}`, { method: "DELETE" });
}

export async function assignTaskApi(
  taskId: number,
  agentId: number
): Promise<TaskItem> {
  const dto = await apiRequest<ApiTaskDto>(`/api/tasks/${taskId}/assign`, {
    method: "POST",
    body: JSON.stringify({ agent_id: agentId }),
  });
  return mapTask(dto);
}

export async function updateTaskStatusApi(
  taskId: number,
  status: TaskStatus
): Promise<TaskItem> {
  const dto = await apiRequest<ApiTaskDto>(`/api/tasks/${taskId}/status`, {
    method: "POST",
    body: JSON.stringify({ status }),
  });
  return mapTask(dto);
}

// --- Dashboard ---
export async function fetchDashboardStatsApi(): Promise<DashboardStats> {
  return apiRequest<DashboardStats>("/api/dashboard/stats");
}

export async function fetchDashboardActivityApi(): Promise<DashboardActivityItem[]> {
  const res = await apiRequest<{ items: DashboardActivityItem[] }>(
    "/api/dashboard/activity"
  );
  return res.items;
}

export async function fetchDashboardPerformanceApi(): Promise<{
  items: DashboardPerformanceItem[];
  note?: string;
}> {
  return apiRequest<{ items: DashboardPerformanceItem[]; note?: string }>(
    "/api/dashboard/performance"
  );
}

// --- Reputation ---
export async function fetchReputationLeaderboardApi(): Promise<
  AgentReputationSummary[]
> {
  const res = await apiRequest<{ items: AgentReputationSummary[] }>(
    "/api/reputation/leaderboard"
  );
  return res.items;
}

export async function fetchAgentReputationHistoryApi(
  agentId: number
): Promise<ReputationLogItem[]> {
  return apiRequest<ReputationLogItem[]>(
    `/api/reputation/${agentId}/history`
  );
}

export async function updateAgentReputationApi(payload: {
  agent_id: number;
  score_change: number;
  reason: string;
  event_key?: string;
}): Promise<ReputationLogItem> {
  return apiRequest<ReputationLogItem>("/api/reputation/update", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

// --- Phase 4: LLM Status, Chat & Execution History ---
export async function seedStarterAgentsApi(): Promise<Agent[]> {
  const dtos = await apiRequest<ApiAgentDto[]>("/api/agents/seed-defaults", {
    method: "POST",
  });
  return dtos.map(mapAgent);
}

export async function fetchLLMStatusApi(): Promise<LLMProviderStatus> {
  return apiRequest<LLMProviderStatus>("/api/llm/status");
}

export async function chatWithAgentApi(
  agentId: number,
  message: string,
  conversationId?: number | null
): Promise<ChatTurnResponse> {
  return apiRequest<ChatTurnResponse>(`/api/agents/${agentId}/chat`, {
    method: "POST",
    body: JSON.stringify({
      message,
      conversation_id: conversationId ?? null,
    }),
  });
}

export async function fetchAgentConversationsApi(
  agentId: number
): Promise<ConversationSummary[]> {
  return apiRequest<ConversationSummary[]>(
    `/api/agents/${agentId}/conversations`
  );
}

export async function fetchConversationDetailApi(
  conversationId: number
): Promise<ConversationDetail> {
  return apiRequest<ConversationDetail>(
    `/api/conversations/${conversationId}`
  );
}

export async function continueConversationApi(
  conversationId: number,
  message: string
): Promise<ChatTurnResponse> {
  return apiRequest<ChatTurnResponse>(
    `/api/conversations/${conversationId}/messages`,
    {
      method: "POST",
      body: JSON.stringify({ message }),
    }
  );
}

export async function deleteConversationApi(
  conversationId: number
): Promise<void> {
  await apiRequest<void>(`/api/conversations/${conversationId}`, {
    method: "DELETE",
  });
}

export async function fetchAgentExecutionHistoryApi(
  agentId: number
): Promise<AIExecutionLog[]> {
  return apiRequest<AIExecutionLog[]>(
    `/api/agents/${agentId}/execution-history`
  );
}

// --- Phase 5: Multi-Agent Orchestration ---
const WS_BASE_URL =
  import.meta.env.VITE_WS_BASE_URL ??
  API_BASE_URL.replace(/^http/i, "ws");

export async function startOrchestrationApi(payload: {
  request: string;
  title?: string;
  require_human_approval?: boolean;
}): Promise<ExecutionDetail> {
  return apiRequest<ExecutionDetail>("/api/orchestration/execute", {
    method: "POST",
    body: JSON.stringify({
      request: payload.request,
      title: payload.title || null,
      require_human_approval: Boolean(payload.require_human_approval),
      run_in_background: true,
    }),
  });
}

export async function fetchOrchestrationHistoryApi(): Promise<
  ExecutionSummary[]
> {
  return apiRequest<ExecutionSummary[]>("/api/orchestration");
}

export async function fetchOrchestrationDetailApi(
  executionId: number
): Promise<ExecutionDetail> {
  return apiRequest<ExecutionDetail>(`/api/orchestration/${executionId}`);
}

export async function fetchOrchestrationAgentsApi(
  executionId: number
): Promise<ParticipatingAgent[]> {
  return apiRequest<ParticipatingAgent[]>(
    `/api/orchestration/${executionId}/agents`
  );
}

export async function cancelOrchestrationApi(
  executionId: number
): Promise<ExecutionSummary> {
  return apiRequest<ExecutionSummary>(
    `/api/orchestration/${executionId}/cancel`,
    { method: "POST" }
  );
}

export async function approveOrchestrationApi(
  executionId: number,
  approved: boolean
): Promise<ExecutionDetail> {
  return apiRequest<ExecutionDetail>(
    `/api/orchestration/${executionId}/approve`,
    {
      method: "POST",
      body: JSON.stringify({ approved }),
    }
  );
}

export function createOrchestrationSocket(executionId: number): WebSocket | null {
  const token = getStoredToken();
  if (!token) return null;
  return new WebSocket(
    `${WS_BASE_URL}/ws/orchestration/${executionId}?token=${encodeURIComponent(
      token
    )}`
  );
}

// --- Phase 6: Blockchain Endpoints ---
export async function fetchBlockchainNetworkApi(): Promise<BlockchainNetworkStatus> {
  return apiRequest<BlockchainNetworkStatus>("/api/blockchain/network");
}

export async function registerAgentOnchainApi(payload: {
  agent_id: number;
  wallet_address?: string;
  tx_hash?: string;
}): Promise<OnchainAgentRecord> {
  return apiRequest<OnchainAgentRecord>("/api/blockchain/register-agent", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function fetchOnchainAgentsApi(): Promise<OnchainAgentRecord[]> {
  return apiRequest<OnchainAgentRecord[]>("/api/blockchain/agents");
}

export async function fetchOnchainReputationApi(
  agentId: number
): Promise<OnchainReputationRecord> {
  return apiRequest<OnchainReputationRecord>(
    `/api/blockchain/reputation/${agentId}`
  );
}

export async function registerTaskOnchainApi(payload: {
  task_id: number;
  tx_hash?: string;
}): Promise<OnchainTaskRecord> {
  return apiRequest<OnchainTaskRecord>("/api/blockchain/tasks", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function verifyTaskOnchainApi(
  taskId: number,
  payload: {
    approved: boolean;
    result_text?: string;
    score_delta: number;
    reason: string;
    tx_hash?: string;
  }
): Promise<OnchainTaskRecord> {
  return apiRequest<OnchainTaskRecord>(
    `/api/blockchain/tasks/${taskId}/verify`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    }
  );
}

export async function fetchOnchainTaskApi(
  taskId: number
): Promise<OnchainTaskRecord> {
  return apiRequest<OnchainTaskRecord>(`/api/blockchain/tasks/${taskId}`);
}

export async function fetchBlockchainTransactionsApi(): Promise<
  BlockchainTransactionRecord[]
> {
  return apiRequest<BlockchainTransactionRecord[]>(
    "/api/blockchain/transactions"
  );
}

// --- Phase 7: Decentralised AI Agent Task Marketplace ---
export async function fetchMarketplaceSummaryApi(): Promise<MarketplaceSummary> {
  return apiRequest<MarketplaceSummary>("/api/marketplace/summary");
}

export async function fetchMarketplaceAgentsApi(params?: {
  search?: string;
  category?: string;
  skill?: string;
  status?: string;
  sort_by?: string;
}): Promise<MarketplaceAgent[]> {
  const qs = new URLSearchParams();
  if (params?.search) qs.set("search", params.search);
  if (params?.category && params.category !== "all")
    qs.set("category", params.category);
  if (params?.skill && params.skill !== "all") qs.set("skill", params.skill);
  if (params?.status && params.status !== "all") qs.set("status", params.status);
  if (params?.sort_by) qs.set("sort_by", params.sort_by);
  const query = qs.toString() ? `?${qs.toString()}` : "";
  return apiRequest<MarketplaceAgent[]>(`/api/marketplace/agents${query}`);
}

export async function fetchMarketplaceAgentDetailApi(
  agentId: number
): Promise<MarketplaceAgent> {
  return apiRequest<MarketplaceAgent>(`/api/marketplace/agents/${agentId}`);
}

export async function matchAgentsApi(payload: {
  title: string;
  description: string;
  category: string;
  required_skills: string[];
  complexity: string;
  task_id?: number;
}): Promise<MatchAgentsResponse> {
  return apiRequest<MatchAgentsResponse>("/api/marketplace/match-agents", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function fetchMarketplaceTasksApi(params?: {
  search?: string;
  category?: string;
  status?: string;
  complexity?: string;
}): Promise<MarketplaceTask[]> {
  const qs = new URLSearchParams();
  if (params?.search) qs.set("search", params.search);
  if (params?.category && params.category !== "all")
    qs.set("category", params.category);
  if (params?.status && params.status !== "all") qs.set("status", params.status);
  if (params?.complexity && params.complexity !== "all")
    qs.set("complexity", params.complexity);
  const query = qs.toString() ? `?${qs.toString()}` : "";
  return apiRequest<MarketplaceTask[]>(`/api/marketplace/tasks${query}`);
}

export async function createMarketplaceTaskApi(payload: {
  title: string;
  description: string;
  category: string;
  required_skills: string[];
  complexity: string;
  expected_deliverables: string;
  deadline?: string | null;
  assignment_mode: "manual" | "auto" | "multi_agent";
  preferred_agent_id?: number | null;
  budget?: { amount: number | null; currency: string };
  publish_immediately: boolean;
}): Promise<MarketplaceTask> {
  return apiRequest<MarketplaceTask>("/api/marketplace/tasks", {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function fetchMarketplaceTaskApi(
  taskId: number
): Promise<MarketplaceTask> {
  return apiRequest<MarketplaceTask>(`/api/marketplace/tasks/${taskId}`);
}

export async function deleteMarketplaceTaskApi(taskId: number): Promise<void> {
  await apiRequest<void>(`/api/marketplace/tasks/${taskId}`, {
    method: "DELETE",
  });
}

export async function publishMarketplaceTaskApi(
  taskId: number
): Promise<MarketplaceTask> {
  return apiRequest<MarketplaceTask>(`/api/marketplace/tasks/${taskId}/publish`, {
    method: "POST",
  });
}

export async function fetchTaskRecommendationsApi(
  taskId: number
): Promise<MatchAgentsResponse> {
  return apiRequest<MatchAgentsResponse>(
    `/api/marketplace/tasks/${taskId}/recommendations`
  );
}

export async function assignMarketplaceTaskApi(
  taskId: number,
  payload: {
    agent_id?: number;
    auto_match?: boolean;
    multi_agent?: boolean;
    collaborator_agent_ids?: number[];
  }
): Promise<MarketplaceTask> {
  return apiRequest<MarketplaceTask>(`/api/marketplace/tasks/${taskId}/assign`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function acceptMarketplaceTaskApi(
  taskId: number
): Promise<MarketplaceTask> {
  return apiRequest<MarketplaceTask>(`/api/marketplace/tasks/${taskId}/accept`, {
    method: "POST",
  });
}

export async function startMarketplaceTaskApi(
  taskId: number
): Promise<MarketplaceTask> {
  return apiRequest<MarketplaceTask>(`/api/marketplace/tasks/${taskId}/start`, {
    method: "POST",
  });
}

export async function cancelMarketplaceTaskApi(
  taskId: number
): Promise<MarketplaceTask> {
  return apiRequest<MarketplaceTask>(`/api/marketplace/tasks/${taskId}/cancel`, {
    method: "POST",
  });
}

export async function executeMarketplaceTaskApi(
  taskId: number,
  payload?: { run_in_background?: boolean; require_human_approval?: boolean }
): Promise<MarketplaceTask> {
  return apiRequest<MarketplaceTask>(`/api/marketplace/tasks/${taskId}/execute`, {
    method: "POST",
    body: JSON.stringify(payload ?? { run_in_background: false }),
  });
}

export async function fetchMarketplaceTaskExecutionApi(
  taskId: number
): Promise<ExecutionDetail> {
  return apiRequest<ExecutionDetail>(
    `/api/marketplace/tasks/${taskId}/execution`
  );
}

export async function fetchMarketplaceTaskSubtasksApi(
  taskId: number
): Promise<OrchestrationSubtask[]> {
  return apiRequest<OrchestrationSubtask[]>(
    `/api/marketplace/tasks/${taskId}/subtasks`
  );
}

export async function submitMarketplaceResultApi(
  taskId: number,
  payload: { content: string; summary?: string }
): Promise<MarketplaceTask> {
  return apiRequest<MarketplaceTask>(
    `/api/marketplace/tasks/${taskId}/submit-result`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    }
  );
}

export async function reviewMarketplaceTaskApi(
  taskId: number,
  payload?: { use_ai_reviewer?: boolean; comments?: string }
): Promise<MarketplaceTask> {
  return apiRequest<MarketplaceTask>(`/api/marketplace/tasks/${taskId}/review`, {
    method: "POST",
    body: JSON.stringify(payload ?? { use_ai_reviewer: true }),
  });
}

export async function approveMarketplaceTaskApi(
  taskId: number,
  payload?: { comments?: string; score_delta?: number; tx_hash?: string }
): Promise<MarketplaceTask> {
  return apiRequest<MarketplaceTask>(`/api/marketplace/tasks/${taskId}/approve`, {
    method: "POST",
    body: JSON.stringify(payload ?? { comments: "Approved by task creator", score_delta: 5 }),
  });
}

export async function requestMarketplaceRevisionApi(
  taskId: number,
  comments: string
): Promise<MarketplaceTask> {
  return apiRequest<MarketplaceTask>(
    `/api/marketplace/tasks/${taskId}/request-revision`,
    {
      method: "POST",
      body: JSON.stringify({ comments }),
    }
  );
}

export async function reconcileMarketplaceTaskBlockchainApi(
  taskId: number
): Promise<MarketplaceTask> {
  return apiRequest<MarketplaceTask>(
    `/api/marketplace/tasks/${taskId}/reconcile-blockchain`,
    {
      method: "POST",
    }
  );
}

export { API_BASE_URL, WS_BASE_URL };
