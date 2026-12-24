from datetime import datetime
from typing import Any, Dict, List, Literal, Optional
from pydantic import BaseModel, ConfigDict, Field


AgentMessageType = Literal[
    "TASK_ASSIGNMENT",
    "TASK_UPDATE",
    "INFORMATION_SHARING",
    "RESULT_SUBMISSION",
    "REVIEW_REQUEST",
    "REVIEW_RESPONSE",
    "ERROR_REPORT",
]


class OrchestrationExecuteRequest(BaseModel):
    request: str = Field(..., min_length=5, max_length=4000)
    title: Optional[str] = Field(default=None, max_length=200)
    require_human_approval: bool = False
    run_in_background: bool = True


class OrchestrationApprovalRequest(BaseModel):
    approved: bool
    note: Optional[str] = Field(default=None, max_length=500)


class SubtaskPlanItem(BaseModel):
    subtask_key: str = Field(..., min_length=2, max_length=64)
    title: str = Field(..., min_length=3, max_length=200)
    description: str = Field(..., min_length=5, max_length=2000)
    target_role: str = Field(..., min_length=2, max_length=64)
    required_capabilities: List[str] = Field(default_factory=list)
    depends_on: List[str] = Field(default_factory=list)
    requires_review: bool = True


class DecompositionPlan(BaseModel):
    analysis: str
    requires_multi_agent: bool = True
    sensitive_operation_detected: bool = False
    subtasks: List[SubtaskPlanItem] = Field(..., min_length=1, max_length=6)


class AgentMessageSchema(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    execution_id: int
    sender_agent_id: Optional[int]
    receiver_agent_id: Optional[int]
    task_id: Optional[int]
    message_type: str
    content: str
    execution_status: str
    created_at: datetime


class SubtaskRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    execution_id: int
    linked_task_id: Optional[int]
    subtask_key: str
    title: str
    description: str
    required_role: str
    required_capabilities: List[str]
    assigned_agent_id: Optional[int]
    depends_on: List[str]
    execution_mode: str
    status: str
    retry_count: int
    output: Optional[str] = None
    review_status: Optional[str] = None
    review_reason: Optional[str] = None
    created_at: datetime
    updated_at: datetime


class ParticipatingAgentRead(BaseModel):
    id: int
    name: str
    role: str
    status: str
    llm_provider: str
    llm_model: str
    reputation_score: float


class ExecutionSummaryRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    owner_id: int
    parent_task_id: Optional[int]
    coordinator_agent_id: Optional[int]
    user_request: str
    status: str
    total_executions: int
    human_approval_required: bool
    human_approved: Optional[bool]
    cancel_requested: bool
    created_at: datetime
    started_at: Optional[datetime]
    completed_at: Optional[datetime]


class ExecutionDetailRead(ExecutionSummaryRead):
    execution_plan: Optional[Dict[str, Any]] = None
    shared_context: Dict[str, Any] = Field(default_factory=dict)
    participating_agent_ids: List[int] = Field(default_factory=list)
    review_summary: Optional[Dict[str, Any]] = None
    final_output: Optional[str] = None
    error_message: Optional[str] = None
    token_usage: Optional[Dict[str, Any]] = None
    subtasks: List[SubtaskRead] = Field(default_factory=list)
    messages: List[AgentMessageSchema] = Field(default_factory=list)


class ExecutionResultRead(BaseModel):
    execution_id: int
    status: str
    final_output: Optional[str]
    error_message: Optional[str]
    review_summary: Optional[Dict[str, Any]] = None
    token_usage: Optional[Dict[str, Any]] = None
    completed_at: Optional[datetime]
