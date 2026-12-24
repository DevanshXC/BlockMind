import json
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

from eth_account import Account
from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session
from web3 import Web3

from app.core.config import BACKEND_DIR, ROOT_DIR, get_settings
from app.models.agent import Agent, AgentActivityLog
from app.models.reputation import ReputationLog
from app.models.task import Task
from app.models.transaction import Transaction
from app.schemas.blockchain import (
    BlockchainContractsMap,
    BlockchainNetworkStatus,
    OnchainAgentRead,
    OnchainReputationEntry,
    OnchainReputationRead,
    OnchainTaskRead,
)
from app.services.agent_service import _get_owned_agent
from app.services.task_service import _get_owned_task

ABIS_DIR = Path(__file__).resolve().parent / "abis"
DEPLOYMENTS_DIR = ROOT_DIR / "blockchain" / "deployments"

TASK_STATUS_LABELS = {
    0: "Created",
    1: "Assigned",
    2: "Completed",
    3: "Verified",
    4: "Failed",
}


def compute_keccak_hex(raw_text: str) -> str:
    """Compute a 0x-prefixed 32-byte keccak256 digest."""
    return "0x" + Web3.keccak(text=raw_text).hex().removeprefix("0x")


def _load_abi(contract_name: str) -> List[Dict[str, Any]]:
    abi_path = ABIS_DIR / f"{contract_name}.json"
    if not abi_path.exists():
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=f"Compiled ABI for {contract_name} not found. Run Hardhat deploy first.",
        )
    data = json.loads(abi_path.read_text(encoding="utf-8"))
    return data["abi"]


def resolve_contract_addresses() -> BlockchainContractsMap:
    """Resolve contract addresses from .env first, falling back to local Hardhat deployment manifest."""
    settings = get_settings()
    identity = (settings.agent_identity_address or "").strip() or None
    registry = (settings.task_registry_address or "").strip() or None
    reputation = (settings.agent_reputation_address or "").strip() or None

    if not (identity and registry and reputation) and settings.chain_id == 31337:
        manifest_path = DEPLOYMENTS_DIR / "localhost.json"
        if manifest_path.exists():
            try:
                manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
                contracts = manifest.get("contracts") or {}
                identity = identity or contracts.get("AgentIdentity")
                registry = registry or contracts.get("TaskRegistry")
                reputation = reputation or contracts.get("AgentReputation")
            except Exception:
                pass

    return BlockchainContractsMap(
        agent_identity=identity,
        task_registry=registry,
        agent_reputation=reputation,
    )


def _get_web3() -> Web3:
    settings = get_settings()
    return Web3(
        Web3.HTTPProvider(
            settings.blockchain_rpc_url,
            request_kwargs={"timeout": 5},
        )
    )


def _network_label(chain_id: Optional[int]) -> str:
    if chain_id == 31337:
        return "Hardhat Local (31337)"
    if chain_id == 11155111:
        return "Sepolia Testnet (11155111)"
    return f"EVM Chain ({chain_id})" if chain_id else "Disconnected"


def get_network_status() -> BlockchainNetworkStatus:
    settings = get_settings()
    contracts = resolve_contract_addresses()
    operator_configured = bool((settings.deployer_private_key or "").strip())

    try:
        w3 = _get_web3()
        if not w3.is_connected():
            return BlockchainNetworkStatus(
                connected=False,
                chain_id=None,
                network_name="Offline",
                latest_block=None,
                contracts=contracts,
                operator_configured=operator_configured,
                error="Blockchain RPC node is unreachable.",
            )
        chain_id = int(w3.eth.chain_id)
        latest_block = int(w3.eth.block_number)
        return BlockchainNetworkStatus(
            connected=True,
            chain_id=chain_id,
            network_name=_network_label(chain_id),
            latest_block=latest_block,
            contracts=contracts,
            operator_configured=operator_configured,
        )
    except Exception as exc:
        return BlockchainNetworkStatus(
            connected=False,
            chain_id=None,
            network_name="Offline",
            latest_block=None,
            contracts=contracts,
            operator_configured=operator_configured,
            error=str(exc)[:300],
        )


