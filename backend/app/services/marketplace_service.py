from datetime import datetime, timezone
import time
from typing import Dict, List, Optional, Tuple

from fastapi import HTTPException, status
from langchain_core.messages import HumanMessage, SystemMessage
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, selectinload

from app.agents.executor import execute_single_agent_graph
from app.agents.guards import (
    sanitize_ai_output,
    screen_untrusted_input,
    wrap_untrusted_content,
)
from app.agents.llm_provider import (
    LLMProviderService,
    classify_provider_exception,
    sanitize_error_message,
)
from app.agents.orchestrator import MultiAgentOrchestrator
from app.agents.prompts import build_agent_system_prompt
from app.agents.tools import get_tools_for_role
from app.blockchain import service as bc_service
from app.core.config import get_settings
from app.models.agent import Agent, AgentActivityLog
from app.models.chat import AIExecutionLog
from app.models.marketplace import (
    BlockchainTaskReference,
    MarketplaceTask,
    TaskAssignment,
    TaskBudget,
    TaskDeliverable,
    TaskReview,
    TaskStatusHistory,
)
from app.models.orchestration import MultiAgentExecution
from app.models.reputation import ReputationLog
from app.models.task import Task
from app.schemas.marketplace import (
    ApproveTaskRequest,
    MarketplaceAgentRead,
    MarketplaceAssignRequest,
    MarketplaceSummaryResponse,
    MarketplaceTaskCreate,
    MarketplaceTaskUpdate,
    ReviewTaskRequest,
    SubmitResultRequest,
)
from app.services.agent_service import _get_owned_agent
from app.services.matching_engine import compute_agent_recommendations
from app.utils.validators import normalize_capabilities

VALID_TRANSITIONS: Dict[str, set[str]] = {
    "CREATED": {"PUBLISHED", "CANCELLED"},
    "PUBLISHED": {"ASSIGNED", "CANCELLED", "EXPIRED"},
    "ASSIGNED": {"ACCEPTED", "ASSIGNED", "CANCELLED"},
    "ACCEPTED": {"IN_PROGRESS", "CANCELLED"},
    "IN_PROGRESS": {"SUBMITTED", "FAILED", "CANCELLED"},
    "SUBMITTED": {"UNDER_REVIEW", "REVISION_REQUESTED", "REJECTED", "VERIFIED"},
    "UNDER_REVIEW": {"VERIFIED", "REVISION_REQUESTED", "REJECTED"},
    "REVISION_REQUESTED": {"IN_PROGRESS", "SUBMITTED", "CANCELLED"},
    "VERIFIED": {"COMPLETED"},
    "COMPLETED": set(),
    "REJECTED": set(),
    "CANCELLED": set(),
    "FAILED": set(),
    "EXPIRED": set(),
}


def _get_owned_mp_task(db: Session, task_id: int, owner_id: int) -> MarketplaceTask:
    task = db.execute(
        select(MarketplaceTask).where(MarketplaceTask.id == task_id)
    ).scalar_one_or_none()
    if task is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Marketplace task {task_id} not found",
        )
    if task.owner_id != owner_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not have permission to access this marketplace task",
        )
    return task


def _transition_status(
    db: Session,
    task: MarketplaceTask,
    target_status: str,
    user_id: Optional[int],
    note: str = "",
) -> None:
    allowed = VALID_TRANSITIONS.get(task.status, set())
    if target_status not in allowed:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Invalid task status transition: {task.status} -> {target_status}",
        )
    prev = task.status
    task.status = target_status
    task.updated_at = datetime.now(timezone.utc)
    db.add(
        TaskStatusHistory(
            marketplace_task_id=task.id,
            from_status=prev,
            to_status=target_status,
            changed_by_user_id=user_id,
            note=note[:255],
        )
    )


def _check_deadline(db: Session, task: MarketplaceTask, user_id: int) -> None:
    if task.deadline is not None:
        dl = task.deadline
        if dl.tzinfo is None:
            dl = dl.replace(tzinfo=timezone.utc)
        if dl < datetime.now(timezone.utc) and task.status in ("PUBLISHED", "ASSIGNED"):
            _transition_status(db, task, "EXPIRED", user_id, "Task deadline expired")
            db.commit()
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Task deadline has expired",
            )


