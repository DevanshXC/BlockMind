import json
from unittest.mock import patch

from fastapi.testclient import TestClient
from langchain_core.messages import AIMessage
from web3 import Web3

from app.core.config import Settings
from tests.conftest import create_user_headers
from tests.test_blockchain import HARDHAT_TEST_OPERATOR_KEY


class _SingleAgentExecMock:
    def bind_tools(self, _tools):
        return self

    def invoke(self, _messages):
        return AIMessage(
            content=(
                "## Security Audit Deliverable\n\n"
                "Verified checks-effects-interactions pattern, added role guards, "
                "and documented mitigation steps across smart contract entry points."
            ),
            usage_metadata={"input_tokens": 30, "output_tokens": 40, "total_tokens": 70},
        )


def test_marketplace_matching_lifecycle_revisions_and_isolation(
    test_client: TestClient,
) -> None:
    headers_a = create_user_headers(test_client, "mp_alice", "mp_alice@example.com")
    headers_b = create_user_headers(test_client, "mp_bob", "mp_bob@example.com")

    # Seed 5 starter agents + add an offline agent
    seed = test_client.post("/api/agents/seed-defaults", headers=headers_a)
    assert seed.status_code == 201
    agents = seed.json()
    security_agent = next(a for a in agents if a["role"] == "Security")

    offline_agent = test_client.post(
        "/api/agents",
        headers=headers_a,
        json={
            "name": "Offline-Sec",
            "description": "Offline security agent for unavailability testing.",
            "role": "Security",
            "capabilities": ["Vulnerability Identification"],
            "system_prompt": "Offline agent",
            "status": "offline",
        },
    ).json()

    # Discover & filter marketplace agents
    disc = test_client.get(
        "/api/marketplace/agents?category=Cybersecurity&skill=Vulnerability",
        headers=headers_a,
    )
    assert disc.status_code == 200
    assert any(a["id"] == security_agent["id"] for a in disc.json())

    # Intelligent matching recommendation check
    match_resp = test_client.post(
        "/api/marketplace/match-agents",
        headers=headers_a,
        json={
            "title": "Smart Contract Vulnerability Audit",
            "description": "Audit Solidity smart contracts for reentrancy and access control flaws.",
            "category": "Cybersecurity",
            "required_skills": ["Vulnerability Identification", "Mitigation Recommendations"],
            "complexity": "high",
        },
    )
    assert match_resp.status_code == 200
    match_data = match_resp.json()
    assert match_data["recommended_multi_agent"] is True
    assert match_data["recommendations"][0]["role"] == "Security"

    # 1. Create & publish task with optional budget
    create_resp = test_client.post(
        "/api/marketplace/tasks",
        headers=headers_a,
        json={
            "title": "Audit Vault Smart Contract",
            "description": "Perform defensive security analysis and produce mitigation report.",
            "category": "Cybersecurity",
            "required_skills": ["Defensive Security Analysis", "Vulnerability Identification"],
            "complexity": "medium",
            "expected_deliverables": "Detailed vulnerability checklist and fixes",
            "assignment_mode": "auto",
            "budget": {"amount": 250.0, "currency": "CREDITS"},
            "publish_immediately": True,
        },
    )
    assert create_resp.status_code == 201, create_resp.text
    task = create_resp.json()
    task_id = task["id"]
    assert task["status"] == "PUBLISHED"
    assert task["budget"]["amount"] == 250.0
    assert task["budget"]["payment_status"] == "budget_agreed"

    # Cannot approve before submission/verification
    bad_approve = test_client.post(
        f"/api/marketplace/tasks/{task_id}/approve",
        headers=headers_a,
        json={"comments": "Premature approval", "score_delta": 5},
    )
    assert bad_approve.status_code == 400

    # Reject offline agent assignment
    bad_assign = test_client.post(
        f"/api/marketplace/tasks/{task_id}/assign",
        headers=headers_a,
        json={"agent_id": offline_agent["id"]},
    )
    assert bad_assign.status_code == 400

    # Assign Security agent manually
    assign_resp = test_client.post(
        f"/api/marketplace/tasks/{task_id}/assign",
        headers=headers_a,
        json={"agent_id": security_agent["id"]},
    )
    assert assign_resp.status_code == 200
    assert assign_resp.json()["status"] == "ASSIGNED"

    # Reject duplicate assignment of same agent
    dup_assign = test_client.post(
        f"/api/marketplace/tasks/{task_id}/assign",
        headers=headers_a,
        json={"agent_id": security_agent["id"]},
    )
    assert dup_assign.status_code == 409

    # Accept task
    acc_resp = test_client.post(
        f"/api/marketplace/tasks/{task_id}/accept", headers=headers_a
    )
    assert acc_resp.status_code == 200
    assert acc_resp.json()["status"] == "ACCEPTED"

    # Execute single-agent task with mocked LLM -> SUBMITTED v1
    with patch(
        "app.agents.llm_provider.LLMProviderService.get_chat_model",
        return_value=(_SingleAgentExecMock(), "gemini", "gemini-2.5-flash"),
    ):
        exec_resp = test_client.post(
            f"/api/marketplace/tasks/{task_id}/execute",
            headers=headers_a,
            json={"run_in_background": False},
        )
    assert exec_resp.status_code == 200, exec_resp.text
    assert exec_resp.json()["status"] == "SUBMITTED"
    assert len(exec_resp.json()["deliverables"]) == 1
    assert exec_resp.json()["result_hash"].startswith("0x")

    # Run QA review -> UNDER_REVIEW
    rev_resp = test_client.post(
        f"/api/marketplace/tasks/{task_id}/review",
        headers=headers_a,
        json={"use_ai_reviewer": False},
    )
    assert rev_resp.status_code == 200
    assert rev_resp.json()["status"] == "UNDER_REVIEW"

    # Request revision -> REVISION_REQUESTED
    req_rev = test_client.post(
        f"/api/marketplace/tasks/{task_id}/request-revision",
        headers=headers_a,
        json={"comments": "Please add gas impact notes."},
    )
    assert req_rev.status_code == 200
    assert req_rev.json()["status"] == "REVISION_REQUESTED"

    # Resubmit identical content -> 409 duplicate detection
    same_content = exec_resp.json()["deliverables"][0]["content"]
    dup_sub = test_client.post(
        f"/api/marketplace/tasks/{task_id}/submit-result",
        headers=headers_a,
        json={"content": same_content},
    )
    assert dup_sub.status_code == 409

    # Submit updated deliverable v2 -> SUBMITTED
    v2_sub = test_client.post(
        f"/api/marketplace/tasks/{task_id}/submit-result",
        headers=headers_a,
        json={
            "content": same_content + "\n\nAdded gas analysis and deployment checklist.",
            "summary": "Revised v2 deliverable with gas notes",
        },
    )
    assert v2_sub.status_code == 200
    assert v2_sub.json()["status"] == "SUBMITTED"
    assert len(v2_sub.json()["deliverables"]) == 2

    # Human approval -> VERIFIED -> COMPLETED
    app_resp = test_client.post(
        f"/api/marketplace/tasks/{task_id}/approve",
        headers=headers_a,
        json={"comments": "Verified complete v2 deliverable", "score_delta": 6},
    )
    assert app_resp.status_code == 200
    app_data = app_resp.json()
    assert app_data["status"] == "COMPLETED"
    history_states = [h["to_status"] for h in app_data["status_history"]]
    assert "VERIFIED" in history_states and "COMPLETED" in history_states

    # Summary reflects completed task
    summary = test_client.get("/api/marketplace/summary", headers=headers_a).json()
    assert summary["completed_tasks"] == 1

    # User B data isolation
    assert test_client.get(f"/api/marketplace/tasks/{task_id}", headers=headers_b).status_code == 403
    assert test_client.delete(f"/api/marketplace/tasks/{task_id}", headers=headers_b).status_code == 403


