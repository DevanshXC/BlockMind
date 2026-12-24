from functools import lru_cache
from pathlib import Path
from typing import List

from pydantic_settings import BaseSettings, SettingsConfigDict


ROOT_DIR = Path(__file__).resolve().parents[3]
BACKEND_DIR = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    """Application settings loaded from environment variables and .env files."""

    app_name: str = "BlockMind"
    app_env: str = "development"
    debug: bool = True

    backend_host: str = "0.0.0.0"
    backend_port: int = 8000
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"

    # SQLite stored inside backend/data/blockmind.db by default (PostgreSQL-compatible URL supported)
    database_url: str = f"sqlite:///{(BACKEND_DIR / 'data' / 'blockmind.db').as_posix()}"
    chroma_persist_dir: str = (BACKEND_DIR / "data" / "chroma").as_posix()

    # JWT Authentication (loaded from .env; override JWT_SECRET_KEY in production)
    jwt_secret_key: str = "blockmind-dev-secret-override-in-env"
    jwt_algorithm: str = "HS256"
    access_token_expire_minutes: int = 60

    # LLM Provider & Agent Execution (Phase 4+)
    llm_provider: str = "gemini"
    gemini_api_key: str = ""
    openai_api_key: str = ""
    default_llm_model: str = "gemini-2.5-flash"
    llm_temperature: float = 0.2
    llm_max_tokens: int = 1024
    llm_timeout_seconds: int = 30
    llm_context_window_messages: int = 12
    llm_max_input_chars: int = 4000

    # Multi-Agent Orchestration Controls (Phase 5+)
    orchestration_max_agent_executions: int = 8
    orchestration_max_duration_seconds: int = 120
    orchestration_max_retries: int = 1
    orchestration_max_delegation_depth: int = 2
    orchestration_token_budget: int = 16000
    orchestration_max_parallel_subtasks: int = 3

    # Blockchain (Phase 6+)
    blockchain_rpc_url: str = "http://127.0.0.1:8545"
    sepolia_rpc_url: str = ""
    chain_id: int = 31337
    agent_identity_address: str = ""
    task_registry_address: str = ""
    agent_reputation_address: str = ""
    deployer_private_key: str = ""
    rate_limit_enabled: bool = True

    model_config = SettingsConfigDict(
        env_file=(str(ROOT_DIR / ".env"), str(BACKEND_DIR / ".env")),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    @property
    def cors_origin_list(self) -> List[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]

    def validate_production_safety(self) -> None:
        """Fail closed if unsafe defaults remain configured in production mode."""
        if self.app_env.strip().lower() != "production":
            return
        if self.debug:
            raise ValueError("DEBUG must be false when APP_ENV=production.")
        if (
            not self.jwt_secret_key
            or self.jwt_secret_key.startswith("blockmind-dev-secret")
            or "change-me" in self.jwt_secret_key
            or len(self.jwt_secret_key) < 32
        ):
            raise ValueError(
                "JWT_SECRET_KEY must be a cryptographically strong >=32 char secret in production."
            )
        if "*" in self.cors_origin_list:
            raise ValueError("Wildcard CORS origins are forbidden in production.")


@lru_cache
def get_settings() -> Settings:
    """Return cached application settings instance."""
    return Settings()