def _require_connected_web3() -> Tuple[Web3, int, BlockchainContractsMap]:
    w3 = _get_web3()
    try:
        if not w3.is_connected():
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="Blockchain RPC node is not reachable. Start Hardhat node or check BLOCKCHAIN_RPC_URL.",
            )
        chain_id = int(w3.eth.chain_id)
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=f"Unable to connect to blockchain node: {str(exc)[:200]}",
        ) from exc

    contracts = resolve_contract_addresses()
    if not (contracts.agent_identity and contracts.task_registry and contracts.agent_reputation):
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Smart contract addresses are not configured or deployed yet.",
        )
    return w3, chain_id, contracts


def _send_operator_tx(w3: Web3, contract_fn: Any) -> Tuple[str, Any]:
    """Sign and send a transaction using the backend operator private key (never exposed)."""
    settings = get_settings()
    pk = (settings.deployer_private_key or "").strip()
    if not pk:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Backend DEPLOYER_PRIVATE_KEY is not configured. Sign with MetaMask in the UI or configure DEPLOYER_PRIVATE_KEY in .env.",
        )
    acct = Account.from_key(pk)
    nonce = w3.eth.get_transaction_count(acct.address, "pending")
    tx = contract_fn.build_transaction(
        {
            "from": acct.address,
            "nonce": nonce,
            "chainId": w3.eth.chain_id,
            "gasPrice": w3.eth.gas_price,
        }
    )
    if "gas" not in tx:
        tx["gas"] = w3.eth.estimate_gas(tx)
    signed = acct.sign_transaction(tx)
    tx_hash = w3.eth.send_raw_transaction(signed.raw_transaction)
    receipt = w3.eth.wait_for_transaction_receipt(tx_hash, timeout=30)
    tx_hex = "0x" + tx_hash.hex().removeprefix("0x")
    if receipt.status != 1:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"On-chain transaction reverted ({tx_hex})",
        )
    return tx_hex, receipt


def _verify_submitted_receipt(
    w3: Web3,
    tx_hash: str,
    expected_contract: Optional[str] = None,
) -> Tuple[str, Any]:
    normalized = tx_hash.strip()
    if not normalized.startswith("0x"):
        normalized = "0x" + normalized
    try:
        receipt = w3.eth.wait_for_transaction_receipt(normalized, timeout=20)
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Could not verify transaction receipt for {normalized}: {str(exc)[:200]}",
        ) from exc
    if receipt.status != 1:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Submitted transaction {normalized} reverted on-chain",
        )
    if expected_contract:
        if not receipt.to or receipt.to.lower() != expected_contract.lower():
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Submitted transaction does not target the expected BlockMind contract.",
            )
    return normalized, receipt


def _record_tx_row(
    db: Session,
    owner_id: int,
    event_type: str,
    status_str: str,
    tx_hash: Optional[str] = None,
    block_number: Optional[int] = None,
    network: Optional[str] = None,
    contract_address: Optional[str] = None,
    related_agent_id: Optional[int] = None,
    related_task_id: Optional[int] = None,
    error_message: Optional[str] = None,
) -> Transaction:
    if tx_hash:
        existing = db.execute(
            select(Transaction).where(Transaction.transaction_hash == tx_hash)
        ).scalar_one_or_none()
        if existing is not None:
            return existing

    row = Transaction(
        owner_id=owner_id,
        event_type=event_type,
        related_agent_id=related_agent_id,
        related_task_id=related_task_id,
        transaction_hash=tx_hash,
        block_number=block_number,
        network=network,
        contract_address=contract_address,
        status=status_str,
        error_message=error_message,
    )
    db.add(row)
    return row


