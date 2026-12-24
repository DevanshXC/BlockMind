export interface ModuleReadiness {
  database: string;
  llm_orchestration: string;
  blockchain: string;
}

export interface HealthResponse {
  status: string;
  app_name: string;
  environment: string;
  current_phase: string;
  database_dialect: string;
  database_connected: boolean;
  timestamp: string;
  modules: ModuleReadiness;
  notes: Record<string, string>;
}
