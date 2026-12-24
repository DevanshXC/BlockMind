from fastapi.testclient import TestClient

from tests.conftest import create_user_headers


def test_agent_crud_history_and_isolation(test_client: TestClient) -> None:
    headers_a = create_user_headers(test_client, "user_a", "a@example.com")
    headers_b = create_user_headers(test_client, "user_b", "b@example.com")

    create_resp = test_client.post(
        "/api/agents",
        headers=headers_a,
        json={
            "name": "Aetheris-R1",
            "description": "Autonomous research specialist for literature synthesis.",
            "role": "Research",
            "capabilities": ["Literature Synthesis", "Protocol Analysis", "Literature Synthesis"],
            "system_prompt": "You are Aetheris-R1, a methodical research agent.",
            "llm_provider": "gemini",
            "llm_model": "gemini-2.5-flash",
            "status": "active",
        },
    )
    assert create_resp.status_code == 201
    agent = create_resp.json()
    agent_id = agent["id"]
    assert agent["capabilities"] == ["Literature Synthesis", "Protocol Analysis"]
    assert agent["reputation_score"] == 50.0

    # List & search
    list_resp = test_client.get("/api/agents?search=Aetheris&role=Research", headers=headers_a)
    assert list_resp.status_code == 200
    assert list_resp.json()["total"] == 1

    # User B cannot see A's agent in list or by ID
    list_b = test_client.get("/api/agents", headers=headers_b)
    assert list_b.status_code == 200
    assert list_b.json()["total"] == 0

    forbidden_get = test_client.get(f"/api/agents/{agent_id}", headers=headers_b)
    assert forbidden_get.status_code == 403

    forbidden_put = test_client.put(
        f"/api/agents/{agent_id}",
        headers=headers_b,
        json={"name": "Hijacked"},
    )
    assert forbidden_put.status_code == 403

    # Update agent
    update_resp = test_client.put(
        f"/api/agents/{agent_id}",
        headers=headers_a,
        json={"status": "busy", "description": "Updated deep-research agent configuration."},
    )
    assert update_resp.status_code == 200
    assert update_resp.json()["status"] == "busy"

    # Activity history recorded create + update
    hist_resp = test_client.get(f"/api/agents/{agent_id}/history", headers=headers_a)
    assert hist_resp.status_code == 200
    assert len(hist_resp.json()) >= 2

    # Delete agent
    del_resp = test_client.delete(f"/api/agents/{agent_id}", headers=headers_a)
    assert del_resp.status_code == 204

    get_deleted = test_client.get(f"/api/agents/{agent_id}", headers=headers_a)
    assert get_deleted.status_code == 404
