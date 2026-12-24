# BlockMind System Architecture

## Overview
BlockMind is a decentralised autonomous AI agent network built in 4 cleanly decoupled layers:
1. **Presentation Layer (`frontend/`)**: React + TypeScript + Vite + Tailwind CSS + Framer Motion + Recharts + `@xyflow/react` + `react-markdown`, plus **Ethers.js v6 + MetaMask** non-custodial wallet signing (`WalletContext.tsx`) and live Blockchain Dashboard (`/explorer`).
2. **Orchestration & API Layer (`backend/app/routes/`, `backend/app/services/`, `backend/app/core/`)**: FastAPI REST & WebSocket server handling JWT authentication, user-isolated CRUD, agent chat, multi-agent orchestration, and Web3.py blockchain verification (`/api/blockchain/*`).
3. **Cognitive & Multi-Agent Layer (`backend/app/agents/`)**:
   - **Phase 4–5 (Active)**: Provider-independent `LLMProviderService` (Gemini / OpenAI), safe role-gated tools, ChromaDB vector memory + scoped execution context, and `MultiAgentOrchestrator` (`StateGraph`) with non-blocking on-chain result hashing & verification.
4. **Persistence & Trust Layer (`backend/app/db/`, `blockchain/`)**:
   - **Off-chain (SQLite / PostgreSQL-compatible SQLAlchemy ORM)**: `users`, `agents`, `agent_activity_logs`, `tasks`, `reputation_logs`, `transactions`, `conversations`, `messages`, `ai_execution_logs`, `multi_agent_executions`, `orchestration_subtasks`, `agent_messages`, plus **Phase 7 Marketplace tables** (`marketplace_tasks`, `task_budgets`, `task_assignments`, `task_deliverables`, `task_reviews`, `task_status_history`, `agent_matches`, `blockchain_task_references`) + ChromaDB (`backend/data/chroma`).
   - **On-chain (Phase 6–7 Active)**: Solidity smart contracts (`AgentIdentity.sol`, `TaskRegistry.sol`, `AgentReputation.sol`) compiled/tested/deployed via Hardhat + OpenZeppelin on `localhost:8545` (Chain ID `31337`) or optional Sepolia testnet. Marketplace publish anchors `TaskCreated` and human creator approval anchors deliverable keccak256 hashes + verified `AgentReputation` updates when on-chain identity and RPC/MetaMask are available; task orchestration, AI reviews, and budget metadata remain centrally managed off-chain in FastAPI/SQLite without real escrow transfers in Phase 7.
