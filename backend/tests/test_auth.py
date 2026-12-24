from fastapi.testclient import TestClient


def test_register_login_and_current_user(test_client: TestClient) -> None:
    reg_resp = test_client.post(
        "/api/auth/register",
        json={
            "username": "alice_dev",
            "email": "Alice@Example.com",
            "password": "SecurePassword123!",
        },
    )
    assert reg_resp.status_code == 201
    reg_data = reg_resp.json()
    assert "access_token" in reg_data
    assert reg_data["user"]["email"] == "alice@example.com"
    assert reg_data["user"]["username"] == "alice_dev"
    assert "hashed_password" not in reg_data["user"]

    # Duplicate email conflict
    dup_resp = test_client.post(
        "/api/auth/register",
        json={
            "username": "alice_2",
            "email": "alice@example.com",
            "password": "SecurePassword123!",
        },
    )
    assert dup_resp.status_code == 409

    # Valid login
    login_resp = test_client.post(
        "/api/auth/login",
        json={"email": "alice@example.com", "password": "SecurePassword123!"},
    )
    assert login_resp.status_code == 200
    token = login_resp.json()["access_token"]

    # Protected route succeeds with token
    me_resp = test_client.get(
        "/api/users/me",
        headers={"Authorization": f"Bearer {token}"},
    )
    assert me_resp.status_code == 200
    assert me_resp.json()["email"] == "alice@example.com"


def test_invalid_credentials_and_protected_route_rejection(
    test_client: TestClient,
) -> None:
    test_client.post(
        "/api/auth/register",
        json={
            "username": "bob_dev",
            "email": "bob@example.com",
            "password": "BobPassword123!",
        },
    )

    bad_login = test_client.post(
        "/api/auth/login",
        json={"email": "bob@example.com", "password": "WrongPassword!"},
    )
    assert bad_login.status_code == 401

    no_auth = test_client.get("/api/users/me")
    assert no_auth.status_code == 401

    bad_token = test_client.get(
        "/api/users/me",
        headers={"Authorization": "Bearer not-a-valid-jwt"},
    )
    assert bad_token.status_code == 401
