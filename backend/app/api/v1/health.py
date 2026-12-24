from datetime import datetime, timezone
from fastapi import APIRouter, Depends
from sqlalchemy import select, text
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.db.session import engine, get_db
from app.models.system import SystemMetadata
from app.schemas.health import HealthResponse, ModuleReadiness

router = APIRouter(tags=["Health & System"])


@router.get("/health", response_model=HealthResponse, summary="Check backend and database health")
def health_check(db: Session = Depends(get_db)) -> HealthResponse:
    """Verify FastAPI responsiveness and live SQLite database connectivity."""
    settings = get_settings()

    db_connected = False
    current_phase = "phase_1_setup"
    try:
        db.execute(text("SELECT 1"))
        db_connected = True
        phase_row = db.execute(
            select(SystemMetadata).where(SystemMetadata.key == "current_phase")
        ).scalar_one_or_none()
        if phase_row is not None:
            current_phase = phase_row.value
    except Exception:
        db_connected = False

    return HealthResponse(
        status="ok" if db_connected else "degraded",
        app_name=settings.app_name,
        environment=settings.app_env,
        current_phase=current_phase,
        database_dialect=engine.dialect.name,
        database_connected=db_connected,
        timestamp=datetime.now(timezone.utc),
        modules=ModuleReadiness(
            database="connected" if db_connected else "disconnected",
            llm_orchestration="phase_5_multi_agent_ready",
            blockchain="phase_6_hardhat_ready",
        ),
        notes={
            "llm_provider_configured": settings.llm_provider,
            "blockchain_rpc_url": settings.blockchain_rpc_url,
        },
    )
