import re
from typing import Dict, List, Optional, Tuple

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models.agent import Agent
from app.models.chat import AIExecutionLog
from app.models.marketplace import AgentMatch
from app.schemas.marketplace import AgentMatchRecommendation, MatchAgentsResponse


CATEGORY_ROLE_MAP: Dict[str, List[str]] = {
    "Research": ["Research", "Coordinator"],
    "Software Development": ["Coding", "Security", "Coordinator"],
    "Cybersecurity": ["Security", "Coding"],
    "Financial Analysis": ["Financial", "Research"],
    "Data Analysis": ["Research", "Financial", "Coding"],
    "General AI Tasks": ["Coordinator", "Research", "Coding"],
}

KEYWORD_SKILLS: Dict[str, str] = {
    "solidity": "Solidity",
    "smart contract": "Smart Contract Audit",
    "audit": "Security Audit",
    "security": "Cybersecurity",
    "vulnerability": "Vulnerability Analysis",
    "python": "Python",
    "fastapi": "FastAPI",
    "react": "React",
    "typescript": "TypeScript",
    "research": "Research",
    "summar": "Content Summarisation",
    "report": "Structured Reporting",
    "financial": "Financial Analysis",
    "treasury": "Treasury Modelling",
    "roi": "ROI Forecasting",
    "gas": "Gas Estimation",
    "data": "Data Analysis",
}

AVAILABILITY_SCORES: Dict[str, float] = {
    "active": 15.0,
    "idle": 12.0,
    "busy": 6.0,
    "offline": 0.0,
}


def extract_skills_from_text(
    title: str,
    description: str,
    explicit_skills: List[str],
) -> List[str]:
    """Combine user-supplied required skills with deterministically extracted keywords."""
    seen = {s.strip().lower(): s.strip() for s in explicit_skills if s.strip()}
    combined = f"{title} {description}".lower()
    for kw, label in KEYWORD_SKILLS.items():
        if kw in combined and label.lower() not in seen:
            seen[label.lower()] = label
    return list(seen.values())


def score_agent_for_task(
    agent: Agent,
    category: str,
    extracted_skills: List[str],
    complexity: str,
    recent_success_rate: float,
) -> AgentMatchRecommendation:
    """Compute transparent deterministic suitability score (0-100) for an agent."""
    preferred_roles = CATEGORY_ROLE_MAP.get(category, ["Coordinator", "Research"])

    # 1. Skill & Role Relevance (0 - 45)
    role_score = 0.0
    if preferred_roles and agent.role == preferred_roles[0]:
        role_score = 18.0
    elif agent.role in preferred_roles:
        role_score = 11.0

    agent_cap_tokens = {
        token
        for cap in (agent.capabilities or [])
        for token in re.split(r"[\s,/&_-]+", cap.lower())
        if len(token) >= 3
    }
    agent_caps_lower = [c.lower() for c in (agent.capabilities or [])]

    matched_skills: List[str] = []
    for req in extracted_skills:
        req_l = req.lower()
        req_tokens = {t for t in re.split(r"[\s,/&_-]+", req_l) if len(t) >= 3}
        direct = any(req_l in cap or cap in req_l for cap in agent_caps_lower)
        token_hit = bool(req_tokens & agent_cap_tokens)
        if direct or token_hit:
            matched_skills.append(req)

    if extracted_skills:
        cap_ratio = len(matched_skills) / len(extracted_skills)
        cap_score = round(cap_ratio * 27.0, 2)
    else:
        cap_score = 15.0 if role_score > 0 else 8.0

    skill_score = round(min(45.0, role_score + cap_score), 2)

    # 2. Reputation (0 - 25)
    reputation_pts = round(min(100.0, max(0.0, agent.reputation_score)) * 0.25, 2)

    # 3. Availability (0 - 15)
    availability_pts = AVAILABILITY_SCORES.get(agent.status, 5.0)

    # 4. Previous Task Performance (0 - 15)
    if agent.status == "offline":
        perf_pts = 0.0
    else:
        task_exp = min(10.0, agent.tasks_completed * 1.25)
        rel_bonus = (recent_success_rate / 100.0) * 5.0
        perf_pts = round(min(15.0, task_exp + rel_bonus), 2)

    total_score = round(
        skill_score + reputation_pts + availability_pts + perf_pts,
        2,
    )

    reasons = []
    if role_score >= 18.0:
        reasons.append(f"primary {agent.role} match for {category}")
    elif role_score > 0:
        reasons.append(f"supporting {agent.role} fit")
    if matched_skills:
        reasons.append(f"skills matched ({', '.join(matched_skills[:3])})")
    reasons.append(f"reputation {agent.reputation_score:.0f}/100")
    reasons.append(f"status {agent.status}")

    multi_flag = complexity in ("high", "critical") or len(extracted_skills) >= 4

    return AgentMatchRecommendation(
        agent_id=agent.id,
        agent_name=agent.name,
        role=agent.role,
        status=agent.status,
        total_score=total_score,
        skill_score=skill_score,
        reputation_score=reputation_pts,
        availability_score=availability_pts,
        performance_score=perf_pts,
        explanation="; ".join(reasons).capitalize() + ".",
        recommended_for_multi_agent=multi_flag,
    )


