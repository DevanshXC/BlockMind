from fastapi.testclient import TestClient

from app.main import app


def test_root_endpoint() -> None:
    with TestClient(app) as client:
        response = client.get("/")
    assert response.status_code == 200
    payload = response.json()
    assert payload["service"] == "BlockMind"
    assert payload["docs"] == "/docs"
    assert payload["health"] == "/api/v1/health"


def test_health_endpoint_connects_to_sqlite() -> None:
    with TestClient(app) as client:
        response = client.get("/api/v1/health")
    assert response.status_code == 200
    payload = response.json()
    assert payload["status"] == "ok"
    assert payload["database_connected"] is True
    assert payload["database_dialect"] == "sqlite"
    assert payload["current_phase"] in ("phase_1_setup", "phase_3_backend", "phase_4_llm", "phase_5_multi_agent", "phase_6_blockchain", "phase_7_marketplace")
    assert payload["modules"]["database"] == "connected"


def test_minimal_production_health_and_log_redaction() -> None:
    from app.core.logging_config import redact_sensitive_text

    with TestClient(app) as client:
        res = client.get("/health")
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "ok"
    assert body["service"] == "BlockMind"
    assert body["database"] == "connected"
    # Ensure minimal /health probe does not leak internal dialect, RPC URL, or provider keys
    assert "database_dialect" not in body
    assert "blockchain_rpc_url" not in body

    filtered = redact_sensitive_text(
        "Authorization: Bearer abc.def.ghi GEMINI_KEY=AIzaSySecret12345678901234567890"
    )
    assert "abc.def.ghi" not in filtered
    assert "AIzaSySecret" not in filtered