def list_marketplace_agents(
    db: Session,
    owner_id: int,
    search: Optional[str] = None,
    category: Optional[str] = None,
    skill: Optional[str] = None,
    agent_status: Optional[str] = None,
    sort_by: str = "reputation_desc",
) -> List[MarketplaceAgentRead]:
    from app.services.matching_engine import CATEGORY_ROLE_MAP

    stmt = select(Agent).where(Agent.owner_id == owner_id)
    if search:
        p = f"%{search.strip()}%"
        stmt = stmt.where(
            or_(Agent.name.ilike(p), Agent.description.ilike(p), Agent.role.ilike(p))
        )
    if category and category != "all":
        roles = CATEGORY_ROLE_MAP.get(category)
        if roles:
            stmt = stmt.where(Agent.role.in_(roles))
    if agent_status and agent_status != "all":
        stmt = stmt.where(Agent.status == agent_status)

    if sort_by == "reputation_asc":
        stmt = stmt.order_by(Agent.reputation_score.asc())
    elif sort_by == "tasks_desc":
        stmt = stmt.order_by(Agent.tasks_completed.desc())
    else:
        stmt = stmt.order_by(Agent.reputation_score.desc(), Agent.tasks_completed.desc())

    agents = list(db.execute(stmt).scalars().all())
    if skill and skill.strip():
        sk = skill.strip().lower()
        agents = [
            a for a in agents if any(sk in c.lower() for c in (a.capabilities or []))
        ]

    # Execution metrics
    tot_rows = db.execute(
        select(AIExecutionLog.agent_id, func.count(AIExecutionLog.id))
        .where(AIExecutionLog.user_id == owner_id)
        .group_by(AIExecutionLog.agent_id)
    ).all()
    succ_rows = db.execute(
        select(AIExecutionLog.agent_id, func.count(AIExecutionLog.id))
        .where(AIExecutionLog.user_id == owner_id, AIExecutionLog.status == "success")
        .group_by(AIExecutionLog.agent_id)
    ).all()
    tot_map = {aid: int(c) for aid, c in tot_rows}
    succ_map = {aid: int(c) for aid, c in succ_rows}

    result: List[MarketplaceAgentRead] = []
    for a in agents:
        tot = tot_map.get(a.id, 0)
        succ = succ_map.get(a.id, 0)
        rate = round((succ / tot) * 100.0, 1) if tot > 0 else 100.0
        result.append(
            MarketplaceAgentRead(
                id=a.id,
                name=a.name,
                role=a.role,
                description=a.description,
                capabilities=a.capabilities or [],
                status=a.status,
                reputation_score=a.reputation_score,
                tasks_completed=a.tasks_completed,
                success_rate=rate,
                executions_count=tot,
                llm_provider=a.llm_provider,
                llm_model=a.llm_model,
                blockchain_agent_id=a.blockchain_agent_id,
                wallet_address=a.wallet_address,
                blockchain_network=a.blockchain_network,
                created_at=a.created_at,
            )
        )
    return result


def get_marketplace_agent(db: Session, owner_id: int, agent_id: int) -> MarketplaceAgentRead:
    _get_owned_agent(db, agent_id, owner_id)
    items = list_marketplace_agents(db, owner_id)
    for item in items:
        if item.id == agent_id:
            return item
    raise HTTPException(status_code=404, detail="Agent not found")


def get_marketplace_summary(db: Session, owner_id: int) -> MarketplaceSummaryResponse:
    agents = list(db.execute(select(Agent).where(Agent.owner_id == owner_id)).scalars().all())
    tasks = list(
        db.execute(select(MarketplaceTask).where(MarketplaceTask.owner_id == owner_id))
        .scalars()
        .all()
    )
    cat_counts: Dict[str, int] = {}
    for t in tasks:
        cat_counts[t.category] = cat_counts.get(t.category, 0) + 1
    popular = [
        {"category": k, "count": v}
        for k, v in sorted(cat_counts.items(), key=lambda x: x[1], reverse=True)
    ]

    return MarketplaceSummaryResponse(
        total_agents=len(agents),
        active_agents=sum(1 for a in agents if a.status in ("active", "busy")),
        total_tasks=len(tasks),
        published_tasks=sum(1 for t in tasks if t.status == "PUBLISHED"),
        in_progress_tasks=sum(
            1 for t in tasks if t.status in ("ASSIGNED", "ACCEPTED", "IN_PROGRESS")
        ),
        completed_tasks=sum(1 for t in tasks if t.status == "COMPLETED"),
        needs_review_tasks=sum(
            1 for t in tasks if t.status in ("SUBMITTED", "UNDER_REVIEW", "REVISION_REQUESTED")
        ),
        verified_onchain_tasks=sum(
            1
            for t in tasks
            if any(r.event_type == "TaskVerified" and r.status == "confirmed" for r in t.blockchain_refs)
        ),
        popular_categories=popular,
    )


def _sync_task_publish_blockchain(db: Session, owner_id: int, mp_task: MarketplaceTask) -> None:
    """Best-effort anchor on TaskRegistry.sol without failing task creation if node offline."""
    if mp_task.linked_task_id is None:
        return
    settings = get_settings()
    try:
        net = bc_service.get_network_status()
        if net.connected and (settings.deployer_private_key or "").strip():
            onchain = bc_service.register_task_onchain(db, owner_id, mp_task.linked_task_id)
            mp_task.blockchain_task_id = onchain.blockchain_task_id
            mp_task.blockchain_tx_hash = onchain.blockchain_tx_hash
            mp_task.blockchain_network = onchain.blockchain_network
            db.add(
                BlockchainTaskReference(
                    marketplace_task_id=mp_task.id,
                    event_type="TaskCreated",
                    blockchain_task_id=onchain.blockchain_task_id,
                    tx_hash=onchain.blockchain_tx_hash,
                    network=onchain.blockchain_network,
                    status="confirmed",
                )
            )
        else:
            db.add(
                BlockchainTaskReference(
                    marketplace_task_id=mp_task.id,
                    event_type="TaskCreated",
                    status="pending_sync",
                    error_message="Operator key or local RPC unavailable; sync via MetaMask or Blockchain Dashboard.",
                )
            )
    except Exception as exc:
        db.add(
            BlockchainTaskReference(
                marketplace_task_id=mp_task.id,
                event_type="TaskCreated",
                status="failed",
                error_message=str(exc)[:250],
            )
        )


