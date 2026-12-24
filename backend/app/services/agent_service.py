from typing import List, Optional, Tuple

from fastapi import HTTPException, status
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.models.agent import Agent, AgentActivityLog
from app.schemas.agent import AgentCreate, AgentUpdate
from app.utils.validators import normalize_capabilities


def _get_owned_agent(db: Session, agent_id: int, owner_id: int) -> Agent:
    """Fetch an agent by ID and enforce owner isolation."""
    agent = db.execute(select(Agent).where(Agent.id == agent_id)).scalar_one_or_none()
    if agent is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Agent {agent_id} not found",
        )
    if agent.owner_id != owner_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not have permission to access this agent",
        )
    return agent


def create_agent(db: Session, owner_id: int, payload: AgentCreate) -> Agent:
    """Persist a new AI agent and record an initial activity log."""
    capabilities = normalize_capabilities(payload.capabilities)
    agent = Agent(
        owner_id=owner_id,
        name=payload.name.strip(),
        description=payload.description.strip(),
        role=payload.role.strip(),
        capabilities=capabilities,
        system_prompt=payload.system_prompt.strip(),
        llm_provider=payload.llm_provider,
        llm_model=payload.llm_model.strip(),
        status=payload.status,
        reputation_score=50.0,
        tasks_completed=0,
    )
    db.add(agent)
    db.flush()

    db.add(
        AgentActivityLog(
            agent_id=agent.id,
            action=f"Agent '{agent.name}' created with role '{agent.role}'",
            outcome="info",
        )
    )
    db.commit()
    db.refresh(agent)
    return agent


def list_agents(
    db: Session,
    owner_id: int,
    search: Optional[str] = None,
    role: Optional[str] = None,
    agent_status: Optional[str] = None,
    sort_by: str = "created_desc",
    limit: int = 50,
    offset: int = 0,
) -> Tuple[List[Agent], int]:
    """List agents owned by the user with search, filtering, sorting, and pagination."""
    stmt = select(Agent).where(Agent.owner_id == owner_id)

    if search:
        pattern = f"%{search.strip()}%"
        stmt = stmt.where(
            or_(
                Agent.name.ilike(pattern),
                Agent.description.ilike(pattern),
                Agent.role.ilike(pattern),
            )
        )
    if role and role != "all":
        stmt = stmt.where(Agent.role == role)
    if agent_status and agent_status != "all":
        stmt = stmt.where(Agent.status == agent_status)

    count_stmt = select(func.count()).select_from(stmt.subquery())
    total = int(db.execute(count_stmt).scalar_one())

    if sort_by == "reputation_desc":
        stmt = stmt.order_by(Agent.reputation_score.desc(), Agent.id.desc())
    elif sort_by == "reputation_asc":
        stmt = stmt.order_by(Agent.reputation_score.asc(), Agent.id.desc())
    elif sort_by == "tasks_desc":
        stmt = stmt.order_by(Agent.tasks_completed.desc(), Agent.id.desc())
    else:
        stmt = stmt.order_by(Agent.created_at.desc(), Agent.id.desc())

    items = list(db.execute(stmt.offset(offset).limit(limit)).scalars().all())
    return items, total


def get_agent(db: Session, agent_id: int, owner_id: int) -> Agent:
    """Retrieve a single agent owned by the authenticated user."""
    return _get_owned_agent(db, agent_id, owner_id)


def update_agent(
    db: Session,
    agent_id: int,
    owner_id: int,
    payload: AgentUpdate,
) -> Agent:
    """Update editable fields on an owned agent."""
    agent = _get_owned_agent(db, agent_id, owner_id)
    updates = payload.model_dump(exclude_unset=True)
    if not updates:
        return agent

    if "capabilities" in updates and updates["capabilities"] is not None:
        updates["capabilities"] = normalize_capabilities(updates["capabilities"])
    for key in ("name", "description", "role", "system_prompt", "llm_model"):
        if key in updates and isinstance(updates[key], str):
            updates[key] = updates[key].strip()

    for field, value in updates.items():
        setattr(agent, field, value)

    db.add(
        AgentActivityLog(
            agent_id=agent.id,
            action=f"Updated agent configuration ({', '.join(sorted(updates.keys()))})",
            outcome="info",
        )
    )
    db.commit()
    db.refresh(agent)
    return agent


def delete_agent(db: Session, agent_id: int, owner_id: int) -> None:
    """Delete an owned agent from the database."""
    agent = _get_owned_agent(db, agent_id, owner_id)
    db.delete(agent)
    db.commit()


def get_agent_history(
    db: Session,
    agent_id: int,
    owner_id: int,
    limit: int = 50,
) -> List[AgentActivityLog]:
    """Return chronological activity logs for an owned agent."""
    _get_owned_agent(db, agent_id, owner_id)
    stmt = (
        select(AgentActivityLog)
        .where(AgentActivityLog.agent_id == agent_id)
        .order_by(AgentActivityLog.created_at.desc(), AgentActivityLog.id.desc())
        .limit(limit)
    )
    return list(db.execute(stmt).scalars().all())


def seed_starter_agents(db: Session, owner_id: int) -> List[Agent]:
    """Create any missing starter specialist agents (Research, Coding, Security, Financial, Coordinator)."""
    from app.agents.prompts import STARTER_AGENTS
    from app.core.config import get_settings

    settings = get_settings()
    existing_names = {
        name.lower()
        for name in db.execute(
            select(Agent.name).where(Agent.owner_id == owner_id)
        ).scalars().all()
    }

    created_agents: List[Agent] = []
    for template in STARTER_AGENTS:
        if template["name"].lower() in existing_names:
            continue
        provider = settings.llm_provider if settings.llm_provider in ("gemini", "openai") else "gemini"
        model = (
            settings.default_llm_model
            if provider == "gemini"
            else "gpt-4o-mini"
        )
        payload = AgentCreate(
            name=template["name"],
            description=template["description"],
            role=template["role"],
            capabilities=template["capabilities"],
            system_prompt=template["system_prompt"],
            llm_provider=provider,
            llm_model=model,
            status=template["status"],
        )
        created_agents.append(create_agent(db, owner_id, payload))

    return created_agents
