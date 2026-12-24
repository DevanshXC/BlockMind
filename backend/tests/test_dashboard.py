from fastapi.testclient import TestClient

from tests.conftest import create_user_headers


def test_dashboard_stats_activity_and_performance(test_client: TestClient) -> None:
    headers = create_user_headers(test_client, "dash_user", "dash@example.com")

    # Empty initial state
    empty_stats = test_client.get("/api/dashboard/stats", headers=headers).json()
    assert empty_stats == {
        "total_agents": 0,
        "active_agents": 0,
        "total_tasks": 0,
        "completed_tasks": 0,
        "pending_tasks": 0,
        "average_reputation": 0.0,
    }

    agent = test_client.post(
        "/api/agents",
        headers=headers,
        json={
            "name": "Nexus-Prime",
            "description": "Coordinator agent delegating multi-agent tasks.",
            "role": "Coordinator",
            "capabilities": ["Task Decomposition"],
            "system_prompt": "You are Nexus-Prime, the coordinator.",
            "status": "active",
        },
    ).json()

    task = test_client.post(
        "/api/tasks",
        headers=headers,
        json={
            "title": "Synthesise Roadmap",
            "description": "Coordinate multi-domain synthesis across specialists.",
            "required_capabilities": ["Task Decomposition"],
            "assigned_agent_id": agent["id"],
            "priority": "high",
        },
    ).json()

    test_client.post(
        f"/api/tasks/{task['id']}/status",
        headers=headers,
        json={"status": "Completed"},
    )

    stats = test_client.get("/api/dashboard/stats", headers=headers).json()
    assert stats["total_agents"] == 1
    assert stats["active_agents"] == 1
    assert stats["total_tasks"] == 1
    assert stats["completed_tasks"] == 1
    assert stats["pending_tasks"] == 0
    assert stats["average_reputation"] == 50.0

    activity = test_client.get("/api/dashboard/activity", headers=headers)
    assert activity.status_code == 200
    assert len(activity.json()["items"]) >= 2

    perf = test_client.get("/api/dashboard/performance", headers=headers)
    assert perf.status_code == 200
    assert perf.json()["items"][0]["tasks_completed"] == 1
