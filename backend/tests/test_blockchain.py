from unittest.mock import patch

from fastapi.testclient import TestClient
from web3 import Web3

from app.core.config import Settings
from tests.conftest import create_user_headers

# Public Hardhat #0 local development test key (never used on any live/mainnet chain)
HARDHAT_TEST_OPERATOR_KEY = (
    "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80"
)


def test_blockchain_network_status_and_offline_handling(test_client: TestClient) -> None:
    headers = create_user_headers(test_client, "bc_net", "bc_net@example.com")

    net_resp = test_client.get("/api/blockchain/network", headers=headers)
    assert net_resp.status_code == 200
    data = net_resp.json()
    assert "connected" in data
    assert "contracts" in data
    assert "deployer_private_key" not in net_resp.text

    # Without DEPLOYER_PRIVATE_KEY or tx_hash, backend cleanly rejects operator registration
    agent = test_client.post(
        "/api/agents",
        headers=headers,
        json={
            "name": "OfflineTestAgent",
            "description": "Tests graceful rejection when operator key is absent.",
            "role": "Research",
            "capabilities": ["Analysis"],
            "system_prompt": "You are OfflineTestAgent.",
        },
    ).json()

    no_key_resp = test_client.post(
        "/api/blockchain/register-agent",
        headers=headers,
        json={"agent_id": agent["id"]},
    )
    assert no_key_resp.status_code in (400, 503)


def test_live_hardhat_agent_task_verification_and_reputation(
    test_client: TestClient,
) -> None:
    w3 = Web3(Web3.HTTPProvider("http://127.0.0.1:8545", request_kwargs={"timeout": 2}))
    if not w3.is_connected():
        import pytest

        pytest.skip("Local Hardhat node not running on 127.0.0.1:8545")

    headers_a = create_user_headers(test_client, "bc_alice", "bc_alice@example.com")
    headers_b = create_user_headers(test_client, "bc_bob", "bc_bob@example.com")

    unique_suffix = str(w3.eth.block_number) + "_" + str(id(test_client))[-4:]
    agent = test_client.post(
        "/api/agents",
        headers=headers_a,
        json={
            "name": f"OnChainAgent-{unique_suffix}",
            "description": "Agent registered onto local Hardhat AgentIdentity contract.",
            "role": "Security",
            "capabilities": ["Smart Contract Audit"],
            "system_prompt": "You are an on-chain verified security agent.",
        },
    ).json()
    agent_id = agent["id"]

    task = test_client.post(
        "/api/tasks",
        headers=headers_a,
        json={
            "title": f"Verify On-Chain Task {unique_suffix}",
            "description": "End-to-end on-chain task anchor and reputation update.",
            "required_capabilities": ["Smart Contract Audit"],
            "assigned_agent_id": agent_id,
            "priority": "high",
        },
    ).json()
    task_id = task["id"]

    dev_settings = Settings(
        blockchain_rpc_url="http://127.0.0.1:8545",
        chain_id=31337,
        deployer_private_key=HARDHAT_TEST_OPERATOR_KEY,
    )

    with patch("app.blockchain.service.get_settings", return_value=dev_settings):
        # 1. Register Agent On-Chain
        reg_resp = test_client.post(
            "/api/blockchain/register-agent",
            headers=headers_a,
            json={"agent_id": agent_id},
        )
        assert reg_resp.status_code == 200, reg_resp.text
        reg_data = reg_resp.json()
        assert reg_data["registered_onchain"] is True
        assert reg_data["blockchain_agent_id"] >= 1
        assert reg_data["registration_tx_hash"].startswith("0x")

        # Duplicate registration rejected
        dup_resp = test_client.post(
            "/api/blockchain/register-agent",
            headers=headers_a,
            json={"agent_id": agent_id},
        )
        assert dup_resp.status_code == 409

        # 2. Register Task & Verify Outcome On-Chain
        task_reg = test_client.post(
            "/api/blockchain/tasks",
            headers=headers_a,
            json={"task_id": task_id},
        )
        assert task_reg.status_code == 200, task_reg.text
        assert task_reg.json()["blockchain_task_id"] >= 1

        ver_resp = test_client.post(
            f"/api/blockchain/tasks/{task_id}/verify",
            headers=headers_a,
            json={
                "approved": True,
                "result_text": "Verified cryptographic audit findings",
                "score_delta": 10,
                "reason": "Verified Phase 6 integration test",
            },
        )
        assert ver_resp.status_code == 200, ver_resp.text
        ver_data = ver_resp.json()
        assert ver_data["onchain_verified"] is True
        assert ver_data["onchain_status"] == "Verified"
        assert ver_data["result_hash"].startswith("0x")

        # 3. Check On-Chain Reputation & History
        rep_resp = test_client.get(
            f"/api/blockchain/reputation/{agent_id}",
            headers=headers_a,
        )
        assert rep_resp.status_code == 200
        rep_data = rep_resp.json()
        assert rep_data["onchain_score"] == 60
        assert rep_data["verified_tasks"] == 1
        assert len(rep_data["history"]) == 1

        # 4. Check Transaction Ledger & User Isolation
        txs = test_client.get("/api/blockchain/transactions", headers=headers_a).json()
        assert len(txs) >= 4
        assert all(tx["transaction_hash"].startswith("0x") for tx in txs)

        assert test_client.get(f"/api/blockchain/agents/{agent_id}", headers=headers_b).status_code == 403
        assert len(test_client.get("/api/blockchain/transactions", headers=headers_b).json()) == 0
