import asyncio
from typing import List

from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    Query,
    WebSocket,
    WebSocketDisconnect,
    status,
)
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.dependencies import get_current_user
from app.core.security import decode_access_token
from app.db.session import SessionLocal, get_db
from app.models.orchestration import MultiAgentExecution
from app.models.user import User
from app.schemas.orchestration import (
    AgentMessageSchema,
    ExecutionDetailRead,
    ExecutionResultRead,
    ExecutionSummaryRead,
    OrchestrationApprovalRequest,
    OrchestrationExecuteRequest,
    ParticipatingAgentRead,
    SubtaskRead,
)
from app.services import orchestration_service
from app.services.orchestration_events import event_bus

router = APIRouter(tags=["Multi-Agent Orchestration"])


@router.post(
    "/api/orchestration/execute",
    response_model=ExecutionDetailRead,
    status_code=status.HTTP_202_ACCEPTED,
    summary="Start a LangGraph multi-agent orchestration execution",
)
def execute_multi_agent_task(
    payload: OrchestrationExecuteRequest,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> ExecutionDetailRead:
    execution = orchestration_service.create_execution_record(
        db=db,
        owner_id=current_user.id,
        payload=payload,
    )
    if payload.run_in_background:
        background_tasks.add_task(
            orchestration_service.run_execution_background,
            execution.id,
        )
    else:
        execution = orchestration_service.run_execution_sync(db, execution.id)

    return ExecutionDetailRead.model_validate(execution)


@router.get(
    "/api/orchestration",
    response_model=List[ExecutionSummaryRead],
    summary="List multi-agent execution history for current user",
)
def list_orchestration_history(
    limit: int = Query(default=30, ge=1, le=100),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> List[ExecutionSummaryRead]:
    items = orchestration_service.list_executions(db, current_user.id, limit=limit)
    return [ExecutionSummaryRead.model_validate(item) for item in items]


@router.get(
    "/api/orchestration/{execution_id}",
    response_model=ExecutionDetailRead,
    summary="Retrieve full details of a multi-agent execution",
)
def get_execution_detail(
    execution_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> ExecutionDetailRead:
    execution = orchestration_service.get_execution_detail(
        db, execution_id, current_user.id
    )
    return ExecutionDetailRead.model_validate(execution)


@router.get(
    "/api/orchestration/{execution_id}/agents",
    response_model=List[ParticipatingAgentRead],
    summary="Retrieve participating agents for an execution",
)
def get_execution_agents(
    execution_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> List[ParticipatingAgentRead]:
    agents = orchestration_service.get_participating_agents(
        db, execution_id, current_user.id
    )
    return [
        ParticipatingAgentRead(
            id=a.id,
            name=a.name,
            role=a.role,
            status=a.status,
            llm_provider=a.llm_provider,
            llm_model=a.llm_model,
            reputation_score=a.reputation_score,
        )
        for a in agents
    ]


@router.get(
    "/api/orchestration/{execution_id}/messages",
    response_model=List[AgentMessageSchema],
    summary="Retrieve structured inter-agent communication messages",
)
def get_execution_messages(
    execution_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> List[AgentMessageSchema]:
    msgs = orchestration_service.get_execution_messages(
        db, execution_id, current_user.id
    )
    return [AgentMessageSchema.model_validate(m) for m in msgs]


@router.get(
    "/api/orchestration/{execution_id}/subtasks",
    response_model=List[SubtaskRead],
    summary="Retrieve decomposed subtasks and review status",
)
def get_execution_subtasks(
    execution_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> List[SubtaskRead]:
    subs = orchestration_service.get_execution_subtasks(
        db, execution_id, current_user.id
    )
    return [SubtaskRead.model_validate(s) for s in subs]


@router.post(
    "/api/orchestration/{execution_id}/cancel",
    response_model=ExecutionSummaryRead,
    summary="Cancel a running or pending orchestration execution",
)
def cancel_execution(
    execution_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> ExecutionSummaryRead:
    execution = orchestration_service.cancel_execution(
        db, execution_id, current_user.id
    )
    return ExecutionSummaryRead.model_validate(execution)


@router.post(
    "/api/orchestration/{execution_id}/approve",
    response_model=ExecutionDetailRead,
    summary="Approve or reject an execution awaiting human approval",
)
def approve_execution(
    execution_id: int,
    payload: OrchestrationApprovalRequest,
    background_tasks: BackgroundTasks,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> ExecutionDetailRead:
    execution = orchestration_service.approve_execution(
        db=db,
        execution_id=execution_id,
        owner_id=current_user.id,
        approved=payload.approved,
    )
    if payload.approved:
        background_tasks.add_task(
            orchestration_service.run_execution_background,
            execution.id,
        )
    return ExecutionDetailRead.model_validate(execution)


@router.get(
    "/api/orchestration/{execution_id}/result",
    response_model=ExecutionResultRead,
    summary="Retrieve final combined output for an orchestration execution",
)
def get_execution_result(
    execution_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> ExecutionResultRead:
    execution = orchestration_service.get_execution_detail(
        db, execution_id, current_user.id
    )
    return ExecutionResultRead(
        execution_id=execution.id,
        status=execution.status,
        final_output=execution.final_output,
        error_message=execution.error_message,
        review_summary=execution.review_summary,
        token_usage=execution.token_usage,
        completed_at=execution.completed_at,
    )


@router.websocket("/ws/orchestration/{execution_id}")
async def orchestration_websocket(
    websocket: WebSocket,
    execution_id: int,
    token: str = Query(default=""),
    db: Session = Depends(get_db),
) -> None:
    """Stream real-time orchestration state updates to the authenticated owner."""
    try:
        payload = decode_access_token(token)
        user_id = int(payload["sub"])
    except Exception:
        await websocket.close(code=1008)
        return

    execution = db.execute(
        select(MultiAgentExecution).where(
            MultiAgentExecution.id == execution_id,
            MultiAgentExecution.owner_id == user_id,
        )
    ).scalar_one_or_none()
    if execution is None:
        db.close()
        await websocket.close(code=1008)
        return
    initial_status = execution.status
    db.close()

    await websocket.accept()
    sub = event_bus.subscribe(execution_id)
    try:
        await websocket.send_json(
            {
                "event": "connected",
                "execution_id": execution_id,
                "data": {"status": initial_status},
            }
        )
        _, queue = sub
        while True:
            try:
                event = await asyncio.wait_for(queue.get(), timeout=15.0)
                await websocket.send_json(event)
                if event.get("event") in (
                    "execution_completed",
                    "execution_failed",
                    "execution_cancelled",
                ):
                    break
            except asyncio.TimeoutError:
                await websocket.send_json(
                    {"event": "heartbeat", "execution_id": execution_id, "data": {}}
                )
    except WebSocketDisconnect:
        pass
    finally:
        event_bus.unsubscribe(execution_id, sub)
