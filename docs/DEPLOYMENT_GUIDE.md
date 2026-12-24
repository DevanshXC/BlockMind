# BlockMind – Production Deployment Guide

## 1. Production Deployment Architecture

```mermaid
flowchart LR
    User["User Browser + MetaMask (Ethers.js v6)"] -->|HTTPS + WSS| CDN["Frontend CDN / Nginx / Vercel\n(React + Vite Production Bundle)"]
    User -->|MetaMask RPC Tx| Chain["Ethereum Compatible Network\n(Hardhat Local / Sepolia Testnet)"]
    CDN -->|HTTPS REST + WebSocket| API["Backend ASGI (FastAPI + Uvicorn)\nRender / Docker Container"]
    API -->|psycopg3 Pool| PG[("PostgreSQL 16\nRelational State")]
    API -->|Persistent Volume| Chroma[("ChromaDB\nAgent Vector Memory")]
    API -->|HTTPS API| LLM["LLM Providers\n(Gemini / OpenAI)"]
    API -->|JSON-RPC Web3.py| Chain
```

---

## 2. Environment Variables
Use [.env.production.example](file:///c:/Users/devan/OneDrive/Desktop/BlockMind/.env.production.example) as your template.
When `APP_ENV=production`:
- `DEBUG` **must** be `false` (automatically disables `/docs` and `/redoc`).
- `JWT_SECRET_KEY` **must** be a cryptographically random `>= 32`-character string (`openssl rand -hex 32`).
- `CORS_ORIGINS` **must** list exact HTTPS origins (wildcard `*` fails startup validation).
- Never set `VITE_*` variables to private keys or LLM secrets (`VITE_*` values are compiled into static JS bundles).

---

## 3. PostgreSQL Database Setup, Migration & Backups
1. **Provision PostgreSQL 16** (Docker service in `docker-compose.prod.yml`, Render Postgres, Neon, or Supabase Postgres).
2. Set `DATABASE_URL=postgresql+psycopg://USER:PASSWORD@HOST:5432/blockmind`. `backend/app/db/session.py` automatically normalizes `postgres://` URLs and configures SQLAlchemy connection pooling (`pool_size=10`, `max_overflow=20`, `pool_pre_ping=True`, `pool_recycle=1800`).
3. Startup (`init_db()`) automatically creates all 21 relational tables + indexes.
4. **Optional Data Migration from Local SQLite** (non-destructive, skips populated tables):
   ```bash
   cd backend
   python scripts/migrate_sqlite_to_postgres.py --source sqlite:///./data/blockmind.db --target postgresql+psycopg://...
   ```
5. **Backups & Restore**:
   ```bash
   # Logical compressed backup:
   pg_dump "$DATABASE_URL" --format=custom --file=blockmind_backup_$(date +%F).dump
   # Restore:
   pg_restore --clean --if-exists --no-owner --dbname="$DATABASE_URL" blockmind_backup_YYYY-MM-DD.dump
   ```

---

## 4. Docker Production Launch (Full Stack)
Run the entire production stack (`PostgreSQL 16` + `FastAPI Uvicorn` + `Nginx React SPA`):
```bash
docker compose -f docker-compose.prod.yml up --build -d
```
- Frontend SPA: `http://localhost:8080`
- Backend Health Probe: `http://localhost:8000/health`

---

## 5. Cloud Hosting Deployment (Vercel + Render / Netlify)

### Option A: Render Blueprint (`render.yaml`)
1. Push repository to GitHub (confirm `.env` is ignored via `.gitignore`).
2. In Render Dashboard -> **New Blueprint Instance** -> select repository (`render.yaml`).
3. Configure sync=false secrets (`CORS_ORIGINS`, `GEMINI_API_KEY` / `OPENAI_API_KEY`, `BLOCKCHAIN_RPC_URL`, contract addresses, optional `DEPLOYER_PRIVATE_KEY`, and `VITE_API_BASE_URL` / `VITE_WS_BASE_URL`).

### Option B: Vercel Frontend (`frontend/vercel.json`)
1. Connect GitHub repo in Vercel with **Root Directory** = `frontend`.
2. Set `VITE_API_BASE_URL` (`https://api.<domain>`), `VITE_WS_BASE_URL` (`wss://api.<domain>`), `VITE_CHAIN_ID`, and `VITE_RPC_URL`.
3. `vercel.json` handles SPA client routing rewrites (`/* -> /index.html`), cache headers, and security headers. Netlify / Cloudflare Pages SPA routing is configured via `frontend/public/_redirects`.

---

## 6. Smart Contract Deployment (Sepolia Testnet — Manual Approval Required)
1. Fund deployer wallet with Sepolia test ETH (never mainnet ETH without an independent security audit).
2. Set `SEPOLIA_RPC_URL` and `DEPLOYER_PRIVATE_KEY` in environment secrets.
3. Estimate gas and deploy:
   ```bash
   cd blockchain
   npm ci
   npx hardhat test
   npx hardhat run scripts/estimate-gas.ts --network sepolia
   npx hardhat run scripts/deploy.ts --network sepolia
   ```
4. Copy the emitted addresses from `blockchain/deployments/sepolia.json` into backend env vars (`AGENT_IDENTITY_ADDRESS`, `TASK_REGISTRY_ADDRESS`, `AGENT_REPUTATION_ADDRESS`, `CHAIN_ID=11155111`).

---

## 7. Domain, HTTPS & Monitoring
- **DNS & HTTPS**: Point `api.<yourdomain>` (CNAME to Render/Cloud Run) and `<yourdomain>` (A/CNAME to Vercel/Cloudflare). Managed TLS certificates auto-provision via platform ACME/Let's Encrypt; update `CORS_ORIGINS=https://<yourdomain>`.
- **Uptime Checks**: Monitor `GET https://api.<yourdomain>/health` (HTTP `200`, JSON `{"status": "ok"}`, `503` if DB disconnects) via UptimeRobot or Better Stack every 60s.
- **Structured Logs**: When `APP_ENV=production`, `blockmind` logger emits structured JSON (`timestamp`, `level`, `method`, `path`, `status_code`, `duration_ms`) filtered by `SensitiveDataFilter` to scrub bearer tokens, API keys, and passwords.
- **CI/CD Gate**: `.github/workflows/ci.yml` runs `frontend`, `contracts`, and `backend` suites first, then triggers `RENDER_DEPLOY_HOOK` and `VERCEL_DEPLOY_HOOK` under GitHub `environment: production` if secrets are configured.