def test_marketplace_multi_agent_and_onchain_verification(
    test_client: TestClient,
) -> None:
    headers = create_user_headers(test_client, "mp_multi", "mp_multi@example.com")
    agents = test_client.post("/api/agents/seed-defaults", headers=headers).json()
    coordinator = next(a for a in agents if a["role"] == "Coordinator")
    research = next(a for a in agents if a["role"] == "Research")

    # Optionally test live Hardhat verification when node is online
    w3 = Web3(Web3.HTTPProvider("http://127.0.0.1:8545", request_kwargs={"timeout": 2}))
    hardhat_up = w3.is_connected()

    dev_settings = Settings(
        blockchain_rpc_url="http://127.0.0.1:8545",
        chain_id=31337,
        deployer_private_key=HARDHAT_TEST_OPERATOR_KEY if hardhat_up else "",
    )

    if hardhat_up:
        with patch("app.blockchain.service.get_settings", return_value=dev_settings):
            # Give coordinator unique name if needed or register directly
            unique_coord = test_client.post(
                "/api/agents",
                headers=headers,
                json={
                    "name": f"CoordMP-{w3.eth.block_number}",
                    "description": "On-chain marketplace coordinator.",
                    "role": "Coordinator",
                    "capabilities": ["Task Brief Preparation"],
                    "system_prompt": "Coordinator agent.",
                },
            ).json()
            test_client.post(
                "/api/blockchain/register-agent",
                headers=headers,
                json={"agent_id": unique_coord["id"]},
            )
            coordinator_id = unique_coord["id"]
    else:
        coordinator_id = coordinator["id"]

    class _MultiMock:
        def bind_tools(self, _tools):
            return self

        def invoke(self, messages):
            txt = messages[-1].content
            if "Analyse the user request and decompose it" in txt:
                return AIMessage(
                    content=json.dumps(
                        {
                            "analysis": "Multi-agent research & coordination plan",
                            "requires_multi_agent": True,
                            "sensitive_operation_detected": False,
                            "subtasks": [
                                {
                                    "subtask_key": "subtask_1",
                                    "title": "Research Market Factors",
                                    "description": "Analyse key decentralised AI network benchmarks.",
                                    "target_role": "Research",
                                    "required_capabilities": ["Information Analysis"],
                                    "depends_on": [],
                                    "requires_review": False,
                                }
                            ],
                        }
                    )
                )
            if "Synthesise the approved specialist outputs" in txt:
                return AIMessage(
                    content="## Combined Multi-Agent Marketplace Report\n\nAll specialist findings verified."
                )
            return AIMessage(
                content="Specialist benchmark research findings with detailed comparative metrics."
            )

    with (
        patch("app.blockchain.service.get_settings", return_value=dev_settings),
        patch("app.services.marketplace_service.get_settings", return_value=dev_settings),
        patch(
            "app.agents.llm_provider.LLMProviderService.get_chat_model",
            return_value=(_MultiMock(), "gemini", "gemini-2.5-flash"),
        ),
    ):
        task = test_client.post(
            "/api/marketplace/tasks",
            headers=headers,
            json={
                "title": "Multi-Agent Decentralised Benchmark",
                "description": "Coordinate research and synthesis across agents.",
                "category": "Research",
                "required_skills": ["Information Analysis", "Task Brief Preparation"],
                "complexity": "high",
                "expected_deliverables": "Comprehensive benchmark dossier",
                "assignment_mode": "multi_agent",
                "publish_immediately": True,
            },
        ).json()

        test_client.post(
            f"/api/marketplace/tasks/{task['id']}/assign",
            headers=headers,
            json={
                "agent_id": coordinator_id,
                "multi_agent": True,
                "collaborator_agent_ids": [research["id"]],
            },
        )

        exec_res = test_client.post(
            f"/api/marketplace/tasks/{task['id']}/execute",
            headers=headers,
            json={"run_in_background": False},
        )
        assert exec_res.status_code == 200, exec_res.text
        assert exec_res.json()["status"] == "SUBMITTED"
        assert exec_res.json()["execution_id"] is not None

        subtasks = test_client.get(
            f"/api/marketplace/tasks/{task['id']}/subtasks", headers=headers
        ).json()
        assert len(subtasks) == 1

        approved = test_client.post(
            f"/api/marketplace/tasks/{task['id']}/approve",
            headers=headers,
            json={"comments": "Approved multi-agent deliverable", "score_delta": 7},
        ).json()
        assert approved["status"] == "COMPLETED"
        if hardhat_up:
            assert any(
                r["event_type"] == "TaskVerified" and r["status"] == "confirmed"
                for r in approved["blockchain_refs"]
            )
