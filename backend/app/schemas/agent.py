from datetime import datetime
from typing import List, Optional
from pydantic import BaseModel, ConfigDict, Field


class AgentCreate(BaseModel):
    name: str = Field(..., min_length=3, max_length=120)
    description: str = Field(..., min_length=10, max_length=2000)
    role: str = Field(..., min_length=2, max_length=64)
    capabilities: List[str] = Field(..., min_length=1)
    system_prompt: str = Field(..., min_length=10, max_length=4000)
    llm_provider: str = Field(default="gemini", pattern="^(gemini|openai)$")
    llm_model: str = Field(default="gemini-2.5-flash", min_length=2, max_length=64)
    status: str = Field(default="active", pattern="^(active|busy|idle|offline)$")


class AgentUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=3, max_length=120)
    description: Optional[str] = Field(default=None, min_length=10, max_length=2000)
    role: Optional[str] = Field(default=None, min_length=2, max_length=64)
    capabilities: Optional[List[str]] = Field(default=None, min_length=1)
    system_prompt: Optional[str] = Field(default=None, min_length=10, max_length=4000)
    llm_provider: Optional[str] = Field(default=None, pattern="^(gemini|openai)$")
    llm_model: Optional[str] = Field(default=None, min_length=2, max_length=64)
    status: Optional[str] = Field(default=None, pattern="^(active|busy|idle|offline)$")


class AgentRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    owner_id: int
    name: str
    description: str
    role: str
    capabilities: List[str]
    system_prompt: str
    llm_provider: str
    llm_model: str
    status: str
    reputation_score: float
    tasks_completed: int
    blockchain_agent_id: Optional[int] = None
    wallet_address: Optional[str] = None
    contract_address: Optional[str] = None
    registration_tx_hash: Optional[str] = None
    blockchain_network: Optional[str] = None
    created_at: datetime


class AgentListResponse(BaseModel):
    items: List[AgentRead]
    total: int
    limit: int
    offset: int


class AgentActivityRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    agent_id: int
    action: str
    outcome: str
    created_at: datetime
