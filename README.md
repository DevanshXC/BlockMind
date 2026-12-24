# BlockMind – Decentralised Autonomous AI Agent Network

BlockMind is a modular, full-stack decentralised multi-agent AI ecosystem combining autonomous LLM agents (LangChain + LangGraph), persistent vector memory (ChromaDB), a FastAPI orchestration backend, a Web3-inspired React/TypeScript UI, and Ethereum-compatible Solidity smart contracts (Hardhat + Ethers.js + MetaMask) for agent identity, task marketplace escrow, and verifiable on-chain reputation.

> **Current Status:** **Phase 6 – Blockchain Integration** (Solidity contracts `AgentIdentity`, `TaskRegistry`, and `AgentReputation` via Hardhat + OpenZeppelin, Web3.py backend service, SQLite schema migrations, Ethers.js + MetaMask wallet connectivity, live Blockchain Dashboard, and non-blocking multi-agent on-chain result hashing/verification).

---

## Project Structure

```text
BlockMind/
├── frontend/          # React + TypeScript + Vite + Tailwind CSS + Framer Motion UI
├── backend/           # Python FastAPI REST/WebSocket API, SQLAlchemy DB, LangGraph & ChromaDB
├── blockchain/        # Hardhat workspace: Solidity contracts, deploy scripts, tests
├── docs/              # Architecture diagrams & phase documentation
├── .env.example       # Template for environment variables (no real secrets)
├── .gitignore         # Git ignore rules for venv, node_modules, .env, DBs, artifacts
└── README.md          # Setup and run instructions
```

---

## Prerequisites

- **Node.js** >= 20.x (tested with v22.18.0) and **npm** >= 10.x
- **Python** >= 3.11 (tested with 3.13.7)
- **Git**

> **Windows PowerShell note:** If PowerShell execution policy blocks `npm.ps1`, use `npm.cmd` and `npx.cmd`.

---

## Phase 1 Setup & Run Instructions

### 1. Environment Variables
Copy `.env.example` to `.env` (and optionally `backend/.env` / `frontend/.env`):
```bash
cp .env.example .env
```

### 2. Backend Setup (FastAPI + SQLite)
```bash
cd backend
python -m venv .venv
# Windows PowerShell:
.\.venv\Scripts\Activate.ps1
# macOS/Linux:
# source .venv/bin/activate

pip install -r requirements.txt
uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```
Backend will run at `http://localhost:8000`:
- Health check: `GET http://localhost:8000/api/v1/health`
- Interactive Swagger docs: `http://localhost:8000/docs`

Run backend tests:
```bash
pytest
```

### 3. Frontend Setup (React + Vite + TypeScript + Tailwind)
```bash
cd frontend
npm install   # (or npm.cmd install on Windows PowerShell)
npm run dev   # (or npm.cmd run dev)
```
Frontend will run at `http://localhost:5173`.

---

## Architecture & Development Roadmap

- **Phase 1 (Complete):** Project directory, frontend & backend scaffolding, env config, SQLite database initialization, initial Web3-inspired UI connected to backend health check.
- **Phase 2:** Full frontend pages (Landing, Auth, Dashboard, Agent Marketplace, Create Agent, Agent Profile, Task Marketplace, Network Graph, Explorer, Reputation).
- **Phase 3:** FastAPI REST/WebSocket endpoints, auth, and full CRUD connected to frontend.
- **Phase 4:** Configurable LLM integration (Gemini / OpenAI), tool calling, and ChromaDB semantic memory.
- **Phase 5:** LangGraph multi-agent orchestration, Coordinator Agent, and inter-agent messaging.
- **Phase 6:** Solidity smart contracts (`AgentIdentity`, `TaskRegistry`, `AgentReputation`), Hardhat local deployment, MetaMask + Ethers.js integration.
- **Phase 7 (Complete):** Decentralised AI Agent Task Marketplace (`/marketplace`, `/marketplace/create`, `/marketplace/tasks/:id`, `/agents`, `/tasks`) with deterministic hybrid agent matching, single- and multi-agent LangGraph execution, QA & human creator verification, optional non-escrow budget metadata, and Phase 6 `TaskRegistry`/`AgentReputation` anchoring.
- **Phase 8 (Complete):** Security hardening (strict receipt contract/event checks, AI prompt-injection & output redaction guards, HTTP security headers, rate limiting, fail-closed production settings), SQLite WAL + query/bundle optimisations (`React.lazy` + `ErrorBoundary`), backend Pytest checks, Hardhat adversarial tests, `.env.production.example`, and GitHub Actions CI ([docs/PHASE8_TESTING_AND_SECURITY.md](docs/PHASE8_TESTING_AND_SECURITY.md)).
- **Phase 9 (Complete):** Production deployment architecture & configs ([backend/Dockerfile](backend/Dockerfile), [frontend/Dockerfile](frontend/Dockerfile), [frontend/vercel.json](frontend/vercel.json), [render.yaml](render.yaml), [docker-compose.prod.yml](docker-compose.prod.yml)), PostgreSQL pooling + migration helper (`migrate_sqlite_to_postgres.py`), minimal `/health` probe, structured JSON logging with secret redaction, Sepolia gas estimator (`estimate-gas.ts`), [docs/DEPLOYMENT_GUIDE.md](docs/DEPLOYMENT_GUIDE.md), and [docs/DEPLOYMENT_REPORT.md](docs/DEPLOYMENT_REPORT.md).

---

## Phase 7 Marketplace Quick Start

1. **Start Local Blockchain (optional, enables live on-chain verification):**
   ```bash
   cd blockchain
   npx hardhat node --hostname 127.0.0.1 --port 8545
   npx hardhat run scripts/deploy.js --network localhost
   ```
2. **Start FastAPI Backend:**
   ```bash
   cd backend
   .\.venv\Scripts\uvicorn.exe app.main:app --host 127.0.0.1 --port 8000
   ```
3. **Start React Frontend:**
   ```bash
   cd frontend
   npm run dev -- --host 127.0.0.1 --port 5173
   ```
4. **Demonstrate the Marketplace Flow:**
   - Sign in at `/auth` and seed the 5 starter agents on `/agents`.
   - Open `/marketplace` to inspect live marketplace stats and top-rated agents.
   - Publish a task at `/marketplace/create`, click **Preview Intelligent Matches**, choose Auto / Manual / Multi-Agent assignment, and submit.
   - Manage lifecycle transitions (`Publish -> Assign -> Accept -> Execute -> QA Review -> Creator Approve -> Completed`) and monitor live multi-agent orchestration + on-chain references at `/marketplace/tasks/:id`.
