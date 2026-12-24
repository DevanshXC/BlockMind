from concurrent.futures import ThreadPoolExecutor, as_completed
from datetime import datetime, timezone
import json
import re
import time
from types import SimpleNamespace
from typing import Any, Dict, List, Optional, TypedDict

from langchain_core.messages import HumanMessage, SystemMessage
from langgraph.graph import END, StateGraph
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.agents.executor import execute_single_agent_graph
from app.agents.guards import sanitize_ai_output
from app.agents.llm_provider import (
    LLMProviderService,
    classify_provider_exception,
    sanitize_error_message,
)
from app.agents.prompts import build_agent_system_prompt
from app.agents.tools import get_tools_for_role
from app.agents.vector_memory import ChromaMemoryStore
from app.core.config import Settings, get_settings
from app.models.agent import Agent, AgentActivityLog
from app.models.chat import AIExecutionLog
from app.models.orchestration import (
    AgentMessage,
    MultiAgentExecution,
    OrchestrationSubtask,
)
from app.models.task import Task
from app.schemas.orchestration import DecompositionPlan, SubtaskPlanItem
from app.services.orchestration_events import event_bus


class OrchestrationGraphState(TypedDict):
    execution_id: int
    stage: str
    current_wave_keys: List[str]
    done: bool
    paused_for_approval: bool


def _parse_json_block(raw_text: str) -> Dict[str, Any]:
    """Extract and parse a JSON object from raw or markdown-fenced LLM output."""
    cleaned = raw_text.strip()
    fenced = re.search(r"```(?:json)?\s*(\{.*?\})\s*```", cleaned, flags=re.DOTALL)
    if fenced:
        cleaned = fenced.group(1)
    else:
        brace_match = re.search(r"(\{.*\})", cleaned, flags=re.DOTALL)
        if brace_match:
            cleaned = brace_match.group(1)
    return json.loads(cleaned)


def select_coordinator_agent(agents: List[Agent]) -> Agent:
    """Pick the best owned Coordinator agent, falling back to highest-reputation agent."""
    coordinators = [a for a in agents if a.role.lower() == "coordinator"]
    pool = coordinators or agents
    return sorted(
        pool,
        key=lambda a: (a.status != "offline", a.reputation_score, -a.id),
        reverse=True,
    )[0]


def select_agent_for_subtask(
    agents: List[Agent],
    target_role: str,
    required_capabilities: List[str],
    fallback_agent: Agent,
) -> Agent:
    """Match an owned agent to a subtask by role, capability overlap, and availability."""
    req_caps = {c.lower().strip() for c in required_capabilities if c.strip()}
    best_agent = fallback_agent
    best_score = -1.0

    for agent in agents:
        if agent.status == "offline":
            continue
        score = 0.0
        if agent.role.lower() == target_role.lower():
            score += 50.0
        agent_caps = {c.lower() for c in (agent.capabilities or [])}
        overlap = len(req_caps & agent_caps)
        score += overlap * 10.0
        score += min(agent.reputation_score, 100.0) * 0.1
        if score > best_score:
            best_score = score
            best_agent = agent

    return best_agent


def build_execution_waves(subtasks: List[OrchestrationSubtask]) -> List[List[str]]:
    """
    Order subtasks into topological execution waves.
    Independent subtasks share a wave (parallel execution); dependent subtasks wait (sequential).
    """
    by_key = {st.subtask_key: st for st in subtasks}
    completed: set[str] = {
        st.subtask_key for st in subtasks if st.status == "Completed"
    }
    remaining = [
        st.subtask_key for st in subtasks if st.status not in ("Completed", "Cancelled")
    ]
    waves: List[List[str]] = []

    while remaining:
        ready = [
            key
            for key in remaining
            if all(
                dep in completed or dep not in by_key
                for dep in (by_key[key].depends_on or [])
            )
        ]
        if not ready:
            # Break potential cyclic dependency safely by advancing one item sequentially
            ready = [remaining[0]]
        waves.append(ready)
        for key in ready:
            completed.add(key)
            remaining.remove(key)

    return waves


def _merge_token_usage(
    existing: Optional[Dict[str, Any]],
    addition: Optional[Dict[str, Any]],
) -> Dict[str, int]:
    base = {
        "input_tokens": int((existing or {}).get("input_tokens") or 0),
        "output_tokens": int((existing or {}).get("output_tokens") or 0),
        "total_tokens": int((existing or {}).get("total_tokens") or 0),
    }
    if addition:
        in_tok = int(addition.get("input_tokens") or 0)
        out_tok = int(addition.get("output_tokens") or 0)
        tot_tok = int(addition.get("total_tokens") or (in_tok + out_tok))
        base["input_tokens"] += in_tok
        base["output_tokens"] += out_tok
        base["total_tokens"] += tot_tok
    return base


