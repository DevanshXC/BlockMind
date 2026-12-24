from typing import List, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy.orm import Session

from app.core.dependencies import get_current_user
from app.core.rate_limit import rate_limit_dependency
from app.db.session import get_db
from app.models.user import User
from app.schemas.marketplace import (
    ApproveTaskRequest,
    ExecuteMarketplaceTaskRequest,
    MarketplaceAgentRead,
    MarketplaceAssignRequest,
    MarketplaceSummaryResponse,
    MarketplaceTaskCreate,
    MarketplaceTaskRead,
    MarketplaceTaskUpdate,
    MatchAgentsRequest,
    MatchAgentsResponse,
    ReviewTaskRequest,
    RevisionRequest,
    SubmitResultRequest,
)
from app.schemas.orchestration import ExecutionDetailRead, SubtaskRead
from app.services import marketplace_service, matching_engine, orchestration_service

router = APIRouter(prefix="/api/marketplace", tags=["Decentralised Task Marketplace"])


@router.get(
    "/summary",
    response_model=MarketplaceSummaryResponse,
    summary="Retrieve marketplace overview statistics and popular categories",
)
def get_marketplace_summary(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> MarketplaceSummaryResponse:
    return marketplace_service.get_marketplace_summary(db, current_user.id)


@router.get(
    "/agents",
    response_model=List[MarketplaceAgentRead],
    summary="Discover AI agents with search, category, skill, availability, and reputation sorting",
)
def list_marketplace_agents(
    search: Optional[str] = Query(default=None),
    category: Optional[str] = Query(default=None),
    skill: Optional[str] = Query(default=None),
    agent_status: Optional[str] = Query(default=None, alias="status"),
    sort_by: str = Query(default="reputation_desc"),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> List[MarketplaceAgentRead]:
    return marketplace_service.list_marketplace_agents(
        db=db,
        owner_id=current_user.id,
        search=search,
        category=category,
        skill=skill,
        agent_status=agent_status,
        sort_by=sort_by,
    )


@router.get(
    "/agents/{agent_id}",
    response_model=MarketplaceAgentRead,
    summary="Retrieve detailed marketplace profile for an owned agent",
)
def get_marketplace_agent(
    agent_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> MarketplaceAgentRead:
    return marketplace_service.get_marketplace_agent(db, current_user.id, agent_id)


@router.post(
    "/match-agents",
    response_model=MatchAgentsResponse,
    summary="Run intelligent agent matching engine on a task description",
)
def match_agents(
    payload: MatchAgentsRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> MatchAgentsResponse:
    return matching_engine.compute_agent_recommendations(
        db=db,
        owner_id=current_user.id,
        title=payload.title,
        description=payload.description,
        category=payload.category,
        required_skills=payload.required_skills,
        complexity=payload.complexity,
        task_id=payload.task_id,
    )


@router.get(
    "/tasks",
    response_model=List[MarketplaceTaskRead],
    summary="List marketplace tasks with filtering",
)
def list_marketplace_tasks(
    search: Optional[str] = Query(default=None),
    category: Optional[str] = Query(default=None),
    task_status: Optional[str] = Query(default=None, alias="status"),
    complexity: Optional[str] = Query(default=None),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> List[MarketplaceTaskRead]:
    tasks = marketplace_service.list_marketplace_tasks(
        db=db,
        owner_id=current_user.id,
        search=search,
        category=category,
        task_status=task_status,
        complexity=complexity,
    )
    return [MarketplaceTaskRead.model_validate(t) for t in tasks]


@router.post(
    "/tasks",
    response_model=MarketplaceTaskRead,
    status_code=status.HTTP_201_CREATED,
    summary="Create and optionally publish a marketplace task",
)
def create_marketplace_task(
    payload: MarketplaceTaskCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> MarketplaceTaskRead:
    task = marketplace_service.create_marketplace_task(db, current_user.id, payload)
    return MarketplaceTaskRead.model_validate(task)


@router.get(
    "/tasks/{task_id}",
    response_model=MarketplaceTaskRead,
    summary="Retrieve full marketplace task details",
)
def get_marketplace_task(
    task_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> MarketplaceTaskRead:
    task = marketplace_service.get_marketplace_task(db, current_user.id, task_id)
    return MarketplaceTaskRead.model_validate(task)


@router.put(
    "/tasks/{task_id}",
    response_model=MarketplaceTaskRead,
    summary="Update a CREATED or PUBLISHED marketplace task",
)
def update_marketplace_task(
    task_id: int,
    payload: MarketplaceTaskUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> MarketplaceTaskRead:
    task = marketplace_service.update_marketplace_task(
        db, current_user.id, task_id, payload
    )
    return MarketplaceTaskRead.model_validate(task)


@router.delete(
    "/tasks/{task_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete an owned marketplace task",
)
def delete_marketplace_task(
    task_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> Response:
    marketplace_service.delete_marketplace_task(db, current_user.id, task_id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/tasks/{task_id}/publish",
    response_model=MarketplaceTaskRead,
    summary="Publish a CREATED task to the marketplace",
)
def publish_task(
    task_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> MarketplaceTaskRead:
    task = marketplace_service.publish_marketplace_task(db, current_user.id, task_id)
    return MarketplaceTaskRead.model_validate(task)


@router.get(
    "/tasks/{task_id}/recommendations",
    response_model=MatchAgentsResponse,
    summary="Generate intelligent agent recommendations for an existing task",
)
def get_task_recommendations(
    task_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> MatchAgentsResponse:
    task = marketplace_service.get_marketplace_task(db, current_user.id, task_id)
    return matching_engine.compute_agent_recommendations(
        db=db,
        owner_id=current_user.id,
        title=task.title,
        description=task.description,
        category=task.category,
        required_skills=task.required_skills,
        complexity=task.complexity,
        task_id=task.id,
    )


@router.post(
    "/tasks/{task_id}/assign",
    response_model=MarketplaceTaskRead,
    summary="Assign an agent manually, automatically, or in multi-agent mode",
)
def assign_task(
    task_id: int,
    payload: MarketplaceAssignRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> MarketplaceTaskRead:
    task = marketplace_service.assign_marketplace_task(
        db, current_user.id, task_id, payload
    )
    return MarketplaceTaskRead.model_validate(task)


@router.post(
    "/tasks/{task_id}/accept",
    response_model=MarketplaceTaskRead,
    summary="Accept a task assignment on behalf of the assigned agent",
)
def accept_task(
    task_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> MarketplaceTaskRead:
    task = marketplace_service.accept_marketplace_task(db, current_user.id, task_id)
    return MarketplaceTaskRead.model_validate(task)


@router.post(
    "/tasks/{task_id}/start",
    response_model=MarketplaceTaskRead,
    summary="Transition an accepted task to IN_PROGRESS",
)
def start_task(
    task_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> MarketplaceTaskRead:
    task = marketplace_service.start_marketplace_task(db, current_user.id, task_id)
    return MarketplaceTaskRead.model_validate(task)


@router.post(
    "/tasks/{task_id}/cancel",
    response_model=MarketplaceTaskRead,
    summary="Cancel a marketplace task",
)
def cancel_task(
    task_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> MarketplaceTaskRead:
    task = marketplace_service.cancel_marketplace_task(db, current_user.id, task_id)
    return MarketplaceTaskRead.model_validate(task)


@router.post(
    "/tasks/{task_id}/execute",
    response_model=MarketplaceTaskRead,
    summary="Execute assigned single-agent or multi-agent workflow for a task",
)
def execute_task(
    task_id: int,
    payload: ExecuteMarketplaceTaskRequest = ExecuteMarketplaceTaskRequest(),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> MarketplaceTaskRead:
    task = marketplace_service.execute_marketplace_task(
        db=db,
        owner_id=current_user.id,
        task_id=task_id,
        require_human_approval=payload.require_human_approval,
    )
    return MarketplaceTaskRead.model_validate(task)


@router.get(
    "/tasks/{task_id}/execution",
    response_model=ExecutionDetailRead,
    summary="Retrieve multi-agent orchestration execution details for a task",
)
def get_task_execution(
    task_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> ExecutionDetailRead:
    task = marketplace_service.get_marketplace_task(db, current_user.id, task_id)
    if task.execution_id is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No multi-agent execution associated with this task yet.",
        )
    execution = orchestration_service.get_execution_detail(
        db, task.execution_id, current_user.id
    )
    return ExecutionDetailRead.model_validate(execution)


@router.get(
    "/tasks/{task_id}/subtasks",
    response_model=List[SubtaskRead],
    summary="Retrieve decomposed subtasks for a multi-agent marketplace task",
)
def get_task_subtasks(
    task_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> List[SubtaskRead]:
    task = marketplace_service.get_marketplace_task(db, current_user.id, task_id)
    if task.execution_id is None:
        return []
    subs = orchestration_service.get_execution_subtasks(
        db, task.execution_id, current_user.id
    )
    return [SubtaskRead.model_validate(s) for s in subs]


@router.post(
    "/tasks/{task_id}/submit-result",
    response_model=MarketplaceTaskRead,
    summary="Submit a deliverable result with cryptographic hash",
)
def submit_result(
    task_id: int,
    payload: SubmitResultRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> MarketplaceTaskRead:
    task = marketplace_service.submit_marketplace_result(
        db, current_user.id, task_id, payload
    )
    return MarketplaceTaskRead.model_validate(task)


@router.post(
    "/tasks/{task_id}/review",
    response_model=MarketplaceTaskRead,
    summary="Run quality & security QA assessment on submitted deliverable",
)
def review_task(
    task_id: int,
    payload: ReviewTaskRequest = ReviewTaskRequest(),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> MarketplaceTaskRead:
    task = marketplace_service.review_marketplace_task(
        db, current_user.id, task_id, payload
    )
    return MarketplaceTaskRead.model_validate(task)


@router.post(
    "/tasks/{task_id}/approve",
    response_model=MarketplaceTaskRead,
    summary="Human creator approval verifying deliverable, updating blockchain & reputation",
)
def approve_task(
    task_id: int,
    payload: ApproveTaskRequest = ApproveTaskRequest(),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> MarketplaceTaskRead:
    task = marketplace_service.approve_marketplace_task(
        db, current_user.id, task_id, payload
    )
    return MarketplaceTaskRead.model_validate(task)


@router.post(
    "/tasks/{task_id}/request-revision",
    response_model=MarketplaceTaskRead,
    summary="Request revision on a submitted or reviewed deliverable",
)
def request_revision(
    task_id: int,
    payload: RevisionRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> MarketplaceTaskRead:
    task = marketplace_service.request_task_revision(
        db, current_user.id, task_id, payload.comments
    )
    return MarketplaceTaskRead.model_validate(task)


@router.get(
    "/tasks/{task_id}/verification",
    summary="Retrieve deliverables, AI reviews, human verification, and blockchain references",
)
def get_task_verification(
    task_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    task = marketplace_service.get_marketplace_task(db, current_user.id, task_id)
    read = MarketplaceTaskRead.model_validate(task)
    return {
        "task_id": read.id,
        "status": read.status,
        "result_hash": read.result_hash,
        "deliverables": read.deliverables,
        "reviews": read.reviews,
        "blockchain_refs": read.blockchain_refs,
    }


@router.post(
    "/tasks/{task_id}/reconcile-blockchain",
    response_model=MarketplaceTaskRead,
    dependencies=[Depends(rate_limit_dependency("mp_reconcile", max_requests=30, window_seconds=60))],
    summary="Reconcile pending or failed on-chain references once RPC node is available",
)
def reconcile_task_blockchain(
    task_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> MarketplaceTaskRead:
    task = marketplace_service.reconcile_marketplace_task_blockchain(
        db, current_user.id, task_id
    )
    return MarketplaceTaskRead.model_validate(task)
