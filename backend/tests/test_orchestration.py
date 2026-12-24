import json
import threading
from unittest.mock import patch

from fastapi.testclient import TestClient
from langchain_core.messages import AIMessage

from app.core.config import Settings
from tests.conftest import create_user_headers


class _OrchestrationMockModel:
    """
    Deterministic mock LangChain model that handles:
    - Coordinator decomposition (parallel Wave 1 + dependent Wave 2)
    - Specialist execution (including upstream context checks)
    - Quality review (optionally rejecting first attempt to test bounded retry!)
    - Final Coordinator synthesis
    """

    def __init__(self, reject_first_review: bool = False) -> None:
        self.reject_first_review = reject_first_review
        self._lock = threading.Lock()
        self.review_calls = 0

    def bind_tools(self, _tools):
        return self

    def invoke(self, messages):
        sys_msg = messages[0].content
        human_msg = messages[-1].content

        if "Analyse the user request and decompose it" in human_msg:
            plan = {
                "analysis": "Complex security & coding task decomposed into parallel research/security + sequential coding.",
                "requires_multi_agent": True,
                "sensitive_operation_detected": False,
                "subtasks": [
                    {
                        "subtask_key": "subtask_1",
                        "title": "Research Smart Contract Vulnerabilities",
                        "description": "Identify reentrancy and access control flaws.",
                        "target_role": "Research",
                        "required_capabilities": ["Information Analysis"],
                        "depends_on": [],
                        "requires_review": True,
                    },
                    {
                        "subtask_key": "subtask_2",
                        "title": "Audit Security Threat Model",
                        "description": "Evaluate privilege escalation risks.",
                        "target_role": "Security",
                        "required_capabilities": ["Vulnerability Identification"],
                        "depends_on": [],
                        "requires_review": True,
                    },
                    {
                        "subtask_key": "subtask_3",
                        "title": "Draft Mitigated Solidity Pattern",
                        "description": "Implement secure checks-effects-interactions pattern.",
                        "target_role": "Coding",
                        "required_capabilities": ["Code Generation"],
                        "depends_on": ["subtask_1", "subtask_2"],
                        "requires_review": True,
                    },
                ],
            }
            return AIMessage(
                content=json.dumps(plan),
                usage_metadata={"input_tokens": 40, "output_tokens": 80, "total_tokens": 120},
            )

        if "Evaluate whether the specialist output satisfies" in human_msg:
            with self._lock:
                self.review_calls += 1
                call_idx = self.review_calls
            if self.reject_first_review and call_idx == 1:
                verdict = {
                    "approved": False,
                    "reason": "Need deeper explanation of mitigations.",
                }
            else:
                verdict = {
                    "approved": True,
                    "reason": "Verified complete and consistent.",
                }
            return AIMessage(
                content=json.dumps(verdict),
                usage_metadata={"input_tokens": 30, "output_tokens": 20, "total_tokens": 50},
            )

        if "Synthesise the approved specialist outputs" in human_msg:
            return AIMessage(
                content="## Final Combined Multi-Agent Report\n\nAll specialist findings and mitigated code patterns were verified and merged.",
                usage_metadata={"input_tokens": 60, "output_tokens": 40, "total_tokens": 100},
            )

        # Specialist execution
        has_upstream = "Upstream Subtask Findings" in human_msg
        role_line = sys_msg.splitlines()[1] if len(sys_msg.splitlines()) > 1 else "Role: Specialist"
        return AIMessage(
            content=f"Deliverable from {role_line}. Upstream context received={has_upstream}. Mitigation details included cleanly.",
            usage_metadata={"input_tokens": 35, "output_tokens": 35, "total_tokens": 70},
        )