def register_agent_onchain(
    db: Session,
    owner_id: int,
    db_agent_id: int,
    wallet_address: Optional[str] = None,
    tx_hash: Optional[str] = None,
) -> OnchainAgentRead:
    agent = _get_owned_agent(db, db_agent_id, owner_id)
    if agent.blockchain_agent_id is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Agent #{agent.id} already has blockchain identity #{agent.blockchain_agent_id}",
        )

    w3, chain_id, contracts = _require_connected_web3()
    identity_addr = Web3.to_checksum_address(contracts.agent_identity)
    contract = w3.eth.contract(address=identity_addr, abi=_load_abi("AgentIdentity"))
    network_name = _network_label(chain_id)

    try:
        if tx_hash:
            tx_hex, receipt = _verify_submitted_receipt(
                w3, tx_hash, expected_contract=identity_addr
            )
        else:
            settings = get_settings()
            pk = (settings.deployer_private_key or "").strip()
            if not pk:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Connect MetaMask to sign registration, or set DEPLOYER_PRIVATE_KEY in .env.",
                )
            op_address = Account.from_key(pk).address
            owner_addr = Web3.to_checksum_address(wallet_address) if wallet_address else op_address
            cap_hash = Web3.keccak(text=",".join(agent.capabilities or []))
            fn = contract.functions.registerAgent(
                owner_addr,
                agent.name,
                agent.role,
                cap_hash,
            )
            tx_hex, receipt = _send_operator_tx(w3, fn)

        events = contract.events.AgentRegistered().process_receipt(receipt)
        if not events:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Transaction did not emit an AgentRegistered event.",
            )
        evt = events[0]["args"]
        onchain_id = int(evt["agentId"])
        onchain_owner = str(evt["owner"])
        if wallet_address and onchain_owner.lower() != wallet_address.strip().lower():
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Claimed wallet address does not match the on-chain AgentRegistered owner.",
            )

        agent.blockchain_agent_id = onchain_id
        agent.wallet_address = onchain_owner
        agent.contract_address = identity_addr
        agent.registration_tx_hash = tx_hex
        agent.blockchain_network = network_name

        _record_tx_row(
            db=db,
            owner_id=owner_id,
            event_type="AgentRegistered",
            status_str="confirmed",
            tx_hash=tx_hex,
            block_number=int(receipt.blockNumber),
            network=network_name,
            contract_address=identity_addr,
            related_agent_id=agent.id,
        )
        db.add(
            AgentActivityLog(
                agent_id=agent.id,
                action=f"Registered on-chain identity #{onchain_id} on {network_name} ({tx_hex[:12]}...)",
                outcome="success",
            )
        )
        db.commit()
        db.refresh(agent)
    except HTTPException:
        raise
    except Exception as exc:
        db.rollback()
        _record_tx_row(
            db=db,
            owner_id=owner_id,
            event_type="AgentRegistered",
            status_str="failed",
            network=network_name,
            contract_address=identity_addr,
            related_agent_id=agent.id,
            error_message=str(exc)[:300],
        )
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"On-chain agent registration failed: {str(exc)[:250]}",
        ) from exc

    return get_onchain_agent(db, owner_id, agent.id)


def get_onchain_agent(db: Session, owner_id: int, db_agent_id: int) -> OnchainAgentRead:
    agent = _get_owned_agent(db, db_agent_id, owner_id)
    onchain_active: Optional[bool] = None
    onchain_reg_at: Optional[int] = None

    if agent.blockchain_agent_id is not None:
        try:
            w3, _, contracts = _require_connected_web3()
            identity_addr = Web3.to_checksum_address(contracts.agent_identity)
            contract = w3.eth.contract(address=identity_addr, abi=_load_abi("AgentIdentity"))
            record = contract.functions.getAgent(agent.blockchain_agent_id).call()
            onchain_active = bool(record[6])
            onchain_reg_at = int(record[5])
        except Exception:
            pass

    return OnchainAgentRead(
        db_agent_id=agent.id,
        name=agent.name,
        role=agent.role,
        registered_onchain=agent.blockchain_agent_id is not None,
        blockchain_agent_id=agent.blockchain_agent_id,
        wallet_address=agent.wallet_address,
        contract_address=agent.contract_address,
        registration_tx_hash=agent.registration_tx_hash,
        blockchain_network=agent.blockchain_network,
        onchain_active=onchain_active,
        onchain_registered_at=onchain_reg_at,
    )


def list_onchain_agents(db: Session, owner_id: int) -> List[OnchainAgentRead]:
    agents = list(
        db.execute(select(Agent).where(Agent.owner_id == owner_id).order_by(Agent.id.asc()))
        .scalars()
        .all()
    )
    return [get_onchain_agent(db, owner_id, a.id) for a in agents]


