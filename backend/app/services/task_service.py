from typing import List, Optional, Tuple

from fastapi import HTTPException, status
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.models.agent import Agent, AgentActivityLog
from app.models.task import Task
from app.schemas.task import TaskCreate, TaskUpdate
from app.utils.validators import normalize_capabilities, validate_task_status


def _get_owned_task(db: Session, task_id: int, owner_id: int) -> Task:
    """Fetch a task by ID and enforce owner isolation."""
    task = db.execute(select(Task).where(Task.id == task_id)).scalar_one_or_none()
    if task is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Task {task_id} not found",
        )
    if task.owner_id != owner_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not have permission to access this task",
        )
    return task


def _validate_owned_agent(db: Session, agent_id: int, owner_id: int) -> Agent:
    """Ensure the assigned agent exists and belongs to the same owner."""
    agent = db.execute(select(Agent).where(Agent.id == agent_id)).scalar_one_or_none()
    if agent is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Agent {agent_id} not found",
        )
    if agent.owner_id != owner_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Cannot assign an agent belonging to another user",
        )
    return agent


def create_task(db: Session, owner_id: int, payload: TaskCreate) -> Task:
    """Create a task; if assigned_agent_id is given, status starts as Assigned (never Completed)."""
    capabilities = normalize_capabilities(payload.required_capabilities)
    assigned_agent: Optional[Agent] = None
    initial_status = "Pending"

    if payload.assigned_agent_id is not None:
        assigned_agent = _validate_owned_agent(db, payload.assigned_agent_id, owner_id)
        initial_status = "Assigned"

    task = Task(
        title=payload.title.strip(),
        description=payload.description.strip(),
        required_capabilities=capabilities,
        assigned_agent_id=assigned_agent.id if assigned_agent else None,
        owner_id=owner_id,
        priority=payload.priority,
        status=initial_status,
    )
    db.add(task)
    db.flush()

    if assigned_agent is not None:
        db.add(
            AgentActivityLog(
                agent_id=assigned_agent.id,
                action=f"Assigned to Task #{task.id}: {task.title}",
                outcome="info",
            )
        )

    db.commit()
    db.refresh(task)
    return task


def list_tasks(
    db: Session,
    owner_id: int,
    search: Optional[str] = None,
    task_status: Optional[str] = None,
    priority: Optional[str] = None,
    limit: int = 50,
    offset: int = 0,
) -> Tuple[List[Task], int]:
    """List tasks owned by the authenticated user with filtering and pagination."""
    stmt = select(Task).where(Task.owner_id == owner_id)

    if search:
        pattern = f"%{search.strip()}%"
        stmt = stmt.where(
            or_(
                Task.title.ilike(pattern),
                Task.description.ilike(pattern),
            )
        )
    if task_status and task_status != "all":
        stmt = stmt.where(Task.status == task_status)
    if priority and priority != "all":
        stmt = stmt.where(Task.priority == priority)

    count_stmt = select(func.count()).select_from(stmt.subquery())
    total = int(db.execute(count_stmt).scalar_one())

    stmt = stmt.order_by(Task.created_at.desc(), Task.id.desc())
    items = list(db.execute(stmt.offset(offset).limit(limit)).scalars().all())
    return items, total


def get_task(db: Session, task_id: int, owner_id: int) -> Task:
    """Retrieve a single task owned by the authenticated user."""
    return _get_owned_task(db, task_id, owner_id)


def update_task(
    db: Session,
    task_id: int,
    owner_id: int,
    payload: TaskUpdate,
) -> Task:
    """Update editable fields on an owned task."""
    task = _get_owned_task(db, task_id, owner_id)
    updates = payload.model_dump(exclude_unset=True)
    if not updates:
        return task

    if "required_capabilities" in updates and updates["required_capabilities"] is not None:
        updates["required_capabilities"] = normalize_capabilities(
            updates["required_capabilities"]
        )
    for key in ("title", "description"):
        if key in updates and isinstance(updates[key], str):
            updates[key] = updates[key].strip()

    for field, value in updates.items():
        setattr(task, field, value)

    db.commit()
    db.refresh(task)
    return task


def delete_task(db: Session, task_id: int, owner_id: int) -> None:
    """Delete an owned task."""
    task = _get_owned_task(db, task_id, owner_id)
    db.delete(task)
    db.commit()


def assign_agent_to_task(
    db: Session,
    task_id: int,
    agent_id: int,
    owner_id: int,
) -> Task:
    """Assign an owned agent to an owned task without auto-completing it."""
    task = _get_owned_task(db, task_id, owner_id)
    agent = _validate_owned_agent(db, agent_id, owner_id)

    if task.status in ("Completed", "Failed"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Cannot reassign a task that is already {task.status}",
        )

    task.assigned_agent_id = agent.id
    if task.status == "Pending":
        task.status = "Assigned"

    db.add(
        AgentActivityLog(
            agent_id=agent.id,
            action=f"Assigned to Task #{task.id}: {task.title}",
            outcome="info",
        )
    )
    db.commit()
    db.refresh(task)
    return task


def update_task_status(
    db: Session,
    task_id: int,
    new_status: str,
    owner_id: int,
) -> Task:
    """Update task status with ownership & assignment validation."""
    validated_status = validate_task_status(new_status)
    task = _get_owned_task(db, task_id, owner_id)

    if validated_status in ("Assigned", "In Progress", "Completed") and task.assigned_agent_id is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Cannot mark task as '{validated_status}' without an assigned agent",
        )

    previous_status = task.status
    task.status = validated_status

    if task.assigned_agent_id is not None:
        agent = db.execute(
            select(Agent).where(Agent.id == task.assigned_agent_id)
        ).scalar_one_or_none()
        if agent is not None:
            if validated_status == "Completed" and previous_status != "Completed":
                agent.tasks_completed += 1
            outcome = (
                "success"
                if validated_status == "Completed"
                else "pending"
                if validated_status in ("Assigned", "In Progress")
                else "info"
            )
            db.add(
                AgentActivityLog(
                    agent_id=agent.id,
                    action=f"Task #{task.id} status changed: {previous_status} -> {validated_status}",
                    outcome=outcome,
                )
            )

    db.commit()
    db.refresh(task)
    return task
