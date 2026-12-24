from datetime import datetime
from typing import List, Optional
from pydantic import BaseModel, ConfigDict, Field


ALLOWED_TASK_PRIORITIES = ("low", "medium", "high", "critical")
ALLOWED_TASK_STATUSES = ("Pending", "Assigned", "In Progress", "Completed", "Failed")


class TaskCreate(BaseModel):
    title: str = Field(..., min_length=3, max_length=200)
    description: str = Field(..., min_length=10, max_length=4000)
    required_capabilities: List[str] = Field(..., min_length=1)
    priority: str = Field(default="medium", pattern="^(low|medium|high|critical)$")
    assigned_agent_id: Optional[int] = None


class TaskUpdate(BaseModel):
    title: Optional[str] = Field(default=None, min_length=3, max_length=200)
    description: Optional[str] = Field(default=None, min_length=10, max_length=4000)
    required_capabilities: Optional[List[str]] = Field(default=None, min_length=1)
    priority: Optional[str] = Field(default=None, pattern="^(low|medium|high|critical)$")


class TaskAssignRequest(BaseModel):
    agent_id: int = Field(..., gt=0)


class TaskStatusUpdateRequest(BaseModel):
    status: str = Field(
        ...,
        pattern="^(Pending|Assigned|In Progress|Completed|Failed)$",
    )


class TaskRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    title: str
    description: str
    required_capabilities: List[str]
    assigned_agent_id: Optional[int]
    owner_id: int
    priority: str
    status: str
    blockchain_task_id: Optional[int] = None
    result_hash: Optional[str] = None
    verification_status: Optional[str] = None
    blockchain_tx_hash: Optional[str] = None
    blockchain_network: Optional[str] = None
    created_at: datetime
    updated_at: datetime


class TaskListResponse(BaseModel):
    items: List[TaskRead]
    total: int
    limit: int
    offset: int