def create_marketplace_task(
    db: Session,
    owner_id: int,
    payload: MarketplaceTaskCreate,
) -> MarketplaceTask:
    skills = normalize_capabilities(payload.required_skills)
    clean_title = screen_untrusted_input(payload.title)
    clean_desc = screen_untrusted_input(payload.description)
    clean_deliv = screen_untrusted_input(payload.expected_deliverables)
    if payload.preferred_agent_id is not None:
        _get_owned_agent(db, payload.preferred_agent_id, owner_id)

    # Create linked Phase 3/6 Task record for unified blockchain/orchestration compatibility
    linked = Task(
        title=clean_title,
        description=clean_desc,
        required_capabilities=skills,
        owner_id=owner_id,
        priority="high" if payload.complexity in ("high", "critical") else "medium",
        status="Pending",
    )
    db.add(linked)
    db.flush()

    mp_task = MarketplaceTask(
        owner_id=owner_id,
        linked_task_id=linked.id,
        title=clean_title,
        description=clean_desc,
        category=payload.category,
        required_skills=skills,
        complexity=payload.complexity,
        expected_deliverables=clean_deliv,
        deadline=payload.deadline,
        assignment_mode=payload.assignment_mode,
        preferred_agent_id=payload.preferred_agent_id,
        status="CREATED",
    )
    db.add(mp_task)
    db.flush()

    db.add(
        TaskStatusHistory(
            marketplace_task_id=mp_task.id,
            from_status=None,
            to_status="CREATED",
            changed_by_user_id=owner_id,
            note="Marketplace task created",
        )
    )

    if payload.budget is not None and payload.budget.amount is not None:
        db.add(
            TaskBudget(
                marketplace_task_id=mp_task.id,
                amount=payload.budget.amount,
                currency=payload.budget.currency,
                payment_status="budget_agreed",
            )
        )
    else:
        db.add(
            TaskBudget(
                marketplace_task_id=mp_task.id,
                amount=None,
                currency="CREDITS",
                payment_status="not_required",
            )
        )

    if payload.publish_immediately:
        _transition_status(db, mp_task, "PUBLISHED", owner_id, "Published to marketplace")
        _sync_task_publish_blockchain(db, owner_id, mp_task)

    db.commit()
    db.refresh(mp_task)
    return mp_task


def list_marketplace_tasks(
    db: Session,
    owner_id: int,
    search: Optional[str] = None,
    category: Optional[str] = None,
    task_status: Optional[str] = None,
    complexity: Optional[str] = None,
) -> List[MarketplaceTask]:
    stmt = (
        select(MarketplaceTask)
        .where(MarketplaceTask.owner_id == owner_id)
        .options(
            selectinload(MarketplaceTask.budget),
            selectinload(MarketplaceTask.assignments),
            selectinload(MarketplaceTask.deliverables),
            selectinload(MarketplaceTask.reviews),
            selectinload(MarketplaceTask.blockchain_refs),
        )
    )
    if search:
        p = f"%{search.strip()}%"
        stmt = stmt.where(
            or_(MarketplaceTask.title.ilike(p), MarketplaceTask.description.ilike(p))
        )
    if category and category != "all":
        stmt = stmt.where(MarketplaceTask.category == category)
    if task_status and task_status != "all":
        stmt = stmt.where(MarketplaceTask.status == task_status)
    if complexity and complexity != "all":
        stmt = stmt.where(MarketplaceTask.complexity == complexity)

    stmt = stmt.order_by(MarketplaceTask.created_at.desc(), MarketplaceTask.id.desc())
    return list(db.execute(stmt).scalars().all())


def get_marketplace_task(db: Session, owner_id: int, task_id: int) -> MarketplaceTask:
    return _get_owned_mp_task(db, task_id, owner_id)


def update_marketplace_task(
    db: Session,
    owner_id: int,
    task_id: int,
    payload: MarketplaceTaskUpdate,
) -> MarketplaceTask:
    task = _get_owned_mp_task(db, task_id, owner_id)
    if task.status not in ("CREATED", "PUBLISHED"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Only CREATED or PUBLISHED tasks can be edited.",
        )
    updates = payload.model_dump(exclude_unset=True)
    if "required_skills" in updates and updates["required_skills"] is not None:
        task.required_skills = normalize_capabilities(updates.pop("required_skills"))
    if "budget" in updates and updates["budget"] is not None:
        b = updates.pop("budget")
        if task.budget:
            task.budget.amount = b.get("amount")
            task.budget.currency = b.get("currency", "CREDITS")
            task.budget.payment_status = (
                "budget_agreed" if b.get("amount") is not None else "not_required"
            )
    for k, v in updates.items():
        setattr(task, k, v.strip() if isinstance(v, str) else v)

    db.commit()
    db.refresh(task)
    return task


