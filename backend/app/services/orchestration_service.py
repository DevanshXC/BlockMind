from datetime import datetime, timezone
from typing import List

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.agents.orchestrator import MultiAgentOrchestrator
from app.core.config import get_settings
from app.db.session import SessionLocal
from app.models.agent import Agent
from app.models.orchestration import (
    AgentMessage,
    MultiAgentExecution,
    OrchestrationSubtask,
)
from app.models.task import Task
from app.schemas.orchestration import OrchestrationExecuteRequest
from app.services.orchestration_events import event_bus


def _get_owned_execution(
    db: Session,
    execution_id: int,
    owner_id: int,
) -> MultiAgentExecution:
    execution = db.execute(
        select(MultiAgentExecution).where(MultiAgentExecution.id == execution_id)
    ).scalar_one_or_none()
    if execution is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Orchestration execution {execution_id} not found",
        )
    if execution.owner_id != owner_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not have permission to access this execution",
        )
    return execution


def create_execution_record(
    db: Session,
    owner_id: int,
    payload: OrchestrationExecuteRequest,
) -> MultiAgentExecution:
    """Validate user has agents, create parent Task and MultiAgentExecution record."""
    settings = get_settings()
    cleaned_req = payload.request.strip()
    if len(cleaned_req) < 5:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Request must be at least 5 characters",
        )
    if len(cleaned_req) > settings.llm_max_input_chars:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=f"Request exceeds max input limit ({settings.llm_max_input_chars} chars)",
        )

    has_agent = db.execute(
        select(Agent.id).where(Agent.owner_id == owner_id).limit(1)
    ).scalar_one_or_none()
    if has_agent is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Create at least one AI agent (or seed starter agents) before running multi-agent orchestration.",
        )

    parent_title = (payload.title or cleaned_req[:80]).strip()
    parent_task = Task(
        title=f"[Multi-Agent] {parent_title}"[:200],
        description=cleaned_req,
        required_capabilities=["Multi-Agent Collaboration"],
        owner_id=owner_id,
        priority="high",
        status="Pending",
    )
    db.add(parent_task)
    db.flush()

    execution = MultiAgentExecution(
        owner_id=owner_id,
        parent_task_id=parent_task.id,
        user_request=cleaned_req,
        status="Pending",
        human_approval_required=payload.require_human_approval,
    )
    db.add(execution)
    db.commit()
    db.refresh(execution)
    return execution


def run_execution_sync(db: Session, execution_id: int) -> MultiAgentExecution:
    orchestrator = MultiAgentOrchestrator(db=db)
    return orchestrator.run_execution(execution_id)


def run_execution_background(execution_id: int) -> None:
    """Execute orchestration on a dedicated database session in a background task."""
    with SessionLocal() as db:
        orchestrator = MultiAgentOrchestrator(db=db)
        orchestrator.run_execution(execution_id)


def list_executions(
    db: Session,
    owner_id: int,
    limit: int = 30,
) -> List[MultiAgentExecution]:
    stmt = (
        select(MultiAgentExecution)
        .where(MultiAgentExecution.owner_id == owner_id)
        .order_by(MultiAgentExecution.created_at.desc(), MultiAgentExecution.id.desc())
        .limit(limit)
    )
    return list(db.execute(stmt).scalars().all())


def get_execution_detail(
    db: Session,
    execution_id: int,
    owner_id: int,
) -> MultiAgentExecution:
    return _get_owned_execution(db, execution_id, owner_id)


def get_participating_agents(
    db: Session,
    execution_id: int,
    owner_id: int,
) -> List[Agent]:
    execution = _get_owned_execution(db, execution_id, owner_id)
    ids = execution.participating_agent_ids or []
    if not ids:
        return []
    stmt = select(Agent).where(Agent.id.in_(ids), Agent.owner_id == owner_id)
    return list(db.execute(stmt).scalars().all())


def get_execution_messages(
    db: Session,
    execution_id: int,
    owner_id: int,
) -> List[AgentMessage]:
    _get_owned_execution(db, execution_id, owner_id)
    stmt = (
        select(AgentMessage)
        .where(AgentMessage.execution_id == execution_id)
        .order_by(AgentMessage.id.asc())
    )
    return list(db.execute(stmt).scalars().all())


def get_execution_subtasks(
    db: Session,
    execution_id: int,
    owner_id: int,
) -> List[OrchestrationSubtask]:
    _get_owned_execution(db, execution_id, owner_id)
    stmt = (
        select(OrchestrationSubtask)
        .where(OrchestrationSubtask.execution_id == execution_id)
        .order_by(OrchestrationSubtask.id.asc())
    )
    return list(db.execute(stmt).scalars().all())


def cancel_execution(
    db: Session,
    execution_id: int,
    owner_id: int,
) -> MultiAgentExecution:
    execution = _get_owned_execution(db, execution_id, owner_id)
    if execution.status in ("Completed", "Failed", "Cancelled", "Timed Out"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Cannot cancel execution already in terminal status '{execution.status}'",
        )
    execution.cancel_requested = True
    if execution.status in ("Pending", "Awaiting Approval"):
        execution.status = "Cancelled"
        execution.completed_at = datetime.now(timezone.utc)
        if execution.parent_task_id:
            pt = db.execute(
                select(Task).where(Task.id == execution.parent_task_id)
            ).scalar_one_or_none()
            if pt:
                pt.status = "Failed"
    db.commit()
    db.refresh(execution)
    event_bus.publish(execution.id, "execution_cancelled", {"status": execution.status})
    return execution


def approve_execution(
    db: Session,
    execution_id: int,
    owner_id: int,
    approved: bool,
) -> MultiAgentExecution:
    execution = _get_owned_execution(db, execution_id, owner_id)
    if execution.status != "Awaiting Approval":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Execution is not awaiting human approval",
        )
    execution.human_approved = approved
    if not approved:
        execution.status = "Cancelled"
        execution.error_message = "Rejected during human approval gate."
        execution.completed_at = datetime.now(timezone.utc)
    else:
        execution.status = "Pending"
    db.commit()
    db.refresh(execution)
    return execution