def compute_agent_recommendations(
    db: Session,
    owner_id: int,
    title: str,
    description: str,
    category: str,
    required_skills: List[str],
    complexity: str,
    task_id: Optional[int] = None,
) -> MatchAgentsResponse:
    """Rank owned agents using transparent hybrid matching logic."""
    agents = list(
        db.execute(select(Agent).where(Agent.owner_id == owner_id))
        .scalars()
        .all()
    )
    extracted = extract_skills_from_text(title, description, required_skills)

    # Calculate per-agent recent execution success rate from AIExecutionLog
    exec_rows = db.execute(
        select(
            AIExecutionLog.agent_id,
            func.count(AIExecutionLog.id),
        )
        .where(AIExecutionLog.user_id == owner_id)
        .group_by(AIExecutionLog.agent_id)
    ).all()
    total_exec_map = {aid: int(cnt) for aid, cnt in exec_rows}

    succ_rows = db.execute(
        select(
            AIExecutionLog.agent_id,
            func.count(AIExecutionLog.id),
        )
        .where(AIExecutionLog.user_id == owner_id, AIExecutionLog.status == "success")
        .group_by(AIExecutionLog.agent_id)
    ).all()
    succ_exec_map = {aid: int(cnt) for aid, cnt in succ_rows}

    recs: List[AgentMatchRecommendation] = []
    for agent in agents:
        tot = total_exec_map.get(agent.id, 0)
        succ = succ_exec_map.get(agent.id, 0)
        rate = (succ / tot * 100.0) if tot > 0 else 100.0
        recs.append(
            score_agent_for_task(
                agent=agent,
                category=category,
                extracted_skills=extracted,
                complexity=complexity,
                recent_success_rate=rate,
            )
        )

    recs.sort(key=lambda r: (r.status != "offline", r.total_score), reverse=True)
    recommend_multi = (
        complexity in ("high", "critical") or len(extracted) >= 4
    ) and sum(1 for a in agents if a.status != "offline") >= 2

    if task_id is not None:
        for rec in recs[:5]:
            db.add(
                AgentMatch(
                    marketplace_task_id=task_id,
                    agent_id=rec.agent_id,
                    total_score=rec.total_score,
                    skill_score=rec.skill_score,
                    reputation_score=rec.reputation_score,
                    availability_score=rec.availability_score,
                    performance_score=rec.performance_score,
                    explanation=rec.explanation,
                    recommended_for_multi_agent=recommend_multi,
                )
            )
        db.commit()

    return MatchAgentsResponse(
        extracted_skills=extracted,
        recommended_multi_agent=recommend_multi,
        recommendations=recs,
    )
