from datetime import datetime
from typing import List, Optional
from pydantic import BaseModel, ConfigDict, Field


class ReputationUpdateRequest(BaseModel):
    agent_id: int = Field(..., gt=0)
    score_change: float = Field(..., ge=-25.0, le=25.0)
    reason: str = Field(..., min_length=3, max_length=255)
    event_key: Optional[str] = Field(default=None, min_length=3, max_length=128)


class ReputationLogRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    agent_id: int
    score_change: float
    reason: str
    event_key: Optional[str]
    created_at: datetime


class AgentReputationSummary(BaseModel):
    agent_id: int
    agent_name: str
    role: str
    reputation_score: float
    tasks_completed: int
    is_blockchain_verified: bool = False
    verification_note: str = (
        "Controlled backend reputation record (on-chain verification activates in Phase 6)"
    )


class ReputationLeaderboardResponse(BaseModel):
    items: List[AgentReputationSummary]