def delete_marketplace_task(db: Session, owner_id: int, task_id: int) -> None:
    task = _get_owned_mp_task(db, task_id, owner_id)
    db.delete(task)
    db.commit()


def publish_marketplace_task(db: Session, owner_id: int, task_id: int) -> MarketplaceTask:
    task = _get_owned_mp_task(db, task_id, owner_id)
    _transition_status(db, task, "PUBLISHED", owner_id, "Published to marketplace")
    _sync_task_publish_blockchain(db, owner_id, task)
    db.commit()
    db.refresh(task)
    return task


def assign_marketplace_task(
    db: Session,
    owner_id: int,
    task_id: int,
    payload: MarketplaceAssignRequest,
) -> MarketplaceTask:
    task = _get_owned_mp_task(db, task_id, owner_id)
    _check_deadline(db, task, owner_id)

    if task.status == "CREATED":
        _transition_status(db, task, "PUBLISHED", owner_id, "Auto-published on assignment")

    if task.status not in ("PUBLISHED", "ASSIGNED"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Cannot assign agents while task is in '{task.status}' status.",
        )

    match_res = compute_agent_recommendations(
        db=db,
        owner_id=owner_id,
        title=task.title,
        description=task.description,
        category=task.category,
        required_skills=task.required_skills,
        complexity=task.complexity,
        task_id=task.id,
    )
    rec_map = {r.agent_id: r for r in match_res.recommendations}

    chosen_agent_id = payload.agent_id
    if payload.auto_match or chosen_agent_id is None:
        available = [r for r in match_res.recommendations if r.status != "offline"]
        if not available:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="No available (non-offline) agents found to assign.",
            )
        chosen_agent_id = available[0].agent_id

    primary_agent = _get_owned_agent(db, chosen_agent_id, owner_id)
    if primary_agent.status == "offline":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Agent '{primary_agent.name}' is currently offline and unavailable.",
        )

    # Prevent duplicate active assignment of the same agent
    existing_same = any(
        a.agent_id == primary_agent.id and a.assignment_type == "primary"
        for a in task.assignments
    )
    if existing_same and task.assigned_agent_id == primary_agent.id:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Agent '{primary_agent.name}' is already assigned to this task.",
        )

    rec_info = rec_map.get(primary_agent.id)
    task.assigned_agent_id = primary_agent.id
    if payload.multi_agent:
        task.assignment_mode = "multi_agent"

    # Replace previous assignments if reassigning before acceptance
    for old in list(task.assignments):
        db.delete(old)
    db.flush()

    db.add(
        TaskAssignment(
            marketplace_task_id=task.id,
            agent_id=primary_agent.id,
            assignment_type="coordinator" if payload.multi_agent else "primary",
            status="assigned",
            match_score=rec_info.total_score if rec_info else 75.0,
            match_reason=rec_info.explanation if rec_info else "Manually assigned by creator.",
        )
    )

    for collab_id in payload.collaborator_agent_ids:
        if collab_id == primary_agent.id:
            continue
        collab = _get_owned_agent(db, collab_id, owner_id)
        if collab.status != "offline":
            c_rec = rec_map.get(collab.id)
            db.add(
                TaskAssignment(
                    marketplace_task_id=task.id,
                    agent_id=collab.id,
                    assignment_type="collaborator",
                    status="assigned",
                    match_score=c_rec.total_score if c_rec else 70.0,
                    match_reason=c_rec.explanation if c_rec else "Collaborating specialist.",
                )
            )

    if task.linked_task_id:
        linked = db.execute(select(Task).where(Task.id == task.linked_task_id)).scalar_one_or_none()
        if linked:
            linked.assigned_agent_id = primary_agent.id
            linked.status = "Assigned"

    _transition_status(
        db,
        task,
        "ASSIGNED",
        owner_id,
        f"Assigned to {primary_agent.name}",
    )
    db.add(
        AgentActivityLog(
            agent_id=primary_agent.id,
            action=f"Assigned to Marketplace Task #{task.id}: {task.title}",
            outcome="info",
        )
    )

    db.commit()
    db.refresh(task)
    return task


def accept_marketplace_task(db: Session, owner_id: int, task_id: int) -> MarketplaceTask:
    task = _get_owned_mp_task(db, task_id, owner_id)
    _check_deadline(db, task, owner_id)
    if task.assigned_agent_id is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No agent assigned to accept this task.",
        )
    now = datetime.now(timezone.utc)
    for assign in task.assignments:
        assign.status = "accepted"
        assign.accepted_at = now
    _transition_status(db, task, "ACCEPTED", owner_id, "Assignment accepted by agent")
    db.commit()
    db.refresh(task)
    return task


