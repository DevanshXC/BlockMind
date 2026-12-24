from datetime import datetime
from typing import List, Optional
from pydantic import BaseModel


class DashboardStatsResponse(BaseModel):
    total_agents: int
    active_agents: int
    total_tasks: int
    completed_tasks: int
    pending_tasks: int
    average_reputation: float


class DashboardActivityItem(BaseModel):
    id: int
    agent_id: int
    agent_name: str
    action: str
    outcome: str
    created_at: datetime


class DashboardPerformanceItem(BaseModel):
    agent_id: int
    name: str
    role: str
    reputation_score: float
    tasks_completed: int
    assigned_tasks_count: int
    status: str


class DashboardActivityResponse(BaseModel):
    items: List[DashboardActivityItem]


class DashboardPerformanceResponse(BaseModel):
    items: List[DashboardPerformanceItem]
    note: Optional[str] = None