def test_full_multi_agent_parallel_sequential_review_and_isolation(
    test_client: TestClient,
) -> None:
    headers_a = create_user_headers(test_client, "orch_a", "orch_a@example.com")
    headers_b = create_user_headers(test_client, "orch_b", "orch_b@example.com")

    # Seed the 5 starter specialist agents for User A
    seed_resp = test_client.post("/api/agents/seed-defaults", headers=headers_a)
    assert seed_resp.status_code == 201

    mock_model = _OrchestrationMockModel(reject_first_review=True)
    with (
        patch(
            "app.agents.llm_provider.LLMProviderService.get_chat_model",
            return_value=(mock_model, "gemini", "gemini-2.5-flash"),
        ),
        patch(
            "app.agents.orchestrator.get_settings",
            return_value=Settings(
                orchestration_max_agent_executions=15,
                orchestration_max_retries=1,
            ),
        ),
    ):
        exec_resp = test_client.post(
            "/api/orchestration/execute",
            headers=headers_a,
            json={
                "request": "Research blockchain security vulnerabilities and prepare a mitigated coding solution.",
                "run_in_background": False,
            },
        )
    assert exec_resp.status_code == 202, exec_resp.text
    detail = exec_resp.json()
    exec_id = detail["id"]

    assert detail["status"] == "Completed"
    assert detail["final_output"] is not None
    assert "Final Combined Multi-Agent Report" in detail["final_output"]
    assert len(detail["execution_plan"]["waves"]) == 2
    assert set(detail["execution_plan"]["waves"][0]) == {"subtask_1", "subtask_2"}
    assert detail["execution_plan"]["waves"][1] == ["subtask_3"]

    # Confirm 3 subtasks without duplicate records after retry
    subtasks = test_client.get(
        f"/api/orchestration/{exec_id}/subtasks", headers=headers_a
    ).json()
    assert len(subtasks) == 3
    assert all(s["status"] == "Completed" for s in subtasks)
    assert any(s["retry_count"] == 1 for s in subtasks)

    # Confirm shared context propagated to subtask_3
    sub3 = next(s for s in subtasks if s["subtask_key"] == "subtask_3")
    assert "Upstream context received=True" in sub3["output"]

    # Confirm inter-agent messages & participating agents
    msgs = test_client.get(
        f"/api/orchestration/{exec_id}/messages", headers=headers_a
    ).json()
    msg_types = {m["message_type"] for m in msgs}
    assert {
        "TASK_ASSIGNMENT",
        "INFORMATION_SHARING",
        "RESULT_SUBMISSION",
        "REVIEW_REQUEST",
        "REVIEW_RESPONSE",
    }.issubset(msg_types)

    agents = test_client.get(
        f"/api/orchestration/{exec_id}/agents", headers=headers_a
    ).json()
    assert len(agents) >= 3

    result = test_client.get(
        f"/api/orchestration/{exec_id}/result", headers=headers_a
    ).json()
    assert result["status"] == "Completed"
    assert result["token_usage"]["total_tokens"] > 0

    # Shared Task integration: parent task + 3 child tasks persisted cleanly without duplicates
    tasks_resp = test_client.get("/api/tasks", headers=headers_a).json()
    assert tasks_resp["total"] == 4
    assert all(t["status"] == "Completed" for t in tasks_resp["items"])

    # User B data isolation
    assert test_client.get(f"/api/orchestration/{exec_id}", headers=headers_b).status_code == 403
    assert test_client.get(f"/api/orchestration/{exec_id}/messages", headers=headers_b).status_code == 403
    assert test_client.post(f"/api/orchestration/{exec_id}/cancel", headers=headers_b).status_code == 403


def test_orchestration_approval_gate_cancellation_and_limits(
    test_client: TestClient,
) -> None:
    headers = create_user_headers(test_client, "ctrl_user", "ctrl@example.com")

    # Fails cleanly when user has 0 agents
    no_agent_resp = test_client.post(
        "/api/orchestration/execute",
        headers=headers,
        json={"request": "Run analysis without agents", "run_in_background": False},
    )
    assert no_agent_resp.status_code == 400

    test_client.post("/api/agents/seed-defaults", headers=headers)

    mock_model = _OrchestrationMockModel(reject_first_review=False)
    with patch(
        "app.agents.llm_provider.LLMProviderService.get_chat_model",
        return_value=(mock_model, "gemini", "gemini-2.5-flash"),
    ):
        # Test Human Approval pause & cancel
        paused = test_client.post(
            "/api/orchestration/execute",
            headers=headers,
            json={
                "request": "Prepare sensitive treasury transfer policy",
                "require_human_approval": True,
                "run_in_background": False,
            },
        )
        assert paused.status_code == 202
        paused_data = paused.json()
        assert paused_data["status"] == "Awaiting Approval"
        exec_id = paused_data["id"]

        cancel_resp = test_client.post(
            f"/api/orchestration/{exec_id}/cancel",
            headers=headers,
        )
        assert cancel_resp.status_code == 200
        assert cancel_resp.json()["status"] == "Cancelled"