def start_marketplace_task(db: Session, owner_id: int, task_id: int) -> MarketplaceTask:
    task = _get_owned_mp_task(db, task_id, owner_id)
    _check_deadline(db, task, owner_id)
    _transition_status(db, task, "IN_PROGRESS", owner_id, "Task execution started")
    if task.linked_task_id:
        linked = db.execute(select(Task).where(Task.id == task.linked_task_id)).scalar_one_or_none()
        if linked:
            linked.status = "In Progress"
    db.commit()
    db.refresh(task)
    return task


def cancel_marketplace_task(db: Session, owner_id: int, task_id: int) -> MarketplaceTask:
    task = _get_owned_mp_task(db, task_id, owner_id)
    _transition_status(db, task, "CANCELLED", owner_id, "Cancelled by creator")
    if task.linked_task_id:
        linked = db.execute(select(Task).where(Task.id == task.linked_task_id)).scalar_one_or_none()
        if linked:
            linked.status = "Failed"
    db.commit()
    db.refresh(task)
    return task


def submit_marketplace_result(
    db: Session,
    owner_id: int,
    task_id: int,
    payload: SubmitResultRequest,
    execution_mode: str = "manual",
) -> MarketplaceTask:
    task = _get_owned_mp_task(db, task_id, owner_id)
    if task.status in ("ACCEPTED", "REVISION_REQUESTED"):
        _transition_status(db, task, "IN_PROGRESS", owner_id, "Preparing deliverable submission")
    if task.status != "IN_PROGRESS":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Cannot submit result when task status is '{task.status}'",
        )

    cleaned = sanitize_ai_output(payload.content.strip())
    result_hash = bc_service.compute_keccak_hex(cleaned)
    next_version = (max((d.version for d in task.deliverables), default=0)) + 1

    # Duplicate deliverable check against prior version
    if any(d.result_hash == result_hash for d in task.deliverables):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Duplicate deliverable detected (identical content hash to previous submission).",
        )

    summary = (payload.summary or cleaned[:220]).strip()
    db.add(
        TaskDeliverable(
            marketplace_task_id=task.id,
            submitted_by_agent_id=task.assigned_agent_id,
            version=next_version,
            content=cleaned,
            summary=summary,
            result_hash=result_hash,
            execution_mode=execution_mode,
        )
    )
    task.result_hash = result_hash
    if task.linked_task_id:
        linked = db.execute(select(Task).where(Task.id == task.linked_task_id)).scalar_one_or_none()
        if linked:
            linked.result_hash = result_hash

    _transition_status(
        db,
        task,
        "SUBMITTED",
        owner_id,
        f"Deliverable v{next_version} submitted ({result_hash[:12]}...)",
    )
    db.commit()
    db.refresh(task)
    return task


