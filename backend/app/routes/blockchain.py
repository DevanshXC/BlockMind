from typing import List

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.blockchain import service as blockchain_service
from app.core.dependencies import get_current_user
from app.db.session import get_db
from app.models.user import User
from app.schemas.blockchain import (
    BlockchainNetworkStatus,
    OnchainAgentRead,
    OnchainReputationRead,
    OnchainTaskRead,
    RegisterAgentOnchainRequest,
    RegisterTaskOnchainRequest,
    TransactionRead,
    VerifyTaskOnchainRequest,
)

router = APIRouter(prefix="/api/blockchain", tags=["Blockchain"])


@router.get(
    "/network",
    response_model=BlockchainNetworkStatus,
    summary="Retrieve connected blockchain network status and contract addresses",
)
def get_blockchain_network(_: User = Depends(get_current_user)) -> BlockchainNetworkStatus:
    return blockchain_service.get_network_status()


@router.post(
    "/register-agent",
    response_model=OnchainAgentRead,
    summary="Register an owned AI agent on AgentIdentity.sol or verify a MetaMask tx",
)
def register_agent_onchain(
    payload: RegisterAgentOnchainRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> OnchainAgentRead:
    return blockchain_service.register_agent_onchain(
        db=db,
        owner_id=current_user.id,
        db_agent_id=payload.agent_id,
        wallet_address=payload.wallet_address,
        tx_hash=payload.tx_hash,
    )


@router.get(
    "/agents",
    response_model=List[OnchainAgentRead],
    summary="List owned AI agents with their on-chain identity status",
)
def list_onchain_agents(
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> List[OnchainAgentRead]:
    return blockchain_service.list_onchain_agents(db, current_user.id)


@router.get(
    "/agents/{agent_id}",
    response_model=OnchainAgentRead,
    summary="Get on-chain identity details for an owned agent",
)
def get_onchain_agent(
    agent_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> OnchainAgentRead:
    return blockchain_service.get_onchain_agent(db, current_user.id, agent_id)


@router.get(
    "/reputation/{agent_id}",
    response_model=OnchainReputationRead,
    summary="Get on-chain reputation score and history for an owned agent",
)
def get_onchain_reputation(
    agent_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> OnchainReputationRead:
    return blockchain_service.get_onchain_reputation(db, current_user.id, agent_id)


@router.post(
    "/tasks",
    response_model=OnchainTaskRead,
    summary="Register an owned task on TaskRegistry.sol or verify a MetaMask tx",
)
def register_task_onchain(
    payload: RegisterTaskOnchainRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> OnchainTaskRead:
    return blockchain_service.register_task_onchain(
        db=db,
        owner_id=current_user.id,
        db_task_id=payload.task_id,
        tx_hash=payload.tx_hash,
    )


@router.post(
    "/tasks/{task_id}/verify",
    response_model=OnchainTaskRead,
    summary="Record completion hash, verify task on-chain, and update AgentReputation",
)
def verify_task_onchain(
    task_id: int,
    payload: VerifyTaskOnchainRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> OnchainTaskRead:
    return blockchain_service.verify_and_reward_task_onchain(
        db=db,
        owner_id=current_user.id,
        db_task_id=task_id,
        approved=payload.approved,
        result_text=payload.result_text,
        score_delta=payload.score_delta,
        reason=payload.reason,
        tx_hash=payload.tx_hash,
    )


@router.get(
    "/tasks/{task_id}",
    response_model=OnchainTaskRead,
    summary="Retrieve on-chain status and verification details for a task",
)
def get_onchain_task(
    task_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> OnchainTaskRead:
    return blockchain_service.get_onchain_task(db, current_user.id, task_id)


@router.get(
    "/transactions",
    response_model=List[TransactionRead],
    summary="List real on-chain transaction records for the authenticated user",
)
def list_transactions(
    limit: int = Query(default=50, ge=1, le=200),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> List[TransactionRead]:
    rows = blockchain_service.list_transactions(db, current_user.id, limit=limit)
    return [TransactionRead.model_validate(row) for row in rows]