def get_onchain_reputation(
    db: Session,
    owner_id: int,
    db_agent_id: int,
) -> OnchainReputationRead:
    agent = _get_owned_agent(db, db_agent_id, owner_id)
    if agent.blockchain_agent_id is None:
        return OnchainReputationRead(
            db_agent_id=agent.id,
            blockchain_agent_id=None,
            agent_name=agent.name,
            note="Agent has not been registered on-chain yet.",
        )

    try:
        w3, _, contracts = _require_connected_web3()
        rep_addr = Web3.to_checksum_address(contracts.agent_reputation)
        contract = w3.eth.contract(address=rep_addr, abi=_load_abi("AgentReputation"))
        score, succ, fail, verified, initialized = contract.functions.getReputation(
            agent.blockchain_agent_id
        ).call()
        raw_hist = contract.functions.getReputationHistory(
            agent.blockchain_agent_id
        ).call()
        history = [
            OnchainReputationEntry(
                task_id=int(item[0]),
                score_delta=int(item[1]),
                new_score=int(item[2]),
                success=bool(item[3]),
                reason=str(item[4]),
                timestamp=int(item[5]),
            )
            for item in raw_hist
        ]
        return OnchainReputationRead(
            db_agent_id=agent.id,
            blockchain_agent_id=agent.blockchain_agent_id,
            agent_name=agent.name,
            onchain_score=int(score),
            successful_tasks=int(succ),
            failed_tasks=int(fail),
            verified_tasks=int(verified),
            initialized=bool(initialized),
            history=history,
            note="Live on-chain state from AgentReputation.sol",
        )
    except HTTPException as exc:
        return OnchainReputationRead(
            db_agent_id=agent.id,
            blockchain_agent_id=agent.blockchain_agent_id,
            agent_name=agent.name,
            note=f"Blockchain node unavailable: {exc.detail}",
        )
    except Exception as exc:
        return OnchainReputationRead(
            db_agent_id=agent.id,
            blockchain_agent_id=agent.blockchain_agent_id,
            agent_name=agent.name,
            note=f"Unable to read on-chain reputation: {str(exc)[:200]}",
        )


def register_task_onchain(
    db: Session,
    owner_id: int,
    db_task_id: int,
    tx_hash: Optional[str] = None,
) -> OnchainTaskRead:
    task = _get_owned_task(db, db_task_id, owner_id)
    if task.blockchain_task_id is not None:
        return get_onchain_task(db, owner_id, task.id)

    w3, chain_id, contracts = _require_connected_web3()
    reg_addr = Web3.to_checksum_address(contracts.task_registry)
    contract = w3.eth.contract(address=reg_addr, abi=_load_abi("TaskRegistry"))
    network_name = _network_label(chain_id)

    assigned_agent: Optional[Agent] = None
    if task.assigned_agent_id is not None:
        assigned_agent = db.execute(
            select(Agent).where(Agent.id == task.assigned_agent_id, Agent.owner_id == owner_id)
        ).scalar_one_or_none()

    try:
        if tx_hash:
            tx_hex, receipt = _verify_submitted_receipt(
                w3, tx_hash, expected_contract=reg_addr
            )
        else:
            spec_hash = Web3.keccak(text=f"{task.id}:{task.title}:{task.description[:250]}")
            tx_hex, receipt = _send_operator_tx(
                w3, contract.functions.createTask(spec_hash, task.id)
            )

        events = contract.events.TaskCreated().process_receipt(receipt)
        if not events:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Transaction did not emit TaskCreated event.",
            )
        onchain_task_id = int(events[0]["args"]["taskId"])

        _record_tx_row(
            db=db,
            owner_id=owner_id,
            event_type="TaskCreated",
            status_str="confirmed",
            tx_hash=tx_hex,
            block_number=int(receipt.blockNumber),
            network=network_name,
            contract_address=reg_addr,
            related_agent_id=assigned_agent.id if assigned_agent else None,
            related_task_id=task.id,
        )

        # If task already has an assigned agent with an on-chain identity and we used operator key, assign on-chain too
        if (
            not tx_hash
            and assigned_agent is not None
            and assigned_agent.blockchain_agent_id is not None
        ):
            assign_tx, assign_receipt = _send_operator_tx(
                w3,
                contract.functions.assignAgent(
                    onchain_task_id,
                    assigned_agent.blockchain_agent_id,
                ),
            )
            tx_hex = assign_tx
            _record_tx_row(
                db=db,
                owner_id=owner_id,
                event_type="TaskAssigned",
                status_str="confirmed",
                tx_hash=assign_tx,
                block_number=int(assign_receipt.blockNumber),
                network=network_name,
                contract_address=reg_addr,
                related_agent_id=assigned_agent.id,
                related_task_id=task.id,
            )

        task.blockchain_task_id = onchain_task_id
        task.blockchain_tx_hash = tx_hex
        task.blockchain_network = network_name
        db.commit()
        db.refresh(task)
    except HTTPException:
        raise
    except Exception as exc:
        db.rollback()
        _record_tx_row(
            db=db,
            owner_id=owner_id,
            event_type="TaskCreated",
            status_str="failed",
            network=network_name,
            contract_address=reg_addr,
            related_task_id=task.id,
            error_message=str(exc)[:300],
        )
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"On-chain task registration failed: {str(exc)[:250]}",
        ) from exc

    return get_onchain_task(db, owner_id, task.id)