def execute_marketplace_task(
    db: Session,
    owner_id: int,
    task_id: int,
    require_human_approval: bool = False,
) -> MarketplaceTask:
    task = _get_owned_mp_task(db, task_id, owner_id)
    _check_deadline(db, task, owner_id)

    if task.assigned_agent_id is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Assign an agent before executing the task.",
        )

    if task.status in ("ASSIGNED",):
        accept_marketplace_task(db, owner_id, task.id)
        db.refresh(task)

    if task.status in ("ACCEPTED", "REVISION_REQUESTED"):
        _transition_status(db, task, "IN_PROGRESS", owner_id, "AI execution started")
        db.commit()
    elif task.status != "IN_PROGRESS":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Task in status '{task.status}' cannot be executed.",
        )

    use_multi = task.assignment_mode == "multi_agent" or len(task.assignments) > 1
    settings = get_settings()

    if use_multi:
        revision_note = ""
        if task.reviews:
            latest_rev = task.reviews[0]
            if latest_rev.decision == "revision_requested":
                revision_note = f"\n\nRevision Feedback:\n{latest_rev.comments}"

        assigned_agent = _get_owned_agent(db, task.assigned_agent_id, owner_id)
        execution = MultiAgentExecution(
            owner_id=owner_id,
            parent_task_id=task.linked_task_id,
            coordinator_agent_id=(
                assigned_agent.id if assigned_agent.role == "Coordinator" else None
            ),
            user_request=(
                f"Marketplace Task: {task.title}\nCategory: {task.category}\n"
                f"Description: {task.description}\n"
                f"Expected Deliverables: {task.expected_deliverables}{revision_note}"
            ),
            status="Pending",
            human_approval_required=require_human_approval,
        )
        db.add(execution)
        db.flush()
        task.execution_id = execution.id
        db.commit()

        orch = MultiAgentOrchestrator(db=db)
        completed_exec = orch.run_execution(execution.id)
        db.refresh(task)
        if task.linked_task_id and task.assigned_agent_id:
            linked = db.execute(
                select(Task).where(Task.id == task.linked_task_id)
            ).scalar_one_or_none()
            if linked and linked.assigned_agent_id != task.assigned_agent_id:
                linked.assigned_agent_id = task.assigned_agent_id
                db.commit()

        if completed_exec.status == "Completed" and completed_exec.final_output:
            return submit_marketplace_result(
                db=db,
                owner_id=owner_id,
                task_id=task.id,
                payload=SubmitResultRequest(
                    content=completed_exec.final_output,
                    summary=f"Multi-agent output from Execution #{completed_exec.id}",
                ),
                execution_mode="multi_agent",
            )
        if completed_exec.status == "Awaiting Approval":
            return task

        _transition_status(
            db,
            task,
            "FAILED",
            owner_id,
            completed_exec.error_message or f"Orchestration ended with status {completed_exec.status}",
        )
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=completed_exec.error_message or "Multi-agent execution failed.",
        )

    # Single-agent execution reusing Phase 4 engine
    agent = _get_owned_agent(db, task.assigned_agent_id, owner_id)
    llm_svc = LLMProviderService(settings)
    allowed_tools = get_tools_for_role(agent.role)
    sys_prompt = build_agent_system_prompt(agent, [t.name for t in allowed_tools])

    rev_feedback = ""
    if task.reviews and task.reviews[0].decision == "revision_requested":
        rev_feedback = f"\n\nAddress Revision Feedback:\n{task.reviews[0].comments}"

    user_prompt = (
        f"Execute Marketplace Task #{task.id}: {task.title}\n"
        f"Category: {task.category}\n"
        f"Required Skills: {', '.join(task.required_skills)}\n"
        f"{wrap_untrusted_content('task_description', task.description)}\n"
        f"{wrap_untrusted_content('expected_deliverables', task.expected_deliverables)}{rev_feedback}"
    )

    t0 = time.perf_counter()
    try:
        chat_model, provider_used, model_used = llm_svc.get_chat_model(
            provider=agent.llm_provider,
            model=agent.llm_model,
        )
        res = execute_single_agent_graph(
            chat_model=chat_model,
            initial_messages=[
                SystemMessage(content=sys_prompt),
                HumanMessage(content=user_prompt),
            ],
            allowed_tools=allowed_tools,
        )
    except Exception as exc:
        duration_ms = int((time.perf_counter() - t0) * 1000)
        classified = classify_provider_exception(exc, settings)
        err_msg = sanitize_error_message(str(classified), settings)
        db.add(
            AIExecutionLog(
                agent_id=agent.id,
                user_id=owner_id,
                llm_provider=agent.llm_provider,
                model=agent.llm_model,
                status=classified.error_code,
                duration_ms=duration_ms,
                error_message=err_msg,
            )
        )
        _transition_status(db, task, "FAILED", owner_id, err_msg)
        db.commit()
        raise HTTPException(status_code=classified.status_code, detail=err_msg) from exc

    duration_ms = int((time.perf_counter() - t0) * 1000)
    db.add(
        AIExecutionLog(
            agent_id=agent.id,
            user_id=owner_id,
            llm_provider=provider_used,
            model=model_used,
            status="success",
            duration_ms=duration_ms,
            token_usage=res.get("token_usage"),
            tool_calls=res.get("tool_calls") or None,
        )
    )
    db.commit()

    return submit_marketplace_result(
        db=db,
        owner_id=owner_id,
        task_id=task.id,
        payload=SubmitResultRequest(
            content=res["response_text"],
            summary=f"Executed by {agent.name} ({provider_used}/{model_used})",
        ),
        execution_mode="single_agent",
    )


