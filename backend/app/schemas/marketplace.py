from datetime import datetime
from typing import List, Optional
from pydantic import BaseModel, ConfigDict, Field

TASK_CATEGORIES = (
    "Research",
    "Software Development",
    "Cybersecurity",
    "Financial Analysis",
    "Data Analysis",
    "General AI Tasks",
)

TASK_COMPLEXITIES = ("low", "medium", "high", "critical")
ASSIGNMENT_MODES = ("manual", "auto", "multi_agent")


class MarketplaceAgentRead(BaseModel):
    id: int
    name: str
    role: str
    description: str
    capabilities: List[str]
    status: str
    reputation_score: float
    tasks_completed: int
    success_rate: float
    executions_count: int
    llm_provider: str
    llm_model: str
    blockchain_agent_id: Optional[int] = None
    wallet_address: Optional[str] = None
    blockchain_network: Optional[str] = None
    created_at: datetime


class MatchAgentsRequest(BaseModel):
    title: str = Field(..., min_length=3, max_length=200)
    description: str = Field(..., min_length=10, max_length=4000)
    category: str = Field(default="General AI Tasks")
    required_skills: List[str] = Field(default_factory=list)
    complexity: str = Field(default="medium", pattern="^(low|medium|high|critical)$")
    task_id: Optional[int] = None


class AgentMatchRecommendation(BaseModel):
    agent_id: int
    agent_name: str
    role: str
    status: str
    total_score: float
    skill_score: float
    reputation_score: float
    availability_score: float
    performance_score: float
    explanation: str
    recommended_for_multi_agent: bool


class MatchAgentsResponse(BaseModel):
    extracted_skills: List[str]
    recommended_multi_agent: bool
    recommendations: List[AgentMatchRecommendation]


class TaskBudgetInput(BaseModel):
    amount: Optional[float] = Field(default=None, ge=0)
    currency: str = Field(default="CREDITS", max_length=24)


class TaskBudgetRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    amount: Optional[float] = None
    currency: str
    payment_status: str
    tx_reference: Optional[str] = None


class MarketplaceTaskCreate(BaseModel):
    title: str = Field(..., min_length=3, max_length=200)
    description: str = Field(..., min_length=10, max_length=4000)
    category: str = Field(
        default="General AI Tasks",
        pattern="^(Research|Software Development|Cybersecurity|Financial Analysis|Data Analysis|General AI Tasks)$",
    )
    required_skills: List[str] = Field(..., min_length=1)
    complexity: str = Field(default="medium", pattern="^(low|medium|high|critical)$")
    expected_deliverables: str = Field(..., min_length=5, max_length=2000)
    deadline: Optional[datetime] = None
    assignment_mode: str = Field(default="auto", pattern="^(manual|auto|multi_agent)$")
    preferred_agent_id: Optional[int] = None
    budget: Optional[TaskBudgetInput] = None
    publish_immediately: bool = True


class MarketplaceTaskUpdate(BaseModel):
    title: Optional[str] = Field(default=None, min_length=3, max_length=200)
    description: Optional[str] = Field(default=None, min_length=10, max_length=4000)
    category: Optional[str] = Field(
        default=None,
        pattern="^(Research|Software Development|Cybersecurity|Financial Analysis|Data Analysis|General AI Tasks)$",
    )
    required_skills: Optional[List[str]] = Field(default=None, min_length=1)
    complexity: Optional[str] = Field(default=None, pattern="^(low|medium|high|critical)$")
    expected_deliverables: Optional[str] = Field(default=None, min_length=5, max_length=2000)
    deadline: Optional[datetime] = None
    budget: Optional[TaskBudgetInput] = None


class MarketplaceAssignRequest(BaseModel):
    agent_id: Optional[int] = None
    auto_match: bool = False
    multi_agent: bool = False
    collaborator_agent_ids: List[int] = Field(default_factory=list)


class SubmitResultRequest(BaseModel):
    content: str = Field(..., min_length=10, max_length=20000)
    summary: Optional[str] = Field(default=None, max_length=1000)


class ExecuteMarketplaceTaskRequest(BaseModel):
    run_in_background: bool = False
    require_human_approval: bool = False


class ReviewTaskRequest(BaseModel):
    use_ai_reviewer: bool = True
    comments: Optional[str] = Field(default=None, max_length=2000)


class ApproveTaskRequest(BaseModel):
    comments: str = Field(default="Approved by task creator", min_length=3, max_length=2000)
    score_delta: int = Field(default=5, ge=1, le=25)
    tx_hash: Optional[str] = Field(default=None, max_length=128)


class RevisionRequest(BaseModel):
    comments: str = Field(..., min_length=5, max_length=2000)


class TaskAssignmentRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    agent_id: int
    assignment_type: str
    status: str
    match_score: float
    match_reason: str
    assigned_at: datetime
    accepted_at: Optional[datetime] = None


class TaskDeliverableRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    submitted_by_agent_id: Optional[int]
    version: int
    content: str
    summary: str
    result_hash: str
    execution_mode: str
    created_at: datetime


class TaskReviewRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    deliverable_id: int
    reviewer_type: str
    reviewer_agent_id: Optional[int]
    reviewer_user_id: Optional[int]
    decision: str
    quality_score: float
    comments: str
    verified_onchain: bool
    tx_hash: Optional[str] = None
    created_at: datetime


class TaskStatusHistoryRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    from_status: Optional[str]
    to_status: str
    changed_by_user_id: Optional[int]
    note: str
    created_at: datetime


class BlockchainTaskRefRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    event_type: str
    blockchain_task_id: Optional[int]
    tx_hash: Optional[str]
    block_number: Optional[int]
    network: Optional[str]
    result_hash: Optional[str]
    status: str
    error_message: Optional[str] = None
    created_at: datetime


class MarketplaceTaskRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    owner_id: int
    linked_task_id: Optional[int] = None
    execution_id: Optional[int] = None
    title: str
    description: str
    category: str
    required_skills: List[str]
    complexity: str
    expected_deliverables: str
    deadline: Optional[datetime] = None
    assignment_mode: str
    preferred_agent_id: Optional[int] = None
    assigned_agent_id: Optional[int] = None
    status: str
    blockchain_task_id: Optional[int] = None
    blockchain_tx_hash: Optional[str] = None
    blockchain_network: Optional[str] = None
    result_hash: Optional[str] = None
    created_at: datetime
    updated_at: datetime
    budget: Optional[TaskBudgetRead] = None
    assignments: List[TaskAssignmentRead] = Field(default_factory=list)
    deliverables: List[TaskDeliverableRead] = Field(default_factory=list)
    reviews: List[TaskReviewRead] = Field(default_factory=list)
    status_history: List[TaskStatusHistoryRead] = Field(default_factory=list)
    blockchain_refs: List[BlockchainTaskRefRead] = Field(default_factory=list)


class MarketplaceSummaryResponse(BaseModel):
    total_agents: int
    active_agents: int
    total_tasks: int
    published_tasks: int
    in_progress_tasks: int
    completed_tasks: int
    needs_review_tasks: int
    verified_onchain_tasks: int
    popular_categories: List[dict]