def verify_and_reward_task_onchain(
    db: Session,
    owner_id: int,
    db_task_id: int,
    approved: bool = True,
    result_text: Optional[str] = None,
    score_delta: int = 5,
    reason: str = "Verified task outcome",
    tx_hash: Optional[str] = None,
) -> OnchainTaskRead:
    task = _get_owned_task(db, db_task_id, owner_id)
    if task.assigned_agent_id is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Task must have an assigned agent before on-chain verification.",
        )

    agent = _get_owned_agent(db, task.assigned_agent_id, owner_id)
    if agent.blockchain_agent_id is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Assigned agent '{agent.name}' must be registered on-chain first.",
        )

    w3, chain_id, contracts = _require_connected_web3()
    reg_addr = Web3.to_checksum_address(contracts.task_registry)
    rep_addr = Web3.to_checksum_address(contracts.agent_reputation)
    reg_contract = w3.eth.contract(address=reg_addr, abi=_load_abi("TaskRegistry"))
    rep_contract = w3.eth.contract(address=rep_addr, abi=_load_abi("AgentReputation"))
    network_name = _network_label(chain_id)

    computed_hash = task.result_hash or compute_keccak_hex(
        result_text or f"task:{task.id}:{task.title}"
    )

    try:
        if tx_hash:
            # Verify MetaMask-submitted TaskVerified receipt and decode TaskVerified event
            tx_hex, receipt = _verify_submitted_receipt(
                w3, tx_hash, expected_contract=reg_addr
            )
            verified_events = reg_contract.events.TaskVerified().process_receipt(receipt)
            if not verified_events:
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="Submitted transaction did not emit a TaskVerified event.",
                )
            evt_args = verified_events[0]["args"]
            if (
                task.blockchain_task_id is not None
                and int(evt_args["taskId"]) != task.blockchain_task_id
            ):
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail="TaskVerified event taskId does not match this task.",
                )
            task.verification_status = (
                "verified" if bool(evt_args["approved"]) else "rejected"
            )
            task.result_hash = computed_hash
            task.blockchain_tx_hash = tx_hex
            _record_tx_row(
                db=db,
                owner_id=owner_id,
                event_type="TaskVerified",
                status_str="confirmed",
                tx_hash=tx_hex,
                block_number=int(receipt.blockNumber),
                network=network_name,
                contract_address=reg_addr,
                related_agent_id=agent.id,
                related_task_id=task.id,
            )
            db.commit()
            return get_onchain_task(db, owner_id, task.id)

        # Operator flow: ensure task exists and is assigned on-chain
        if task.blockchain_task_id is None:
            register_task_onchain(db, owner_id, task.id)
            db.refresh(task)

        onchain_task_id = task.blockchain_task_id
        assert onchain_task_id is not None

        task_state = reg_contract.functions.getTask(onchain_task_id).call()
        current_status = int(task_state[6])  # TaskStatus enum

        if current_status == 0:
            assign_tx, assign_rcpt = _send_operator_tx(
                w3,
                reg_contract.functions.assignAgent(
                    onchain_task_id, agent.blockchain_agent_id
                ),
            )
            _record_tx_row(
                db=db,
                owner_id=owner_id,
                event_type="TaskAssigned",
                status_str="confirmed",
                tx_hash=assign_tx,
                block_number=int(assign_rcpt.blockNumber),
                network=network_name,
                contract_address=reg_addr,
                related_agent_id=agent.id,
                related_task_id=task.id,
            )
            current_status = 1

        if current_status == 1:
            result_bytes = Web3.to_bytes(hexstr=computed_hash)
            comp_tx, comp_rcpt = _send_operator_tx(
                w3,
                reg_contract.functions.recordCompletion(onchain_task_id, result_bytes),
            )
            task.result_hash = computed_hash
            task.blockchain_tx_hash = comp_tx
            _record_tx_row(
                db=db,
                owner_id=owner_id,
                event_type="TaskCompleted",
                status_str="confirmed",
                tx_hash=comp_tx,
                block_number=int(comp_rcpt.blockNumber),
                network=network_name,
                contract_address=reg_addr,
                related_agent_id=agent.id,
                related_task_id=task.id,
            )
            current_status = 2

        if current_status == 2:
            ver_tx, ver_rcpt = _send_operator_tx(
                w3, reg_contract.functions.verifyTask(onchain_task_id, approved)
            )
            task.verification_status = "verified" if approved else "rejected"
            task.blockchain_tx_hash = ver_tx
            _record_tx_row(
                db=db,
                owner_id=owner_id,
                event_type="TaskVerified",
                status_str="confirmed",
                tx_hash=ver_tx,
                block_number=int(ver_rcpt.blockNumber),
                network=network_name,
                contract_address=reg_addr,
                related_agent_id=agent.id,
                related_task_id=task.id,
            )

        # Update on-chain reputation after verified outcome (preventing duplicates)
        already_processed = rep_contract.functions.processedTasks(onchain_task_id).call()
        if not already_processed:
            effective_delta = abs(score_delta) if approved else -abs(score_delta)
            if effective_delta == 0:
                effective_delta = 5 if approved else -5
            rep_tx, rep_rcpt = _send_operator_tx(
                w3,
                rep_contract.functions.recordOutcome(
                    agent.blockchain_agent_id,
                    onchain_task_id,
                    approved,
                    effective_delta,
                    reason,
                ),
            )
            new_score, _, _, _, _ = rep_contract.functions.getReputation(
                agent.blockchain_agent_id
            ).call()
            agent.reputation_score = float(new_score)

            event_key = f"onchain_task:{onchain_task_id}"
            existing_rep = db.execute(
                select(ReputationLog).where(
                    ReputationLog.agent_id == agent.id,
                    ReputationLog.event_key == event_key,
                )
            ).scalar_one_or_none()
            if existing_rep is None:
                db.add(
                    ReputationLog(
                        agent_id=agent.id,
                        score_change=float(effective_delta),
                        reason=f"[On-Chain Verified] {reason}",
                        event_key=event_key,
                    )
                )
            _record_tx_row(
                db=db,
                owner_id=owner_id,
                event_type="ReputationUpdated",
                status_str="confirmed",
                tx_hash=rep_tx,
                block_number=int(rep_rcpt.blockNumber),
                network=network_name,
                contract_address=rep_addr,
                related_agent_id=agent.id,
                related_task_id=task.id,
            )

        db.commit()
        db.refresh(task)
    except HTTPException:
        raise
    except Exception as exc:
        db.rollback()
        _record_tx_row(
            db=db,
            owner_id=owner_id,
            event_type="TaskVerified",
            status_str="failed",
            network=network_name,
            contract_address=reg_addr,
            related_agent_id=agent.id,
            related_task_id=task.id,
            error_message=str(exc)[:300],
        )
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"On-chain verification failed: {str(exc)[:250]}",
        ) from exc

    return get_onchain_task(db, owner_id, task.id)