def review_marketplace_task(
    db: Session,
    owner_id: int,
    task_id: int,
    payload: ReviewTaskRequest,
) -> MarketplaceTask:
    task = _get_owned_mp_task(db, task_id, owner_id)
    if not task.deliverables:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot review a task with no submitted deliverables.",
        )

    if task.status == "SUBMITTED":
        _transition_status(db, task, "UNDER_REVIEW", owner_id, "Quality review initiated")
    elif task.status != "UNDER_REVIEW":
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Cannot review task in status '{task.status}'",
        )

    latest = task.deliverables[0]
    word_count = len(latest.content.split())
    quality_score = 85.0 if word_count >= 15 else 45.0
    decision = "approved" if word_count >= 15 else "revision_requested"
    reviewer_type = "ai_coordinator"
    reviewer_agent_id: Optional[int] = None
    comments = (
        payload.comments
        or f"Automated QA assessment: {word_count} words delivered; result hash {latest.result_hash[:12]}... verified non-duplicate. Awaiting final human creator approval."
    )

    # Use Security or Coordinator agent when AI review requested and LLM key configured
    if payload.use_ai_reviewer:
        settings = get_settings()
        sec_agent = db.execute(
            select(Agent).where(
                Agent.owner_id == owner_id,
                Agent.role.in_(["Security", "Coordinator"]),
                Agent.status != "offline",
            )
        ).scalars().first()

        if sec_agent and (
            (sec_agent.llm_provider == "gemini" and settings.gemini_api_key)
            or (sec_agent.llm_provider == "openai" and settings.openai_api_key)
        ):
            reviewer_agent_id = sec_agent.id
            reviewer_type = "ai_security" if sec_agent.role == "Security" else "ai_coordinator"
            try:
                model, _, _ = LLMProviderService(settings).get_chat_model(
                    provider=sec_agent.llm_provider,
                    model=sec_agent.llm_model,
                )
                ai_res = execute_single_agent_graph(
                    chat_model=model,
                    initial_messages=[
                        SystemMessage(content=f"You are {sec_agent.name}, QA & security reviewer."),
                        HumanMessage(
                            content=(
                                f"Assess this deliverable for task '{task.title}' (Expected: {task.expected_deliverables}):\n"
                                f"{latest.content[:3000]}"
                            )
                        ),
                    ],
                    allowed_tools=[],
                )
                comments = f"[AI Review by {sec_agent.name} — Human approval still required] {ai_res['response_text'][:1500]}"
                quality_score = 90.0
            except Exception:
                pass

    db.add(
        TaskReview(
            marketplace_task_id=task.id,
            deliverable_id=latest.id,
            reviewer_type=reviewer_type,
            reviewer_agent_id=reviewer_agent_id,
            reviewer_user_id=owner_id,
            decision=decision,
            quality_score=quality_score,
            comments=comments,
            verified_onchain=False,
        )
    )
    db.commit()
    db.refresh(task)
    return task


def approve_marketplace_task(
    db: Session,
    owner_id: int,
    task_id: int,
    payload: ApproveTaskRequest,
) -> MarketplaceTask:
    task = _get_owned_mp_task(db, task_id, owner_id)
    if not task.deliverables:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot approve a task with no deliverables.",
        )
    if task.status not in ("SUBMITTED", "UNDER_REVIEW"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Task must be SUBMITTED or UNDER_REVIEW before human approval (current: {task.status}).",
        )

    latest = task.deliverables[0]
    _transition_status(db, task, "VERIFIED", owner_id, payload.comments)

    onchain_verified = False
    tx_hash_used: Optional[str] = payload.tx_hash
    settings = get_settings()

    if task.linked_task_id and task.assigned_agent_id:
        agent = _get_owned_agent(db, task.assigned_agent_id, owner_id)
        linked = db.execute(
            select(Task).where(Task.id == task.linked_task_id)
        ).scalar_one_or_none()
        if linked and linked.assigned_agent_id != agent.id:
            linked.assigned_agent_id = agent.id
            db.flush()
        try:
            net = bc_service.get_network_status()
            if (
                net.connected
                and agent.blockchain_agent_id is not None
                and ((settings.deployer_private_key or "").strip() or payload.tx_hash)
            ):
                onchain_res = bc_service.verify_and_reward_task_onchain(
                    db=db,
                    owner_id=owner_id,
                    db_task_id=task.linked_task_id,
                    approved=True,
                    result_text=latest.content,
                    score_delta=payload.score_delta,
                    reason=payload.comments,
                    tx_hash=payload.tx_hash,
                )
                onchain_verified = bool(onchain_res.onchain_verified)
                tx_hash_used = onchain_res.blockchain_tx_hash
                task.blockchain_task_id = onchain_res.blockchain_task_id
                task.blockchain_tx_hash = tx_hash_used
                task.blockchain_network = onchain_res.blockchain_network
                db.add(
                    BlockchainTaskReference(
                        marketplace_task_id=task.id,
                        event_type="TaskVerified",
                        blockchain_task_id=onchain_res.blockchain_task_id,
                        tx_hash=tx_hash_used,
                        network=onchain_res.blockchain_network,
                        result_hash=latest.result_hash,
                        status="confirmed",
                    )
                )
            else:
                db.add(
                    BlockchainTaskReference(
                        marketplace_task_id=task.id,
                        event_type="TaskVerified",
                        result_hash=latest.result_hash,
                        status="pending_sync",
                        error_message="Agent unregistered on-chain or RPC/operator unavailable.",
                    )
                )
        except Exception as exc:
            db.add(
                BlockchainTaskReference(
                    marketplace_task_id=task.id,
                    event_type="TaskVerified",
                    result_hash=latest.result_hash,
                    status="failed",
                    error_message=str(exc)[:250],
                )
            )

    # Record human approval & update off-chain completed count / reputation if not already updated by blockchain service
    db.add(
        TaskReview(
            marketplace_task_id=task.id,
            deliverable_id=latest.id,
            reviewer_type="human_creator",
            reviewer_user_id=owner_id,
            decision="approved",
            quality_score=100.0,
            comments=payload.comments,
            verified_onchain=onchain_verified,
            tx_hash=tx_hash_used,
        )
    )

    if task.assigned_agent_id:
        agent = _get_owned_agent(db, task.assigned_agent_id, owner_id)
        agent.tasks_completed += 1
        if not onchain_verified:
            event_key = f"mp_task:{task.id}:verified"
            existing_rep = db.execute(
                select(ReputationLog).where(
                    ReputationLog.agent_id == agent.id,
                    ReputationLog.event_key == event_key,
                )
            ).scalar_one_or_none()
            if existing_rep is None:
                agent.reputation_score = min(100.0, round(agent.reputation_score + payload.score_delta, 2))
                db.add(
                    ReputationLog(
                        agent_id=agent.id,
                        score_change=float(payload.score_delta),
                        reason=f"Verified Marketplace Task #{task.id}: {payload.comments}",
                        event_key=event_key,
                    )
                )

    for assign in task.assignments:
        assign.status = "completed"

    if task.linked_task_id:
        linked = db.execute(select(Task).where(Task.id == task.linked_task_id)).scalar_one_or_none()
        if linked:
            linked.status = "Completed"
            linked.verification_status = "verified"

    _transition_status(db, task, "COMPLETED", owner_id, "Verified and completed")
    db.commit()
    db.refresh(task)
    return task


