from typing import List

from fastapi import APIRouter, Depends, Query, status
from sqlalchemy.orm import Session

from app.core.dependencies import get_current_user
from app.db.session import get_db
from app.models.user import User
from app.schemas.reputation import (
    AgentReputationSummary,
    ReputationLeaderboardResponse,
    ReputationLogRead,
    ReputationUpdateRequest,
)
from app.services import reputation_service

router = APIRouter(prefix="/api/reputation", tags=["Reputation"])


@router.get(
    "/leaderboard",
    response_model=ReputationLeaderboardResponse,
    summary="Retrieve ranked agent reputation leaderboard",
)
def get_leaderboard(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> ReputationLeaderboardResponse:
    items = reputation_service.get_leaderboard(db, current_user.id)
    return ReputationLeaderboardResponse(items=items)


@router.post(
    "/update",
    response_model=ReputationLogRead,
    status_code=status.HTTP_201_CREATED,
    summary="Record a controlled backend reputation score update",
)
def update_reputation(
    payload: ReputationUpdateRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> ReputationLogRead:
    entry = reputation_service.update_reputation(db, current_user.id, payload)
    return ReputationLogRead.model_validate(entry)


@router.get(
    "/{agent_id}",
    response_model=AgentReputationSummary,
    summary="Get reputation summary for a specific agent",
)
def get_agent_reputation(
    agent_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> AgentReputationSummary:
    return reputation_service.get_agent_reputation(db, agent_id, current_user.id)


@router.get(
    "/{agent_id}/history",
    response_model=List[ReputationLogRead],
    summary="Retrieve reputation change history for an agent",
)
def get_reputation_history(
    agent_id: int,
    limit: int = Query(default=50, ge=1, le=200),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> List[ReputationLogRead]:
    logs = reputation_service.get_reputation_history(
        db, agent_id, current_user.id, limit=limit
    )
    return [ReputationLogRead.model_validate(item) for item in logs]
