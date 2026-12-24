from typing import Optional

from fastapi import APIRouter, Depends, Query, Response, status
from sqlalchemy.orm import Session

from app.core.dependencies import get_current_user
from app.db.session import get_db
from app.models.user import User
from app.schemas.task import (
    TaskAssignRequest,
    TaskCreate,
    TaskListResponse,
    TaskRead,
    TaskStatusUpdateRequest,
    TaskUpdate,
)
from app.services import task_service

router = APIRouter(prefix="/api/tasks", tags=["Tasks"])


@router.post(
    "",
    response_model=TaskRead,
    status_code=status.HTTP_201_CREATED,
    summary="Create a new marketplace task",
)
def create_task(
    payload: TaskCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> TaskRead:
    task = task_service.create_task(db, current_user.id, payload)
    return TaskRead.model_validate(task)


@router.get("", response_model=TaskListResponse, summary="List tasks owned by user")
def list_tasks(
    search: Optional[str] = Query(default=None),
    task_status: Optional[str] = Query(default=None, alias="status"),
    priority: Optional[str] = Query(default=None),
    limit: int = Query(default=50, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> TaskListResponse:
    items, total = task_service.list_tasks(
        db=db,
        owner_id=current_user.id,
        search=search,
        task_status=task_status,
        priority=priority,
        limit=limit,
        offset=offset,
    )
    return TaskListResponse(
        items=[TaskRead.model_validate(item) for item in items],
        total=total,
        limit=limit,
        offset=offset,
    )


@router.get("/{task_id}", response_model=TaskRead, summary="Get task details")
def get_task(
    task_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> TaskRead:
    task = task_service.get_task(db, task_id, current_user.id)
    return TaskRead.model_validate(task)


@router.put("/{task_id}", response_model=TaskRead, summary="Update a task")
def update_task(
    task_id: int,
    payload: TaskUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> TaskRead:
    task = task_service.update_task(db, task_id, current_user.id, payload)
    return TaskRead.model_validate(task)


@router.delete(
    "/{task_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete a task",
)
def delete_task(
    task_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> Response:
    task_service.delete_task(db, task_id, current_user.id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.post(
    "/{task_id}/assign",
    response_model=TaskRead,
    summary="Assign an owned AI agent to a task",
)
def assign_task(
    task_id: int,
    payload: TaskAssignRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> TaskRead:
    task = task_service.assign_agent_to_task(
        db=db,
        task_id=task_id,
        agent_id=payload.agent_id,
        owner_id=current_user.id,
    )
    return TaskRead.model_validate(task)


@router.post(
    "/{task_id}/status",
    response_model=TaskRead,
    summary="Update task lifecycle status",
)
def update_task_status(
    task_id: int,
    payload: TaskStatusUpdateRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> TaskRead:
    task = task_service.update_task_status(
        db=db,
        task_id=task_id,
        new_status=payload.status,
        owner_id=current_user.id,
    )
    return TaskRead.model_validate(task)