def request_task_revision(
    db: Session,
    owner_id: int,
    task_id: int,
    comments: str,
) -> MarketplaceTask:
    task = _get_owned_mp_task(db, task_id, owner_id)
    if not task.deliverables:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No deliverable submitted to revise.",
        )
    if task.status not in ("SUBMITTED", "UNDER_REVIEW"):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Cannot request revision while task is in '{task.status}' status.",
        )

    latest = task.deliverables[0]
    db.add(
        TaskReview(
            marketplace_task_id=task.id,
            deliverable_id=latest.id,
            reviewer_type="human_creator",
            reviewer_user_id=owner_id,
            decision="revision_requested",
            quality_score=50.0,
            comments=comments.strip(),
            verified_onchain=False,
        )
    )
    _transition_status(db, task, "REVISION_REQUESTED", owner_id, comments.strip()[:255])
    db.commit()
    db.refresh(task)
    return task


def reconcile_marketplace_task_blockchain(
    db: Session,
    owner_id: int,
    task_id: int,
) -> MarketplaceTask:
    """
    Reconcile any pending_sync or failed BlockchainTaskReference entries when the
    local Hardhat / RPC node becomes available again.
    """
    task = _get_owned_mp_task(db, task_id, owner_id)
    if task.linked_task_id is None:
        return task

    net = bc_service.get_network_status()
    settings = get_settings()
    if not net.connected or not (settings.deployer_private_key or "").strip():
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Blockchain RPC or operator key is unavailable for reconciliation.",
        )

    # 1) Anchor TaskCreated if never confirmed on-chain
    if task.blockchain_task_id is None and task.status != "CREATED":
        onchain = bc_service.register_task_onchain(db, owner_id, task.linked_task_id)
        task.blockchain_task_id = onchain.blockchain_task_id
        task.blockchain_tx_hash = onchain.blockchain_tx_hash
        task.blockchain_network = onchain.blockchain_network
        db.add(
            BlockchainTaskReference(
                marketplace_task_id=task.id,
                event_type="TaskCreated",
                blockchain_task_id=onchain.blockchain_task_id,
                tx_hash=onchain.blockchain_tx_hash,
                network=onchain.blockchain_network,
                status="confirmed",
            )
        )

    # 2) Anchor TaskVerified if already approved/completed off-chain while node was offline
    already_verified_ref = any(
        r.event_type == "TaskVerified" and r.status == "confirmed"
        for r in task.blockchain_refs
    )
    if (
        task.status in ("VERIFIED", "COMPLETED")
        and not already_verified_ref
        and task.assigned_agent_id is not None
        and task.deliverables
    ):
        agent = _get_owned_agent(db, task.assigned_agent_id, owner_id)
        if agent.blockchain_agent_id is not None:
            latest = task.deliverables[0]
            linked = db.execute(
                select(Task).where(Task.id == task.linked_task_id)
            ).scalar_one_or_none()
            if linked and linked.assigned_agent_id != agent.id:
                linked.assigned_agent_id = agent.id
                db.flush()
            onchain_res = bc_service.verify_and_reward_task_onchain(
                db=db,
                owner_id=owner_id,
                db_task_id=task.linked_task_id,
                approved=True,
                result_text=latest.content,
                score_delta=5,
                reason=f"Reconciled Marketplace Task #{task.id}",
            )
            task.blockchain_task_id = onchain_res.blockchain_task_id
            task.blockchain_tx_hash = onchain_res.blockchain_tx_hash
            task.blockchain_network = onchain_res.blockchain_network
            db.add(
                BlockchainTaskReference(
                    marketplace_task_id=task.id,
                    event_type="TaskVerified",
                    blockchain_task_id=onchain_res.blockchain_task_id,
                    tx_hash=onchain_res.blockchain_tx_hash,
                    network=onchain_res.blockchain_network,
                    result_hash=latest.result_hash,
                    status="confirmed",
                )
            )

    db.commit()
    db.refresh(task)
    return task