def get_onchain_task(db: Session, owner_id: int, db_task_id: int) -> OnchainTaskRead:
    task = _get_owned_task(db, db_task_id, owner_id)
    onchain_status: Optional[str] = None
    onchain_verified: Optional[bool] = None
    assigned_bc_id: Optional[int] = None

    if task.blockchain_task_id is not None:
        try:
            w3, _, contracts = _require_connected_web3()
            reg_addr = Web3.to_checksum_address(contracts.task_registry)
            contract = w3.eth.contract(address=reg_addr, abi=_load_abi("TaskRegistry"))
            rec = contract.functions.getTask(task.blockchain_task_id).call()
            assigned_bc_id = int(rec[2]) or None
            onchain_status = TASK_STATUS_LABELS.get(int(rec[6]), "Unknown")
            onchain_verified = bool(rec[7])
        except Exception:
            pass

    return OnchainTaskRead(
        db_task_id=task.id,
        title=task.title,
        db_status=task.status,
        blockchain_task_id=task.blockchain_task_id,
        assigned_blockchain_agent_id=assigned_bc_id,
        result_hash=task.result_hash,
        verification_status=task.verification_status,
        blockchain_tx_hash=task.blockchain_tx_hash,
        blockchain_network=task.blockchain_network,
        onchain_status=onchain_status,
        onchain_verified=onchain_verified,
    )


def list_transactions(db: Session, owner_id: int, limit: int = 50) -> List[Transaction]:
    stmt = (
        select(Transaction)
        .where(Transaction.owner_id == owner_id)
        .order_by(Transaction.created_at.desc(), Transaction.id.desc())
        .limit(limit)
    )
    return list(db.execute(stmt).scalars().all())
