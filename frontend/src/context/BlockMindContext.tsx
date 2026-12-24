import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { DEMO_COMM_LOGS, DEMO_EXPLORER_EVENTS } from "../data/mockData";
import {
  assignTaskApi,
  createAgentApi,
  createTaskApi,
  deleteAgentApi,
  deleteTaskApi,
  fetchAgentsApi,
  fetchCurrentUserApi,
  fetchDashboardActivityApi,
  fetchDashboardPerformanceApi,
  fetchDashboardStatsApi,
  fetchReputationLeaderboardApi,
  fetchTasksApi,
  getStoredToken,
  loginUserApi,
  registerUnauthorizedHandler,
  registerUserApi,
  setStoredToken,
  updateAgentApi,
  updateAgentReputationApi,
  updateTaskApi,
  updateTaskStatusApi,
} from "../services/api";
import type {
  Agent,
  AgentCommLog,
  AgentReputationSummary,
  AgentRole,
  AgentStatus,
  AppNotification,
  AuthUser,
  DashboardActivityItem,
  DashboardPerformanceItem,
  DashboardStats,
  LLMProvider,
  MockBlockchainEvent,
  TaskItem,
  TaskPriority,
  TaskStatus,
} from "../types/blockmind";

export interface CreateAgentInput {
  name: string;
  description: string;
  role: AgentRole | string;
  capabilities: string[];
  systemPrompt: string;
  llmProvider: LLMProvider;
  llmModel: string;
  status?: AgentStatus;
}

export interface CreateTaskInput {
  title: string;
  description: string;
  requiredCapabilities: string[];
  priority: TaskPriority;
  assignedAgentId: number | null;
}

interface BlockMindContextValue {
  currentUser: AuthUser | null;
  isAuthenticated: boolean;
  authLoading: boolean;
  dataLoading: boolean;
  apiError: string | null;
  agents: Agent[];
  tasks: TaskItem[];
  dashboardStats: DashboardStats | null;
  dashboardActivity: DashboardActivityItem[];
  dashboardPerformance: DashboardPerformanceItem[];
  leaderboard: AgentReputationSummary[];
  commLogs: AgentCommLog[];
  explorerEvents: MockBlockchainEvent[];
  notifications: AppNotification[];
  globalSearch: string;
  setGlobalSearch: (value: string) => void;
  login: (email: string, password: string) => Promise<void>;
  register: (username: string, email: string, password: string) => Promise<void>;
  logout: () => void;
  refreshWorkspace: () => Promise<void>;
  createAgent: (input: CreateAgentInput) => Promise<Agent>;
  updateAgent: (
    agentId: number,
    updates: Partial<CreateAgentInput>
  ) => Promise<Agent>;
  deleteAgent: (agentId: number) => Promise<void>;
  createTask: (input: CreateTaskInput) => Promise<TaskItem>;
  updateTask: (
    taskId: number,
    updates: Partial<{
      title: string;
      description: string;
      requiredCapabilities: string[];
      priority: TaskPriority;
    }>
  ) => Promise<TaskItem>;
  deleteTask: (taskId: number) => Promise<void>;
  assignAgentToTask: (taskId: number, agentId: number) => Promise<void>;
  updateTaskStatus: (taskId: number, status: TaskStatus) => Promise<void>;
  recordReputationUpdate: (
    agentId: number,
    scoreChange: number,
    reason: string,
    eventKey?: string
  ) => Promise<void>;
  addSimulatedCommLog: (
    fromAgentId: string,
    toAgentId: string,
    messageType: AgentCommLog["messageType"],
    content: string
  ) => void;
  markAllNotificationsRead: () => void;
}

const BlockMindContext = createContext<BlockMindContextValue | undefined>(
  undefined
);

