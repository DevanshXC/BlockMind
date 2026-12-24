from fastapi.testclient import TestClient

from tests.conftest import create_user_headers


def test_task_lifecycle_assignment_and_isolation(test_client: TestClient) -> None:
    headers_a = create_user_headers(test_client, "task_a", "task_a@example.com")
    headers_b = create_user_headers(test_client, "task_b", "task_b@example.com")

    agent_a = test_client.post(
        "/api/agents",
        headers=headers_a,
        json={
            "name": "Sentinel-S9",
            "description": "Security audit agent inspecting smart contracts.",
            "role": "Security",
            "capabilities": ["Smart Contract Audit"],
            "system_prompt": "You are Sentinel-S9, a zero-trust auditor.",
        },
    ).json()

    agent_b = test_client.post(
        "/api/agents",
        headers=headers_b,
        json={
            "name": "External-Agent",
            "description": "Owned by user B for isolation testing.",
            "role": "Coding",
            "capabilities": ["Python"],
            "system_prompt": "You are External-Agent.",
        },
    ).json()

    # Create task without assignment -> Pending
    task_resp = test_client.post(
        "/api/tasks",
        headers=headers_a,
        json={
            "title": "Audit Escrow Contract",
            "description": "Review state transitions and access control checks.",
            "required_capabilities": ["Smart Contract Audit"],
            "priority": "critical",
        },
    )
    assert task_resp.status_code == 201
    task = task_resp.json()
    task_id = task["id"]
    assert task["status"] == "Pending"
    assert task["assigned_agent_id"] is None

    # Cannot mark Completed before assignment
    early_complete = test_client.post(
        f"/api/tasks/{task_id}/status",
        headers=headers_a,
        json={"status": "Completed"},
    )
    assert early_complete.status_code == 400

    # Cannot assign user B's agent
    cross_assign = test_client.post(
        f"/api/tasks/{task_id}/assign",
        headers=headers_a,
        json={"agent_id": agent_b["id"]},
    )
    assert cross_assign.status_code == 403

    # Assign user A's agent -> Assigned (never auto-completed)
    assign_resp = test_client.post(
        f"/api/tasks/{task_id}/assign",
        headers=headers_a,
        json={"agent_id": agent_a["id"]},
    )
    assert assign_resp.status_code == 200
    assert assign_resp.json()["status"] == "Assigned"
    assert assign_resp.json()["assigned_agent_id"] == agent_a["id"]

    # Transition status explicitly: In Progress -> Completed
    in_prog = test_client.post(
        f"/api/tasks/{task_id}/status",
        headers=headers_a,
        json={"status": "In Progress"},
    )
    assert in_prog.status_code == 200
    assert in_prog.json()["status"] == "In Progress"

    completed = test_client.post(
        f"/api/tasks/{task_id}/status",
        headers=headers_a,
        json={"status": "Completed"},
    )
    assert completed.status_code == 200
    assert completed.json()["status"] == "Completed"

    # Verify agent tasks_completed incremented
    updated_agent = test_client.get(
        f"/api/agents/{agent_a['id']}", headers=headers_a
    ).json()
    assert updated_agent["tasks_completed"] == 1

    # User B cannot access task
    assert test_client.get(f"/api/tasks/{task_id}", headers=headers_b).status_code == 403
