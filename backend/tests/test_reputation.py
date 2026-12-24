from fastapi.testclient import TestClient

from tests.conftest import create_user_headers


def test_reputation_updates_deduplication_and_history(
    test_client: TestClient,
) -> None:
    headers_a = create_user_headers(test_client, "rep_a", "rep_a@example.com")
    headers_b = create_user_headers(test_client, "rep_b", "rep_b@example.com")

    agent = test_client.post(
        "/api/agents",
        headers=headers_a,
        json={
            "name": "Quantora-F2",
            "description": "Financial analyst evaluating task pricing.",
            "role": "Financial",
            "capabilities": ["ROI Forecasting"],
            "system_prompt": "You are Quantora-F2, a quantitative analyst.",
        },
    ).json()
    agent_id = agent["id"]

    # Controlled reputation update
    upd = test_client.post(
        "/api/reputation/update",
        headers=headers_a,
        json={
            "agent_id": agent_id,
            "score_change": 12.5,
            "reason": "Completed Task #101 accurately",
            "event_key": "task:101:completed",
        },
    )
    assert upd.status_code == 201

    # Duplicate event_key is rejected
    dup = test_client.post(
        "/api/reputation/update",
        headers=headers_a,
        json={
            "agent_id": agent_id,
            "score_change": 12.5,
            "reason": "Completed Task #101 accurately",
            "event_key": "task:101:completed",
        },
    )
    assert dup.status_code == 409

    # Zero score change rejected
    zero = test_client.post(
        "/api/reputation/update",
        headers=headers_a,
        json={"agent_id": agent_id, "score_change": 0, "reason": "No-op"},
    )
    assert zero.status_code == 422

    # Summary reflects 50 + 12.5 = 62.5 and explicitly marks not blockchain-verified
    summary = test_client.get(f"/api/reputation/{agent_id}", headers=headers_a)
    assert summary.status_code == 200
    assert summary.json()["reputation_score"] == 62.5
    assert summary.json()["is_blockchain_verified"] is False

    history = test_client.get(
        f"/api/reputation/{agent_id}/history", headers=headers_a
    )
    assert history.status_code == 200
    assert len(history.json()) == 1

    # User B cannot update or inspect User A's agent reputation
    assert (
        test_client.get(f"/api/reputation/{agent_id}", headers=headers_b).status_code
        == 403
    )
