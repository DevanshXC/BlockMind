from unittest.mock import patch

from fastapi.testclient import TestClient
from langchain_core.messages import AIMessage

from tests.conftest import create_user_headers


class _MockSuccessChatModel:
    def bind_tools(self, _tools):
        return self

    def invoke(self, messages):
        last_human = [m.content for m in messages if m.type == "human"][-1]
        history_count = sum(1 for m in messages if m.type in ("human", "ai"))
        return AIMessage(
            content=f"Mocked agent reply to '{last_human}' (context_msgs={history_count})",
            usage_metadata={"input_tokens": 18, "output_tokens": 14, "total_tokens": 32},
        )


class _MockRateLimitChatModel:
    def bind_tools(self, _tools):
        return self

    def invoke(self, _messages):
        raise RuntimeError("429 RESOURCE_EXHAUSTED: Rate limit exceeded")


def test_seed_starter_agents_and_llm_status(test_client: TestClient) -> None:
    headers = create_user_headers(test_client, "llm_user", "llm_user@example.com")

    status_resp = test_client.get("/api/llm/status", headers=headers)
    assert status_resp.status_code == 200
    status_data = status_resp.json()
    assert status_data["default_provider"] in ("gemini", "openai")
    assert "gemini_configured" in status_data
    assert "openai_configured" in status_data

    seed_resp = test_client.post("/api/agents/seed-defaults", headers=headers)
    assert seed_resp.status_code == 201
    seeded = seed_resp.json()
    assert len(seeded) == 5
    assert {a["role"] for a in seeded} == {
        "Research",
        "Coding",
        "Security",
        "Financial",
        "Coordinator",
    }

    # Calling seed-defaults again is idempotent (creates 0 duplicates)
    seed_again = test_client.post("/api/agents/seed-defaults", headers=headers)
    assert seed_again.status_code == 201
    assert len(seed_again.json()) == 0


def test_chat_persistence_context_isolation_and_deletion(test_client: TestClient) -> None:
    headers_a = create_user_headers(test_client, "chat_a", "chat_a@example.com")
    headers_b = create_user_headers(test_client, "chat_b", "chat_b@example.com")

    agent = test_client.post(
        "/api/agents",
        headers=headers_a,
        json={
            "name": "Aetheris-R1",
            "description": "Research specialist agent for structured analysis.",
            "role": "Research",
            "capabilities": ["Information Analysis"],
            "system_prompt": "You are Aetheris-R1.",
            "llm_provider": "gemini",
            "llm_model": "gemini-2.5-flash",
        },
    ).json()
    agent_id = agent["id"]

    with patch(
        "app.agents.llm_provider.LLMProviderService.get_chat_model",
        return_value=(_MockSuccessChatModel(), "gemini", "gemini-2.5-flash"),
    ):
        # Turn 1: creates new conversation
        turn1 = test_client.post(
            f"/api/agents/{agent_id}/chat",
            headers=headers_a,
            json={"message": "Summarise BlockMind architecture"},
        )
        assert turn1.status_code == 200, turn1.text
        data1 = turn1.json()
        conv_id = data1["conversation_id"]
        assert "Summarise BlockMind architecture" in data1["assistant_message"]["content"]
        assert data1["execution_log"]["status"] == "success"
        assert data1["execution_log"]["token_usage"]["total_tokens"] == 32

        # Turn 2: continues conversation with prior context
        turn2 = test_client.post(
            f"/api/conversations/{conv_id}/messages",
            headers=headers_a,
            json={"message": "Now list the key security risks"},
        )
        assert turn2.status_code == 200
        assert "context_msgs=3" in turn2.json()["assistant_message"]["content"]

    # Retrieve conversations and detail
    convs_resp = test_client.get(f"/api/agents/{agent_id}/conversations", headers=headers_a)
    assert convs_resp.status_code == 200
    assert len(convs_resp.json()) == 1

    detail_resp = test_client.get(f"/api/conversations/{conv_id}", headers=headers_a)
    assert detail_resp.status_code == 200
    assert len(detail_resp.json()["messages"]) == 4

    # Execution history recorded both turns
    exec_resp = test_client.get(f"/api/agents/{agent_id}/execution-history", headers=headers_a)
    assert exec_resp.status_code == 200
    assert len(exec_resp.json()) == 2

    # User B cannot access User A's agent chat or conversation
    assert (
        test_client.post(
            f"/api/agents/{agent_id}/chat",
            headers=headers_b,
            json={"message": "Unauthorized"},
        ).status_code
        == 403
    )
    assert test_client.get(f"/api/conversations/{conv_id}", headers=headers_b).status_code == 403
    assert test_client.delete(f"/api/conversations/{conv_id}", headers=headers_b).status_code == 403

    # User A deletes conversation
    del_resp = test_client.delete(f"/api/conversations/{conv_id}", headers=headers_a)
    assert del_resp.status_code == 204
    assert test_client.get(f"/api/conversations/{conv_id}", headers=headers_a).status_code == 404


def test_chat_failure_on_missing_key_and_rate_limit_logs_cleanly(
    test_client: TestClient,
) -> None:
    headers = create_user_headers(test_client, "err_user", "err_user@example.com")
    agent = test_client.post(
        "/api/agents",
        headers=headers,
        json={
            "name": "FailSafe-Agent",
            "description": "Agent used for error handling tests.",
            "role": "Coding",
            "capabilities": ["Code Generation"],
            "system_prompt": "You are FailSafe-Agent.",
            "llm_provider": "gemini",
            "llm_model": "gemini-2.5-flash",
        },
    ).json()
    agent_id = agent["id"]

    # Missing API key returns 400 and logs invalid_config without creating fake assistant reply
    missing_resp = test_client.post(
        f"/api/agents/{agent_id}/chat",
        headers=headers,
        json={"message": "Write a Python function"},
    )
    assert missing_resp.status_code == 400
    assert "GEMINI_API_KEY" in missing_resp.json()["detail"]

    # Rate limit error returns 429 and logs rate_limited
    with patch(
        "app.agents.llm_provider.LLMProviderService.get_chat_model",
        return_value=(_MockRateLimitChatModel(), "gemini", "gemini-2.5-flash"),
    ):
        rl_resp = test_client.post(
            f"/api/agents/{agent_id}/chat",
            headers=headers,
            json={"message": "Trigger rate limit"},
        )
    assert rl_resp.status_code == 429

    # Verify both failures were audited and zero fake conversations exist
    exec_logs = test_client.get(
        f"/api/agents/{agent_id}/execution-history", headers=headers
    ).json()
    assert len(exec_logs) == 2
    assert {log["status"] for log in exec_logs} == {"invalid_config", "rate_limited"}

    convs = test_client.get(
        f"/api/agents/{agent_id}/conversations", headers=headers
    ).json()
    assert len(convs) == 0
