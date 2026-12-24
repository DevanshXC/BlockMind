from fastapi import APIRouter, Depends, Query
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.dependencies import get_current_user
from app.db.session import get_db
from app.models.agent import Agent, AgentActivityLog
from app.models.task import Task
from app.models.user import User
from app.schemas.dashboard import (
    DashboardActivityItem,
    DashboardActivityResponse,
    DashboardPerformanceItem,
    DashboardPerformanceResponse,
    DashboardStatsResponse,
)

router = APIRouter(prefix="/api/dashboard", tags=["Dashboard"])


@router.get(
    "/stats",
    response_model=DashboardStatsResponse,
    summary="Retrieve persisted dashboard KPI statistics",
)
def get_dashboard_stats(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> DashboardStatsResponse:
    total_agents = int(
        db.execute(
            select(func.count()).select_from(Agent).where(Agent.owner_id == current_user.id)
        ).scalar_one()
    )
    active_agents = int(
        db.execute(
            select(func.count())
            .select_from(Agent)
            .where(
                Agent.owner_id == current_user.id,
                Agent.status.in_(["active", "busy"]),
            )
        ).scalar_one()
    )
    avg_rep = db.execute(
        select(func.avg(Agent.reputation_score)).where(Agent.owner_id == current_user.id)
    ).scalar_one()

    total_tasks = int(
        db.execute(
            select(func.count()).select_from(Task).where(Task.owner_id == current_user.id)
        ).scalar_one()
    )
    completed_tasks = int(
        db.execute(
            select(func.count())
            .select_from(Task)
            .where(Task.owner_id == current_user.id, Task.status == "Completed")
        ).scalar_one()
    )
    pending_tasks = int(
        db.execute(
            select(func.count())
            .select_from(Task)
            .where(
                Task.owner_id == current_user.id,
                Task.status.in_(["Pending", "Assigned", "In Progress"]),
            )
        ).scalar_one()
    )

    return DashboardStatsResponse(
        total_agents=total_agents,
        active_agents=active_agents,
        total_tasks=total_tasks,
        completed_tasks=completed_tasks,
        pending_tasks=pending_tasks,
        average_reputation=round(float(avg_rep or 0.0), 2),
    )


@router.get(
    "/activity",
    response_model=DashboardActivityResponse,
    summary="Retrieve recent agent activity entries",
)
def get_dashboard_activity(
    limit: int = Query(default=15, ge=1, le=50),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> DashboardActivityResponse:
    stmt = (
        select(AgentActivityLog, Agent.name)
        .join(Agent, AgentActivityLog.agent_id == Agent.id)
        .where(Agent.owner_id == current_user.id)
        .order_by(AgentActivityLog.created_at.desc(), AgentActivityLog.id.desc())
        .limit(limit)
    )
    rows = db.execute(stmt).all()
    items = [
        DashboardActivityItem(
            id=log.id,
            agent_id=log.agent_id,
            agent_name=agent_name,
            action=log.action,
            outcome=log.outcome,
            created_at=log.created_at,
        )
        for log, agent_name in rows
    ]
    return DashboardActivityResponse(items=items)


@router.get(
    "/performance",
    response_model=DashboardPerformanceResponse,
    summary="Retrieve per-agent performance metrics",
)
def get_dashboard_performance(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> DashboardPerformanceResponse:
    agents = list(
        db.execute(
            select(Agent)
            .where(Agent.owner_id == current_user.id)
            .order_by(Agent.reputation_score.desc(), Agent.tasks_completed.desc())
        )
        .scalars()
        .all()
    )

    task_counts_rows = db.execute(
        select(Task.assigned_agent_id, func.count(Task.id))
        .where(Task.owner_id == current_user.id, Task.assigned_agent_id.is_not(None))
        .group_by(Task.assigned_agent_id)
    ).all()
    assigned_map = {agent_id: int(cnt) for agent_id, cnt in task_counts_rows}

    items = [
        DashboardPerformanceItem(
            agent_id=a.id,
            name=a.name,
            role=a.role,
            reputation_score=a.reputation_score,
            tasks_completed=a.tasks_completed,
            assigned_tasks_count=assigned_map.get(a.id, 0),
            status=a.status,
        )
        for a in agents
    ]
    return DashboardPerformanceResponse(
        items=items,
        note="Persisted SQLite/SQLAlchemy metrics (autonomous execution activates in Phases 4–5)",
    )
