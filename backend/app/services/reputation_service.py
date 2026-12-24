from typing import List

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models.agent import Agent, AgentActivityLog
from app.models.reputation import ReputationLog
from app.schemas.reputation import AgentReputationSummary, ReputationUpdateRequest
from app.services.agent_service import _get_owned_agent


def get_agent_reputation(
    db: Session,
    agent_id: int,
    owner_id: int,
) -> AgentReputationSummary:
    """Return reputation summary for an owned agent."""
    agent = _get_owned_agent(db, agent_id, owner_id)
    return AgentReputationSummary(
        agent_id=agent.id,
        agent_name=agent.name,
        role=agent.role,
        reputation_score=agent.reputation_score,
        tasks_completed=agent.tasks_completed,
    )


def get_reputation_history(
    db: Session,
    agent_id: int,
    owner_id: int,
    limit: int = 50,
) -> List[ReputationLog]:
    """Return chronological reputation history for an owned agent."""
    _get_owned_agent(db, agent_id, owner_id)
    stmt = (
        select(ReputationLog)
        .where(ReputationLog.agent_id == agent_id)
        .order_by(ReputationLog.created_at.desc(), ReputationLog.id.desc())
        .limit(limit)
    )
    return list(db.execute(stmt).scalars().all())


def get_leaderboard(db: Session, owner_id: int) -> List[AgentReputationSummary]:
    """Return agents owned by the user sorted by reputation score descending."""
    stmt = (
        select(Agent)
        .where(Agent.owner_id == owner_id)
        .order_by(Agent.reputation_score.desc(), Agent.tasks_completed.desc())
    )
    agents = list(db.execute(stmt).scalars().all())
    return [
        AgentReputationSummary(
            agent_id=a.id,
            agent_name=a.name,
            role=a.role,
            reputation_score=a.reputation_score,
            tasks_completed=a.tasks_completed,
        )
        for a in agents
    ]


def update_reputation(
    db: Session,
    owner_id: int,
    payload: ReputationUpdateRequest,
) -> ReputationLog:
    """
    Apply a controlled backend reputation update with duplicate-event protection.
    Does not claim blockchain verification (scheduled for Phase 6).
    """
    if payload.score_change == 0:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="score_change must be non-zero",
        )

    agent = _get_owned_agent(db, payload.agent_id, owner_id)
    event_key = payload.event_key.strip() if payload.event_key else None

    if event_key:
        existing = db.execute(
            select(ReputationLog).where(
                ReputationLog.agent_id == agent.id,
                ReputationLog.event_key == event_key,
            )
        ).scalar_one_or_none()
        if existing is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Reputation update for event '{event_key}' has already been recorded",
            )

    new_score = max(0.0, min(100.0, round(agent.reputation_score + payload.score_change, 2)))
    agent.reputation_score = new_score

    entry = ReputationLog(
        agent_id=agent.id,
        score_change=payload.score_change,
        reason=payload.reason.strip(),
        event_key=event_key,
    )
    db.add(entry)
    db.add(
        AgentActivityLog(
            agent_id=agent.id,
            action=f"Reputation updated ({payload.score_change:+.1f} -> {new_score}): {payload.reason.strip()}",
            outcome="success" if payload.score_change > 0 else "info",
        )
    )

    try:
        db.commit()
    except IntegrityError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Duplicate reputation event detected",
        ) from exc

    db.refresh(entry)
    return entry