export function BlockMindProvider({ children }: { children: ReactNode }) {
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);
  const [authLoading, setAuthLoading] = useState<boolean>(() =>
    Boolean(getStoredToken())
  );
  const [dataLoading, setDataLoading] = useState<boolean>(false);
  const [apiError, setApiError] = useState<string | null>(null);

  const [agents, setAgents] = useState<Agent[]>([]);
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [dashboardStats, setDashboardStats] = useState<DashboardStats | null>(
    null
  );
  const [dashboardActivity, setDashboardActivity] = useState<
    DashboardActivityItem[]
  >([]);
  const [dashboardPerformance, setDashboardPerformance] = useState<
    DashboardPerformanceItem[]
  >([]);
  const [leaderboard, setLeaderboard] = useState<AgentReputationSummary[]>([]);

  // Phase 2/5/6 simulation-only previews remain isolated from backend DB claims
  const [commLogs, setCommLogs] = useState<AgentCommLog[]>(DEMO_COMM_LOGS);
  const [explorerEvents] = useState<MockBlockchainEvent[]>(DEMO_EXPLORER_EVENTS);
  const [notifications, setNotifications] = useState<AppNotification[]>([
    {
      id: "notif-p3",
      title: "FastAPI + SQLite Backend Connected",
      description:
        "Register or sign in to manage persistent AI agents, tasks, and reputation.",
      timestamp: "Phase 3",
      read: false,
      kind: "info",
    },
  ]);
  const [globalSearch, setGlobalSearch] = useState<string>("");

  const pushNotification = useCallback(
    (title: string, description: string, kind: AppNotification["kind"]) => {
      setNotifications((prev) => [
        {
          id: `notif-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          title,
          description,
          timestamp: "Just now",
          read: false,
          kind,
        },
        ...prev,
      ]);
    },
    []
  );

  const clearWorkspaceData = useCallback(() => {
    setAgents([]);
    setTasks([]);
    setDashboardStats(null);
    setDashboardActivity([]);
    setDashboardPerformance([]);
    setLeaderboard([]);
  }, []);

  const logout = useCallback(() => {
    setStoredToken(null);
    setCurrentUser(null);
    clearWorkspaceData();
    setApiError(null);
  }, [clearWorkspaceData]);

  useEffect(() => {
    registerUnauthorizedHandler(() => {
      setStoredToken(null);
      setCurrentUser(null);
      clearWorkspaceData();
    });
  }, [clearWorkspaceData]);

  const refreshWorkspace = useCallback(async () => {
    if (!getStoredToken()) {
      clearWorkspaceData();
      return;
    }
    setDataLoading(true);
    setApiError(null);
    try {
      const [
        agentsList,
        tasksList,
        stats,
        activity,
        performance,
        reputationBoard,
      ] = await Promise.all([
        fetchAgentsApi(),
        fetchTasksApi(),
        fetchDashboardStatsApi(),
        fetchDashboardActivityApi(),
        fetchDashboardPerformanceApi(),
        fetchReputationLeaderboardApi(),
      ]);
      setAgents(agentsList);
      setTasks(tasksList);
      setDashboardStats(stats);
      setDashboardActivity(activity);
      setDashboardPerformance(performance.items);
      setLeaderboard(reputationBoard);
    } catch (err) {
      setApiError(
        err instanceof Error
          ? err.message
          : "Failed to load workspace data from backend"
      );
    } finally {
      setDataLoading(false);
    }
  }, [clearWorkspaceData]);

  useEffect(() => {
    const token = getStoredToken();
    if (!token) {
      setAuthLoading(false);
      return;
    }

    let mounted = true;
    fetchCurrentUserApi()
      .then((user) => {
        if (!mounted) return;
        setCurrentUser(user);
        return refreshWorkspace();
      })
      .catch(() => {
        if (!mounted) return;
        setStoredToken(null);
        setCurrentUser(null);
      })
      .finally(() => {
        if (mounted) setAuthLoading(false);
      });

    return () => {
      mounted = false;
    };
  }, [refreshWorkspace]);

  const login = useCallback(
    async (email: string, password: string) => {
      const res = await loginUserApi({ email, password });
      setStoredToken(res.access_token);
      setCurrentUser(res.user);
      await refreshWorkspace();
      pushNotification(
        `Signed in as ${res.user.username}`,
        "Connected to persistent SQLite backend.",
        "success"
      );
    },
    [refreshWorkspace, pushNotification]
  );

  const register = useCallback(
    async (username: string, email: string, password: string) => {
      const res = await registerUserApi({ username, email, password });
      setStoredToken(res.access_token);
      setCurrentUser(res.user);
      await refreshWorkspace();
      pushNotification(
        `Account "${res.user.username}" created`,
        "Authenticated with JWT session.",
        "success"
      );
    },
    [refreshWorkspace, pushNotification]
  );

  const createAgent = useCallback(
    async (input: CreateAgentInput): Promise<Agent> => {
      const created = await createAgentApi({
        name: input.name,
        description: input.description,
        role: input.role,
        capabilities: input.capabilities,
        system_prompt: input.systemPrompt,
        llm_provider: input.llmProvider,
        llm_model: input.llmModel,
        status: input.status ?? "active",
      });
      await refreshWorkspace();
      pushNotification(
        `Agent "${created.name}" created`,
        "Persisted in SQLite database.",
        "success"
      );
      return created;
    },
    [refreshWorkspace, pushNotification]
  );

  const updateAgent = useCallback(
    async (
      agentId: number,
      updates: Partial<CreateAgentInput>
    ): Promise<Agent> => {
      const updated = await updateAgentApi(agentId, {
        name: updates.name,
        description: updates.description,
        role: updates.role,
        capabilities: updates.capabilities,
        system_prompt: updates.systemPrompt,
        llm_provider: updates.llmProvider,
        llm_model: updates.llmModel,
        status: updates.status,
      });
      await refreshWorkspace();
      pushNotification(
        `Agent "${updated.name}" updated`,
        "Changes saved to database.",
        "info"
      );
      return updated;
    },
    [refreshWorkspace, pushNotification]
  );

  const deleteAgent = useCallback(
    async (agentId: number): Promise<void> => {
      await deleteAgentApi(agentId);
      await refreshWorkspace();
      pushNotification("Agent deleted", "Removed from database.", "warning");
    },
    [refreshWorkspace, pushNotification]
  );

  const createTask = useCallback(
    async (input: CreateTaskInput): Promise<TaskItem> => {
      const created = await createTaskApi({
        title: input.title,
        description: input.description,
        required_capabilities: input.requiredCapabilities,
        priority: input.priority,
        assigned_agent_id: input.assignedAgentId,
      });
      await refreshWorkspace();
      pushNotification(
        `Task #${created.id} created`,
        created.title,
        "success"
      );
      return created;
    },
    [refreshWorkspace, pushNotification]
  );

  const updateTask = useCallback(
    async (
      taskId: number,
      updates: Partial<{
        title: string;
        description: string;
        requiredCapabilities: string[];
        priority: TaskPriority;
      }>
    ): Promise<TaskItem> => {
      const updated = await updateTaskApi(taskId, {
        title: updates.title,
        description: updates.description,
        required_capabilities: updates.requiredCapabilities,
        priority: updates.priority,
      });
      await refreshWorkspace();
      return updated;
    },
    [refreshWorkspace]
  );

  const deleteTask = useCallback(
    async (taskId: number): Promise<void> => {
      await deleteTaskApi(taskId);
      await refreshWorkspace();
      pushNotification(
        `Task #${taskId} deleted`,
        "Removed from database.",
        "warning"
      );
    },
    [refreshWorkspace, pushNotification]
  );

  const assignAgentToTask = useCallback(
    async (taskId: number, agentId: number): Promise<void> => {
      await assignTaskApi(taskId, agentId);
      await refreshWorkspace();
      pushNotification(
        `Agent assigned to Task #${taskId}`,
        "Task status updated in database.",
        "info"
      );
    },
    [refreshWorkspace, pushNotification]
  );

  const updateTaskStatus = useCallback(
    async (taskId: number, status: TaskStatus): Promise<void> => {
      await updateTaskStatusApi(taskId, status);
      await refreshWorkspace();
      pushNotification(
        `Task #${taskId} marked ${status}`,
        "Persisted in SQLite database.",
        "info"
      );
    },
    [refreshWorkspace, pushNotification]
  );

  const recordReputationUpdate = useCallback(
    async (
      agentId: number,
      scoreChange: number,
      reason: string,
      eventKey?: string
    ): Promise<void> => {
      await updateAgentReputationApi({
        agent_id: agentId,
        score_change: scoreChange,
        reason,
        event_key: eventKey,
      });
      await refreshWorkspace();
      pushNotification(
        "Reputation updated",
        "Recorded via controlled backend service.",
        "success"
      );
    },
    [refreshWorkspace, pushNotification]
  );

  const addSimulatedCommLog = useCallback(
    (
      fromAgentId: string,
      toAgentId: string,
      messageType: AgentCommLog["messageType"],
      content: string
    ) => {
      const newLog: AgentCommLog = {
        id: `msg-${Date.now()}`,
        fromAgentId,
        toAgentId,
        messageType,
        content: `[SIMULATED] ${content.trim()}`,
        timestamp: new Date().toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
        }),
      };
      setCommLogs((prev) => [newLog, ...prev]);
    },
    []
  );

  const markAllNotificationsRead = useCallback(() => {
    setNotifications((prev) => prev.map((n) => ({ ...n, read: true })));
  }, []);

  return (
    <BlockMindContext.Provider
      value={{
        currentUser,
        isAuthenticated: Boolean(currentUser),
        authLoading,
        dataLoading,
        apiError,
        agents,
        tasks,
        dashboardStats,
        dashboardActivity,
        dashboardPerformance,
        leaderboard,
        commLogs,
        explorerEvents,
        notifications,
        globalSearch,
        setGlobalSearch,
        login,
        register,
        logout,
        refreshWorkspace,
        createAgent,
        updateAgent,
        deleteAgent,
        createTask,
        updateTask,
        deleteTask,
        assignAgentToTask,
        updateTaskStatus,
        recordReputationUpdate,
        addSimulatedCommLog,
        markAllNotificationsRead,
      }}
    >
      {children}
    </BlockMindContext.Provider>
  );
}

export function useBlockMind(): BlockMindContextValue {
  const ctx = useContext(BlockMindContext);
  if (!ctx) {
    throw new Error("useBlockMind must be used within a BlockMindProvider");
  }
  return ctx;
}
