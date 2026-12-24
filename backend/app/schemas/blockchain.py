from datetime import datetime
from typing import Dict, List, Optional
from pydantic import BaseModel, ConfigDict, Field


class BlockchainContractsMap(BaseModel):
    agent_identity: Optional[str] = None
    task_registry: Optional[str] = None
    agent_reputation: Optional[str] = None


class BlockchainNetworkStatus(BaseModel):
    connected: bool
    chain_id: Optional[int] = None
    network_name: str
    latest_block: Optional[int] = None
    contracts: BlockchainContractsMap
    operator_configured: bool
    error: Optional[str] = None


class RegisterAgentOnchainRequest(BaseModel):
    agent_id: int = Field(..., gt=0)
    wallet_address: Optional[str] = Field(default=None, max_length=64)
    tx_hash: Optional[str] = Field(default=None, max_length=128)


class RegisterTaskOnchainRequest(BaseModel):
    task_id: int = Field(..., gt=0)
    tx_hash: Optional[str] = Field(default=None, max_length=128)


class VerifyTaskOnchainRequest(BaseModel):
    approved: bool = True
    result_text: Optional[str] = Field(default=None, max_length=8000)
    score_delta: int = Field(default=5, ge=-25, le=25)
    reason: str = Field(default="Verified task outcome", min_length=3, max_length=255)
    tx_hash: Optional[str] = Field(default=None, max_length=128)


class OnchainAgentRead(BaseModel):
    db_agent_id: int
    name: str
    role: str
    registered_onchain: bool
    blockchain_agent_id: Optional[int] = None
    wallet_address: Optional[str] = None
    contract_address: Optional[str] = None
    registration_tx_hash: Optional[str] = None
    blockchain_network: Optional[str] = None
    onchain_active: Optional[bool] = None
    onchain_registered_at: Optional[int] = None


class OnchainReputationEntry(BaseModel):
    task_id: int
    score_delta: int
    new_score: int
    success: bool
    reason: str
    timestamp: int


class OnchainReputationRead(BaseModel):
    db_agent_id: int
    blockchain_agent_id: Optional[int] = None
    agent_name: str
    onchain_score: Optional[int] = None
    successful_tasks: int = 0
    failed_tasks: int = 0
    verified_tasks: int = 0
    initialized: bool = False
    history: List[OnchainReputationEntry] = Field(default_factory=list)
    note: str


class OnchainTaskRead(BaseModel):
    db_task_id: int
    title: str
    db_status: str
    blockchain_task_id: Optional[int] = None
    assigned_blockchain_agent_id: Optional[int] = None
    result_hash: Optional[str] = None
    verification_status: Optional[str] = None
    blockchain_tx_hash: Optional[str] = None
    blockchain_network: Optional[str] = None
    onchain_status: Optional[str] = None
    onchain_verified: Optional[bool] = None


class TransactionRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    event_type: str
    related_agent_id: Optional[int] = None
    related_task_id: Optional[int] = None
    transaction_hash: Optional[str] = None
    block_number: Optional[int] = None
    network: Optional[str] = None
    contract_address: Optional[str] = None
    status: str
    error_message: Optional[str] = None
    created_at: datetime
