from datetime import datetime
from typing import Dict
from pydantic import BaseModel


class ModuleReadiness(BaseModel):
    database: str
    llm_orchestration: str
    blockchain: str


class HealthResponse(BaseModel):
    status: str
    app_name: str
    environment: str
    current_phase: str
    database_dialect: str
    database_connected: bool
    timestamp: datetime
    modules: ModuleReadiness
    notes: Dict[str, str]
