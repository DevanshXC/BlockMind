from typing import List, Optional

from fastapi import APIRouter, Depends, Query, Response, status
from sqlalchemy.orm import Session

from app.core.dependencies import get_current_user
from app.db.session import get_db
from app.models.user import User
from app.schemas.agent import (
    AgentActivityRead,
    AgentCreate,
    AgentListResponse,
    AgentRead,
    AgentUpdate,
)
from app.services import agent_service

router = APIRouter(prefix="/api/agents", tags=["AI Agents"])


@router.post(
    "",
    response_model=AgentRead,
    status_code=status.HTTP_201_CREATED,
    summary="Create a new AI agent",
)
def create_agent(
    payload: AgentCreate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> AgentRead:
    agent = agent_service.create_agent(db, current_user.id, payload)
    return AgentRead.model_validate(agent)


@router.get("", response_model=AgentListResponse, summary="List owned AI agents")
def list_agents(
    search: Optional[str] = Query(default=None),
    role: Optional[str] = Query(default=None),
    agent_status: Optional[str] = Query(default=None, alias="status"),
    sort_by: str = Query(default="created_desc"),
    limit: int = Query(default=50, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> AgentListResponse:
    items, total = agent_service.list_agents(
        db=db,
        owner_id=current_user.id,
        search=search,
        role=role,
        agent_status=agent_status,
        sort_by=sort_by,
        limit=limit,
        offset=offset,
    )
    return AgentListResponse(
        items=[AgentRead.model_validate(item) for item in items],
        total=total,
        limit=limit,
        offset=offset,
    )


@router.post(
    "/seed-defaults",
    response_model=List[AgentRead],
    status_code=status.HTTP_201_CREATED,
    summary="Create missing 5 starter specialist AI agents for the current user",
)
def seed_default_agents(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> List[AgentRead]:
    created = agent_service.seed_starter_agents(db, current_user.id)
    return [AgentRead.model_validate(item) for item in created]


@router.get("/{agent_id}", response_model=AgentRead, summary="Get agent details")
def get_agent(
    agent_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> AgentRead:
    agent = agent_service.get_agent(db, agent_id, current_user.id)
    return AgentRead.model_validate(agent)


@router.put("/{agent_id}", response_model=AgentRead, summary="Update an AI agent")
def update_agent(
    agent_id: int,
    payload: AgentUpdate,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> AgentRead:
    agent = agent_service.update_agent(db, agent_id, current_user.id, payload)
    return AgentRead.model_validate(agent)


@router.delete(
    "/{agent_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete an AI agent",
)
def delete_agent(
    agent_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> Response:
    agent_service.delete_agent(db, agent_id, current_user.id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get(
    "/{agent_id}/history",
    response_model=List[AgentActivityRead],
    summary="Retrieve agent activity history",
)
def get_agent_history(
    agent_id: int,
    limit: int = Query(default=50, ge=1, le=200),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> List[AgentActivityRead]:
    logs = agent_service.get_agent_history(db, agent_id, current_user.id, limit=limit)
    return [AgentActivityRead.model_validate(entry) for entry in logs]
