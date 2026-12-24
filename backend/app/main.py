from contextlib import asynccontextmanager
from datetime import datetime, timezone
import time

from fastapi import Depends, FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import text
from sqlalchemy.orm import Session
from starlette.middleware.base import BaseHTTPMiddleware

from app.api.v1.router import api_router as health_v1_router
from app.core.config import get_settings
from app.core.logging_config import configure_logging
from app.db.session import get_db, init_db
from app.routes import (
    agents,
    auth,
    blockchain,
    chat,
    dashboard,
    marketplace,
    orchestration,
    reputation,
    tasks,
    users,
)


@asynccontextmanager
async def lifespan(_: FastAPI):
    """Validate production safety configuration and initialize database schema."""
    get_settings().validate_production_safety()
    init_db()
    yield


class SecurityHeadersMiddleware(BaseHTTPMiddleware):
    """Attach baseline defensive HTTP security headers to all API responses."""

    async def dispatch(self, request: Request, call_next):
        start = time.perf_counter()
        response = await call_next(request)
        duration_ms = round((time.perf_counter() - start) * 1000, 1)
        logger.info(
            "%s %s -> %s (%sms)",
            request.method,
            request.url.path,
            response.status_code,
            duration_ms,
            extra={
                "method": request.method,
                "path": request.url.path,
                "status_code": response.status_code,
                "duration_ms": duration_ms,
            },
        )
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("X-Frame-Options", "DENY")
        response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
        response.headers.setdefault(
            "Permissions-Policy", "camera=(), microphone=(), geolocation=()"
        )
        return response


logger = configure_logging(get_settings().app_env)


def create_app() -> FastAPI:
    """Application factory for the BlockMind FastAPI backend."""
    settings = get_settings()

    application = FastAPI(
        title="BlockMind API",
        description="Decentralised Autonomous AI Agent Network – Backend REST API",
        version="0.4.0",
        docs_url="/docs" if settings.debug else None,
        redoc_url="/redoc" if settings.debug else None,
        lifespan=lifespan,
    )

    application.add_middleware(SecurityHeadersMiddleware)
    application.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
        allow_headers=["Authorization", "Content-Type"],
    )

    @application.exception_handler(Exception)
    async def unhandled_exception_handler(_request: Request, _exc: Exception) -> JSONResponse:
        # Never expose raw internal tracebacks to API consumers
        return JSONResponse(
            status_code=500,
            content={"detail": "An unexpected internal error occurred."},
        )

    # Phase 1 Health router (/api/v1/health) + Phase 3 REST routers (/api/*)
    application.include_router(health_v1_router)
    application.include_router(auth.router)
    application.include_router(users.router)
    application.include_router(agents.router)
    application.include_router(chat.router)
    application.include_router(orchestration.router)
    application.include_router(blockchain.router)
    application.include_router(marketplace.router)
    application.include_router(tasks.router)
    application.include_router(reputation.router)
    application.include_router(dashboard.router)

    @application.get("/health", tags=["Health & System"], summary="Minimal production health probe")
    def production_health(db: Session = Depends(get_db)) -> JSONResponse:
        db_ok = False
        try:
            db.execute(text("SELECT 1"))
            db_ok = True
        except Exception:
            db_ok = False
        body = {
            "status": "ok" if db_ok else "degraded",
            "service": settings.app_name,
            "database": "connected" if db_ok else "disconnected",
            "timestamp": datetime.now(timezone.utc).isoformat(),
        }
        return JSONResponse(status_code=200 if db_ok else 503, content=body)

    @application.get("/", tags=["Root"])
    def root() -> dict[str, str]:
        return {
            "service": settings.app_name,
            "phase": "Phase 9 - Production Ready Decentralised AI Agent Network",
            "docs": "/docs" if settings.debug else "/health",
            "health": "/api/v1/health",
        }

    return application


app = create_app()