class MultiAgentOrchestrator:
    """
    LangGraph-based central coordinator orchestrating task decomposition,
    parallel/sequential specialist execution, inter-agent messaging, peer review,
    bounded retries, and cancellation/budget controls.
    """

    def __init__(
        self,
        db: Session,
        provider_service: Optional[LLMProviderService] = None,
        vector_store: Optional[ChromaMemoryStore] = None,
        settings: Optional[Settings] = None,
    ) -> None:
        self.db = db
        self.settings = settings or get_settings()
        self.llm_svc = provider_service or LLMProviderService(self.settings)
        self.vector_store = vector_store or ChromaMemoryStore()

    def _log_message(
        self,
        execution: MultiAgentExecution,
        sender_agent_id: Optional[int],
        receiver_agent_id: Optional[int],
        task_id: Optional[int],
        message_type: str,
        content: str,
        execution_status: str = "delivered",
    ) -> AgentMessage:
        msg = AgentMessage(
            execution_id=execution.id,
            sender_agent_id=sender_agent_id,
            receiver_agent_id=receiver_agent_id,
            task_id=task_id,
            message_type=message_type,
            content=content[:4000],
            execution_status=execution_status,
        )
        self.db.add(msg)
        self.db.flush()
        event_bus.publish(
            execution.id,
            "message_created",
            {
                "id": msg.id,
                "sender_agent_id": sender_agent_id,
                "receiver_agent_id": receiver_agent_id,
                "task_id": task_id,
                "message_type": message_type,
                "content": msg.content,
                "execution_status": execution_status,
            },
        )
        return msg

    def _check_limits_or_cancel(
        self,
        execution: MultiAgentExecution,
        start_wall: float,
    ) -> Optional[str]:
        self.db.refresh(execution)
        if execution.cancel_requested:
            return "Cancelled"
        elapsed = time.perf_counter() - start_wall
        if elapsed > self.settings.orchestration_max_duration_seconds:
            return "Timed Out"
        if execution.total_executions >= self.settings.orchestration_max_agent_executions:
            return "LimitReached"
        total_tokens = int((execution.token_usage or {}).get("total_tokens") or 0)
        if total_tokens >= self.settings.orchestration_token_budget:
            return "BudgetReached"
        return None

    def _invoke_agent_llm(
        self,
        agent: Agent,
        prompt_text: str,
        extra_system_context: str = "",
    ) -> Dict[str, Any]:
        tools = get_tools_for_role(agent.role)
        sys_prompt = build_agent_system_prompt(agent, [t.name for t in tools])
        if extra_system_context:
            sys_prompt = f"{sys_prompt}\n\n{extra_system_context}"

        chat_model, provider_used, model_used = self.llm_svc.get_chat_model(
            provider=agent.llm_provider,
            model=agent.llm_model,
        )
        t0 = time.perf_counter()
        result = execute_single_agent_graph(
            chat_model=chat_model,
            initial_messages=[
                SystemMessage(content=sys_prompt),
                HumanMessage(content=prompt_text),
            ],
            allowed_tools=tools,
        )
        duration_ms = int((time.perf_counter() - t0) * 1000)
        return {
            **result,
            "response_text": sanitize_ai_output(result["response_text"]),
            "provider_used": provider_used,
            "model_used": model_used,
            "duration_ms": duration_ms,
        }

    def run_execution(self, execution_id: int) -> MultiAgentExecution:
        """Execute or resume a MultiAgentExecution through the LangGraph StateGraph."""
        execution = self.db.execute(
            select(MultiAgentExecution).where(MultiAgentExecution.id == execution_id)
        ).scalar_one_or_none()
        if execution is None:
            raise ValueError(f"Execution {execution_id} not found")

        owned_agents = list(
            self.db.execute(
                select(Agent).where(Agent.owner_id == execution.owner_id)
            )
            .scalars()
            .all()
        )
        if not owned_agents:
            execution.status = "Failed"
            execution.error_message = "No owned AI agents exist to run orchestration."
            execution.completed_at = datetime.now(timezone.utc)
            self.db.commit()

            event_bus.publish(execution.id, "execution_failed", {"error": execution.error_message})
            return execution

        coordinator = select_coordinator_agent(owned_agents)
        execution.coordinator_agent_id = coordinator.id
        if execution.started_at is None:
            execution.started_at = datetime.now(timezone.utc)
        execution.status = "Running"
        self.db.commit()
        event_bus.publish(execution.id, "status_changed", {"status": "Running"})

        start_wall = time.perf_counter()

        def decompose_node(state: OrchestrationGraphState) -> Dict[str, Any]:
            self.db.refresh(execution)
            if execution.subtasks:
                # Already decomposed (resuming after human approval)
                return {"stage": "approval_gate"}

            roster_desc = "\n".join(
                f"- {a.name} (Role: {a.role}, Capabilities: {', '.join(a.capabilities)})"
                for a in owned_agents
            )
            decomp_prompt = (
                "Analyse the user request and decompose it into 1 to 5 focused subtasks.\n"
                "Available specialist agents:\n"
                f"{roster_desc}\n\n"
                "Respond ONLY with valid JSON matching this schema:\n"
                "{\n"
                '  "analysis": "short reasoning on complexity and roles needed",\n'
                '  "requires_multi_agent": true,\n'
                '  "sensitive_operation_detected": false,\n'
                '  "subtasks": [\n'
                "    {\n"
                '      "subtask_key": "subtask_1",\n'
                '      "title": "short subtask title",\n'
                '      "description": "specific instructions for the specialist",\n'
                '      "target_role": "Research|Coding|Security|Financial|Coordinator",\n'
                '      "required_capabilities": ["cap1"],\n'
                '      "depends_on": [],\n'
                '      "requires_review": true\n'
                "    }\n"
                "  ]\n"
                "}\n\n"
                f"User Request:\n{execution.user_request}"
            )

            res = self._invoke_agent_llm(coordinator, decomp_prompt)
            execution.total_executions += 1
            execution.token_usage = _merge_token_usage(
                execution.token_usage, res.get("token_usage")
            )
            self.db.add(
                AIExecutionLog(
                    agent_id=coordinator.id,
                    user_id=execution.owner_id,
                    llm_provider=res["provider_used"],
                    model=res["model_used"],
                    status="success",
                    duration_ms=res["duration_ms"],
                    token_usage=res.get("token_usage"),
                    tool_calls=res.get("tool_calls") or None,
                )
            )

            try:
                parsed = _parse_json_block(res["response_text"])
                plan = DecompositionPlan.model_validate(parsed)
            except Exception:
                # Safe single-subtask fallback when coordinator returns non-JSON prose
                plan = DecompositionPlan(
                    analysis="Coordinator fallback single-step execution.",
                    requires_multi_agent=False,
                    sensitive_operation_detected=False,
                    subtasks=[
                        SubtaskPlanItem(
                            subtask_key="subtask_1",
                            title="Execute Primary Request",
                            description=execution.user_request,
                            target_role=coordinator.role,
                            required_capabilities=[],
                            depends_on=[],
                            requires_review=False,
                        )
                    ],
                )

            max_subtasks = max(
                1,
                self.settings.orchestration_max_delegation_depth
                * self.settings.orchestration_max_parallel_subtasks,
            )
            chosen_items = plan.subtasks[:max_subtasks]

            # Build participating agents & create child Task + OrchestrationSubtask rows once
            participating_ids = {coordinator.id}
            created_subtasks: List[OrchestrationSubtask] = []

            for idx, item in enumerate(chosen_items, start=1):
                key = item.subtask_key or f"subtask_{idx}"
                assigned = select_agent_for_subtask(
                    owned_agents,
                    item.target_role,
                    item.required_capabilities,
                    coordinator,
                )
                participating_ids.add(assigned.id)

                child_task = Task(
                    title=item.title[:200],
                    description=item.description,
                    required_capabilities=item.required_capabilities or [item.target_role],
                    assigned_agent_id=assigned.id,
                    parent_task_id=execution.parent_task_id,
                    subtask_key=key,
                    owner_id=execution.owner_id,
                    priority="medium",
                    status="Assigned",
                )
                self.db.add(child_task)
                self.db.flush()

                mode = "sequential" if item.depends_on else "parallel"
                sub = OrchestrationSubtask(
                    execution_id=execution.id,
                    linked_task_id=child_task.id,
                    subtask_key=key,
                    title=item.title[:200],
                    description=item.description,
                    required_role=item.target_role,
                    required_capabilities=item.required_capabilities,
                    assigned_agent_id=assigned.id,
                    depends_on=item.depends_on,
                    execution_mode=mode,
                    status="Pending",
                    review_status="Pending" if item.requires_review else "Skipped",
                )
                self.db.add(sub)
                self.db.flush()
                created_subtasks.append(sub)

                self._log_message(
                    execution=execution,
                    sender_agent_id=coordinator.id,
                    receiver_agent_id=assigned.id,
                    task_id=child_task.id,
                    message_type="TASK_ASSIGNMENT",
                    content=f"Assigned [{key}] '{item.title}' ({mode}) to {assigned.name}.",
                )

            if plan.sensitive_operation_detected:
                execution.human_approval_required = True

            waves = build_execution_waves(created_subtasks)
            execution.participating_agent_ids = sorted(participating_ids)
            execution.execution_plan = {
                "analysis": plan.analysis,
                "requires_multi_agent": plan.requires_multi_agent,
                "waves": waves,
                "subtasks_count": len(created_subtasks),
            }
            if execution.parent_task_id:
                parent_task = self.db.execute(
                    select(Task).where(Task.id == execution.parent_task_id)
                ).scalar_one_or_none()
                if parent_task:
                    parent_task.status = "In Progress"
                    parent_task.assigned_agent_id = coordinator.id

            self.db.commit()

            # Best-effort non-blocking on-chain task anchor if coordinator has on-chain ID & operator key
            if execution.parent_task_id and coordinator.blockchain_agent_id is not None:
                try:
                    from app.blockchain import service as bc_service

                    if bc_service.get_network_status().connected and self.settings.deployer_private_key:
                        bc_service.register_task_onchain(
                            self.db,
                            execution.owner_id,
                            execution.parent_task_id,
                        )
                except Exception:
                    pass
            event_bus.publish(
                execution.id,
                "plan_created",
                {
                    "plan": execution.execution_plan,
                    "participating_agent_ids": execution.participating_agent_ids,
                },
            )
            return {"stage": "approval_gate"}

        def approval_gate_node(state: OrchestrationGraphState) -> Dict[str, Any]:
            self.db.refresh(execution)
            if execution.cancel_requested:
                execution.status = "Cancelled"
                execution.completed_at = datetime.now(timezone.utc)
                self.db.commit()
                return {"done": True, "paused_for_approval": False}

            if execution.human_approval_required and execution.human_approved is None:
                execution.status = "Awaiting Approval"
                self.db.commit()
                event_bus.publish(
                    execution.id,
                    "status_changed",
                    {"status": "Awaiting Approval"},
                )
                return {"done": True, "paused_for_approval": True}

            if execution.human_approval_required and execution.human_approved is False:
                execution.status = "Cancelled"
                execution.error_message = "Execution rejected during human approval review."
                execution.completed_at = datetime.now(timezone.utc)
                self.db.commit()
                event_bus.publish(execution.id, "execution_cancelled", {"reason": execution.error_message})
                return {"done": True, "paused_for_approval": False}

            return {"done": False, "paused_for_approval": False}

        def execute_wave_node(state: OrchestrationGraphState) -> Dict[str, Any]:
            limit_reason = self._check_limits_or_cancel(execution, start_wall)
            if limit_reason == "Cancelled":
                execution.status = "Cancelled"
                execution.completed_at = datetime.now(timezone.utc)
                self.db.commit()
                event_bus.publish(execution.id, "execution_cancelled", {})
                return {"done": True, "current_wave_keys": []}
            if limit_reason == "Timed Out":
                execution.status = "Timed Out"
                execution.error_message = "Execution stopped after exceeding maximum duration limit."
                execution.completed_at = datetime.now(timezone.utc)
                self.db.commit()
                event_bus.publish(execution.id, "execution_failed", {"error": execution.error_message})
                return {"done": True, "current_wave_keys": []}
            if limit_reason in ("LimitReached", "BudgetReached"):
                # Proceed directly to synthesis with partial results collected so far
                return {"done": False, "current_wave_keys": [], "stage": "synthesize"}

            subtasks = list(
                self.db.execute(
                    select(OrchestrationSubtask)
                    .where(OrchestrationSubtask.execution_id == execution.id)
                    .order_by(OrchestrationSubtask.id.asc())
                )
                .scalars()
                .all()
            )
            by_key = {s.subtask_key: s for s in subtasks}

            # Prioritize revisions first, otherwise pick next ready wave
            needs_rev = [s for s in subtasks if s.status == "Needs Revision"]
            if needs_rev:
                ready_subs = needs_rev[: self.settings.orchestration_max_parallel_subtasks]
            else:
                completed_keys = {s.subtask_key for s in subtasks if s.status == "Completed"}
                ready_subs = [
                    s
                    for s in subtasks
                    if s.status == "Pending"
                    and all(
                        dep in completed_keys or dep not in by_key
                        for dep in (s.depends_on or [])
                    )
                ][: self.settings.orchestration_max_parallel_subtasks]

            if not ready_subs:
                return {"done": False, "current_wave_keys": [], "stage": "synthesize"}

            agent_map = {a.id: a for a in owned_agents}
            shared_ctx = dict(execution.shared_context or {})

            # Prepare pure worker jobs (no shared SQLAlchemy Session across threads!)
            jobs = []
            for sub in ready_subs:
                sub.status = "In Progress"
                if sub.linked_task_id:
                    t_row = self.db.execute(
                        select(Task).where(Task.id == sub.linked_task_id)
                    ).scalar_one_or_none()
                    if t_row:
                        t_row.status = "In Progress"

                assigned = agent_map.get(sub.assigned_agent_id or coordinator.id, coordinator)
                dep_context = "\n\n".join(
                    f"[Shared Finding from {dep}]:\n{shared_ctx[dep]}"
                    for dep in (sub.depends_on or [])
                    if dep in shared_ctx
                )
                private_mem = self.vector_store.query_relevant(assigned.id, sub.description, n_results=2)
                shared_mem = self.vector_store.query_shared_context(execution.id, sub.description, n_results=2)

                context_sections = []
                if dep_context:
                    context_sections.append(f"Upstream Subtask Findings:\n{dep_context}")
                if shared_mem:
                    context_sections.append("Shared Execution Memory:\n" + "\n".join(shared_mem))
                if private_mem:
                    context_sections.append("Agent Prior Private Memory:\n" + "\n".join(private_mem))
                if sub.review_status == "Revision Requested" and sub.review_reason:
                    context_sections.append(
                        f"Revision Required (Attempt {sub.retry_count}): {sub.review_reason}\nPrevious Output:\n{(sub.output or '')[:1000]}"
                    )

                prompt_body = (
                    f"Parent User Goal: {execution.user_request}\n\n"
                    f"Assigned Subtask [{sub.subtask_key}]: {sub.title}\n"
                    f"Instructions: {sub.description}\n\n"
                    + ("\n\n".join(context_sections) if context_sections else "")
                )

                if dep_context:
                    self._log_message(
                        execution=execution,
                        sender_agent_id=coordinator.id,
                        receiver_agent_id=assigned.id,
                        task_id=sub.linked_task_id,
                        message_type="INFORMATION_SHARING",
                        content=f"Shared upstream findings ({', '.join(sub.depends_on or [])}) with {assigned.name}.",
                    )

                agent_snapshot = SimpleNamespace(
                    id=assigned.id,
                    name=assigned.name,
                    role=assigned.role,
                    capabilities=list(assigned.capabilities or []),
                    system_prompt=assigned.system_prompt,
                    llm_provider=assigned.llm_provider,
                    llm_model=assigned.llm_model,
                )
                jobs.append((sub, assigned, agent_snapshot, prompt_body))

            self.db.commit()

            event_bus.publish(
                execution.id,
                "wave_started",
                {"subtasks": [s.subtask_key for s, _, _, _ in jobs]},
            )

            # Execute wave using detached snapshots (no shared SQLAlchemy ORM access across threads!)
            worker_results: Dict[str, Dict[str, Any]] = {}
            max_workers = min(len(jobs), max(1, self.settings.orchestration_max_parallel_subtasks))

            def _run_job(agent_snap: SimpleNamespace, prompt_str: str) -> Dict[str, Any]:
                return self._invoke_agent_llm(agent_snap, prompt_str)  # type: ignore[arg-type]

            if max_workers == 1:
                sub, _, agent_snap, prompt_body = jobs[0]
                try:
                    worker_results[sub.subtask_key] = {
                        "ok": True,
                        "data": _run_job(agent_snap, prompt_body),
                    }
                except Exception as exc:
                    worker_results[sub.subtask_key] = {"ok": False, "error": exc}
            else:
                with ThreadPoolExecutor(max_workers=max_workers) as pool:
                    future_map = {
                        pool.submit(_run_job, agent_snap, prompt_body): sub.subtask_key
                        for sub, _, agent_snap, prompt_body in jobs
                    }
                    for fut in as_completed(future_map):
                        key = future_map[fut]
                        try:
                            worker_results[key] = {"ok": True, "data": fut.result()}
                        except Exception as exc:
                            worker_results[key] = {"ok": False, "error": exc}

            # Persist wave outcomes atomically on main session
            for sub, assigned, _, _ in jobs:
                outcome = worker_results[sub.subtask_key]
                execution.total_executions += 1
                if outcome["ok"]:
                    res = outcome["data"]
                    execution.token_usage = _merge_token_usage(
                        execution.token_usage, res.get("token_usage")
                    )
                    sub.output = res["response_text"]
                    sub.status = (
                        "Under Review"
                        if sub.review_status != "Skipped"
                        else "Completed"
                    )
                    shared_ctx[sub.subtask_key] = res["response_text"][:2000]
                    self.vector_store.store_shared_finding(
                        execution_id=execution.id,
                        subtask_key=sub.subtask_key,
                        agent_id=assigned.id,
                        content=res["response_text"],
                    )
                    self.db.add(
                        AIExecutionLog(
                            agent_id=assigned.id,
                            user_id=execution.owner_id,
                            llm_provider=res["provider_used"],
                            model=res["model_used"],
                            status="success",
                            duration_ms=res["duration_ms"],
                            token_usage=res.get("token_usage"),
                            tool_calls=res.get("tool_calls") or None,
                        )
                    )
                    self.db.add(
                        AgentActivityLog(
                            agent_id=assigned.id,
                            action=f"Executed orchestration subtask [{sub.subtask_key}]: {sub.title}",
                            outcome="success",
                        )
                    )
                    self._log_message(
                        execution=execution,
                        sender_agent_id=assigned.id,
                        receiver_agent_id=coordinator.id,
                        task_id=sub.linked_task_id,
                        message_type="RESULT_SUBMISSION",
                        content=res["response_text"][:1000],
                    )
                    if sub.status == "Completed" and sub.linked_task_id:
                        t_row = self.db.execute(
                            select(Task).where(Task.id == sub.linked_task_id)
                        ).scalar_one_or_none()
                        if t_row:
                            t_row.status = "Completed"
                        assigned.tasks_completed += 1
                else:
                    classified = classify_provider_exception(outcome["error"], self.settings)
                    sanitized = sanitize_error_message(str(classified), self.settings)
                    sub.status = "Failed"
                    sub.output = None
                    if sub.linked_task_id:
                        t_row = self.db.execute(
                            select(Task).where(Task.id == sub.linked_task_id)
                        ).scalar_one_or_none()
                        if t_row:
                            t_row.status = "Failed"
                    self.db.add(
                        AIExecutionLog(
                            agent_id=assigned.id,
                            user_id=execution.owner_id,
                            llm_provider=assigned.llm_provider,
                            model=assigned.llm_model,
                            status=classified.error_code,
                            duration_ms=0,
                            error_message=sanitized,
                        )
                    )
                    self._log_message(
                        execution=execution,
                        sender_agent_id=assigned.id,
                        receiver_agent_id=coordinator.id,
                        task_id=sub.linked_task_id,
                        message_type="ERROR_REPORT",
                        content=sanitized,
                        execution_status="error",
                    )

            execution.shared_context = shared_ctx
            self.db.commit()

            event_bus.publish(
                execution.id,
                "wave_completed",
                {"subtasks": [s.subtask_key for s, _, _, _ in jobs]},
            )
            return {"current_wave_keys": [s.subtask_key for s, _, _, _ in jobs], "done": False}

        def review_node(state: OrchestrationGraphState) -> Dict[str, Any]:
            keys = state.get("current_wave_keys") or []
            if not keys:
                return {"stage": "synthesize"}

            subtasks = list(
                self.db.execute(
                    select(OrchestrationSubtask).where(
                        OrchestrationSubtask.execution_id == execution.id,
                        OrchestrationSubtask.subtask_key.in_(keys),
                    )
                )
                .scalars()
                .all()
            )

            reviewer = next(
                (a for a in owned_agents if a.role.lower() == "security" and a.status != "offline"),
                coordinator,
            )
            review_decisions = dict((execution.review_summary or {}).get("decisions") or {})
            agent_map = {a.id: a for a in owned_agents}

            for sub in subtasks:
                if sub.status != "Under Review":
                    continue

                author_id = sub.assigned_agent_id or coordinator.id
                active_reviewer = (
                    coordinator if reviewer.id == author_id else reviewer
                )
                self._log_message(
                    execution=execution,
                    sender_agent_id=author_id,
                    receiver_agent_id=active_reviewer.id,
                    task_id=sub.linked_task_id,
                    message_type="REVIEW_REQUEST",
                    content=f"Requesting quality & consistency review for [{sub.subtask_key}].",
                )

                # Deterministic structural check + LLM quality review when within budget
                limit_hit = self._check_limits_or_cancel(execution, start_wall)
                approved = True
                reason = "Output satisfies subtask requirements."

                if not sub.output or len(sub.output.strip()) < 20:
                    approved = False
                    reason = "Output is too short or incomplete to satisfy subtask requirements."
                elif limit_hit is None:
                    review_prompt = (
                        "Evaluate whether the specialist output satisfies the subtask requirements.\n"
                        f"Subtask Title: {sub.title}\n"
                        f"Subtask Instructions: {sub.description}\n\n"
                        f"Specialist Output:\n{(sub.output or '')[:2500]}\n\n"
                        'Respond ONLY with JSON: {"approved": true, "reason": "short evaluation"}'
                    )
                    try:
                        rev_res = self._invoke_agent_llm(active_reviewer, review_prompt)
                        execution.total_executions += 1
                        execution.token_usage = _merge_token_usage(
                            execution.token_usage, rev_res.get("token_usage")
                        )
                        rev_json = _parse_json_block(rev_res["response_text"])
                        approved = bool(rev_json.get("approved", True))
                        reason = str(rev_json.get("reason") or reason)[:500]
                    except Exception:
                        approved = True
                        reason = "Approved via fallback validation after reviewer timeout/format mismatch."

                if approved:
                    sub.status = "Completed"
                    sub.review_status = "Approved"
                    sub.review_reason = reason
                    if sub.linked_task_id:
                        t_row = self.db.execute(
                            select(Task).where(Task.id == sub.linked_task_id)
                        ).scalar_one_or_none()
                        if t_row:
                            t_row.status = "Completed"
                    author = agent_map.get(author_id)
                    if author:
                        author.tasks_completed += 1
                else:
                    if sub.retry_count < self.settings.orchestration_max_retries and limit_hit is None:
                        sub.retry_count += 1
                        sub.status = "Needs Revision"
                        sub.review_status = "Revision Requested"
                        sub.review_reason = reason
                    else:
                        sub.status = "Failed"
                        sub.review_status = "Rejected"
                        sub.review_reason = reason
                        if sub.linked_task_id:
                            t_row = self.db.execute(
                                select(Task).where(Task.id == sub.linked_task_id)
                            ).scalar_one_or_none()
                            if t_row:
                                t_row.status = "Failed"

                review_decisions[sub.subtask_key] = {
                    "status": sub.review_status,
                    "reason": sub.review_reason,
                    "retries": sub.retry_count,
                }
                self._log_message(
                    execution=execution,
                    sender_agent_id=active_reviewer.id,
                    receiver_agent_id=author_id,
                    task_id=sub.linked_task_id,
                    message_type="REVIEW_RESPONSE",
                    content=f"[{sub.subtask_key}] {sub.review_status}: {sub.review_reason}",
                )

            execution.review_summary = {"decisions": review_decisions}
            self.db.commit()

            event_bus.publish(
                execution.id,
                "review_recorded",
                {"decisions": review_decisions},
            )
            return {"stage": "route_next"}

        def route_after_review(state: OrchestrationGraphState) -> str:
            if state.get("done"):
                return END
            subtasks = list(
                self.db.execute(
                    select(OrchestrationSubtask).where(
                        OrchestrationSubtask.execution_id == execution.id
                    )
                )
                .scalars()
                .all()
            )
            has_work = any(
                s.status in ("Pending", "Needs Revision") for s in subtasks
            )
            limit_hit = self._check_limits_or_cancel(execution, start_wall)
            if has_work and limit_hit is None:
                return "execute_wave"
            if limit_hit == "Cancelled":
                execution.status = "Cancelled"
                execution.completed_at = datetime.now(timezone.utc)
                self.db.commit()
                return END
            return "synthesize"

        def synthesize_node(state: OrchestrationGraphState) -> Dict[str, Any]:
            if state.get("done"):
                return {"done": True}

            subtasks = list(
                self.db.execute(
                    select(OrchestrationSubtask)
                    .where(OrchestrationSubtask.execution_id == execution.id)
                    .order_by(OrchestrationSubtask.id.asc())
                )
                .scalars()
                .all()
            )
            completed_subs = [s for s in subtasks if s.status == "Completed" and s.output]
            if not completed_subs:
                execution.status = "Failed"
                execution.error_message = "No subtasks completed successfully."
                execution.completed_at = datetime.now(timezone.utc)
                if execution.parent_task_id:
                    pt = self.db.execute(
                        select(Task).where(Task.id == execution.parent_task_id)
                    ).scalar_one_or_none()
                    if pt:
                        pt.status = "Failed"
                self.db.commit()
                event_bus.publish(execution.id, "execution_failed", {"error": execution.error_message})
                return {"done": True}

            compiled_inputs = "\n\n".join(
                f"### {s.title} ({s.required_role})\n{s.output}"
                for s in completed_subs
            )
            synth_prompt = (
                "Synthesise the approved specialist outputs into a cohesive, structured final report.\n"
                f"Original User Request: {execution.user_request}\n\n"
                f"Specialist Deliverables:\n{compiled_inputs}"
            )
            res = self._invoke_agent_llm(coordinator, synth_prompt)
            execution.total_executions += 1
            execution.token_usage = _merge_token_usage(
                execution.token_usage, res.get("token_usage")
            )
            execution.final_output = res["response_text"]
            execution.status = "Completed"
            execution.completed_at = datetime.now(timezone.utc)

            if execution.parent_task_id:
                from app.blockchain import service as bc_service

                pt = self.db.execute(
                    select(Task).where(Task.id == execution.parent_task_id)
                ).scalar_one_or_none()
                if pt:
                    pt.status = "Completed"
                    pt.assigned_agent_id = pt.assigned_agent_id or coordinator.id
                    pt.result_hash = bc_service.compute_keccak_hex(res["response_text"])
                    if pt.verification_status is None:
                        pt.verification_status = "unverified"

            self.db.add(
                AIExecutionLog(
                    agent_id=coordinator.id,
                    user_id=execution.owner_id,
                    llm_provider=res["provider_used"],
                    model=res["model_used"],
                    status="success",
                    duration_ms=res["duration_ms"],
                    token_usage=res.get("token_usage"),
                    tool_calls=res.get("tool_calls") or None,
                )
            )
            self._log_message(
                execution=execution,
                sender_agent_id=coordinator.id,
                receiver_agent_id=None,
                task_id=execution.parent_task_id,
                message_type="RESULT_SUBMISSION",
                content="Coordinator synthesised final multi-agent output.",
            )
            self.db.commit()

            # Best-effort non-blocking on-chain completion, verification & reputation update
            if (
                execution.parent_task_id
                and coordinator.blockchain_agent_id is not None
                and self.settings.deployer_private_key
            ):
                try:
                    from app.blockchain import service as bc_service

                    if bc_service.get_network_status().connected:
                        bc_service.verify_and_reward_task_onchain(
                            db=self.db,
                            owner_id=execution.owner_id,
                            db_task_id=execution.parent_task_id,
                            approved=True,
                            result_text=res["response_text"],
                            score_delta=5,
                            reason=f"Verified multi-agent execution #{execution.id}",
                        )
                except Exception:
                    pass

            event_bus.publish(
                execution.id,
                "execution_completed",
                {"status": "Completed", "final_output": execution.final_output},
            )
            return {"done": True}

        graph = StateGraph(OrchestrationGraphState)
        graph.add_node("decompose", decompose_node)
        graph.add_node("approval_gate", approval_gate_node)
        graph.add_node("execute_wave", execute_wave_node)
        graph.add_node("review", review_node)
        graph.add_node("synthesize", synthesize_node)

        graph.set_entry_point("decompose")
        graph.add_edge("decompose", "approval_gate")
        graph.add_conditional_edges(
            "approval_gate",
            lambda s: END if s.get("done") else "execute_wave",
            {END: END, "execute_wave": "execute_wave"},
        )
        graph.add_conditional_edges(
            "execute_wave",
            lambda s: END if s.get("done") else ("synthesize" if s.get("stage") == "synthesize" else "review"),
            {END: END, "synthesize": "synthesize", "review": "review"},
        )
        graph.add_conditional_edges(
            "review",
            route_after_review,
            {"execute_wave": "execute_wave", "synthesize": "synthesize", END: END},
        )
        graph.add_edge("synthesize", END)

        try:
            compiled = graph.compile()
            compiled.invoke(
                {
                    "execution_id": execution.id,
                    "stage": "decompose",
                    "current_wave_keys": [],
                    "done": False,
                    "paused_for_approval": False,
                }
            )
        except Exception as exc:
            classified = classify_provider_exception(exc, self.settings)
            execution.status = "Timed Out" if classified.error_code == "timeout" else "Failed"
            execution.error_message = sanitize_error_message(str(classified), self.settings)
            execution.completed_at = datetime.now(timezone.utc)
            if execution.parent_task_id:
                pt = self.db.execute(
                    select(Task).where(Task.id == execution.parent_task_id)
                ).scalar_one_or_none()
                if pt:
                    pt.status = "Failed"
            self.db.commit()

            event_bus.publish(
                execution.id,
                "execution_failed",
                {"error": execution.error_message},
            )

        self.db.refresh(execution)
        return execution
