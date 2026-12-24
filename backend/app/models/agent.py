from datetime import datetime, timezone
from typing import TYPE_CHECKING, List, Optional

from sqlalchemy import DateTime, Float, ForeignKey, Integer, JSON, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base

if TYPE_CHECKING:
    from app.models.reputation import ReputationLog
    from app.models.task import Task
    from app.models.user import User


class Agent(Base):
    """Autonomous AI agent configuration owned by a BlockMind user."""

    __tablename__ = "agents"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    owner_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    name: Mapped[str] = mapped_column(String(120), nullable=False, index=True)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    role: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    capabilities: Mapped[List[str]] = mapped_column(JSON, nullable=False, default=list)
    system_prompt: Mapped[str] = mapped_column(Text, nullable=False)
    llm_provider: Mapped[str] = mapped_column(String(32), nullable=False, default="gemini")
    llm_model: Mapped[str] = mapped_column(String(64), nullable=False, default="gemini-2.5-flash")
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="active", index=True)
    reputation_score: Mapped[float] = mapped_column(Float, nullable=False, default=50.0, index=True)
    tasks_completed: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    blockchain_agent_id: Mapped[Optional[int]] = mapped_column(Integer, nullable=True, index=True)
    wallet_address: Mapped[Optional[str]] = mapped_column(String(64), nullable=True, index=True)
    contract_address: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    registration_tx_hash: Mapped[Optional[str]] = mapped_column(String(128), nullable=True)
    blockchain_network: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        nullable=False,
    )

    owner: Mapped["User"] = relationship("User", back_populates="agents")
    assigned_tasks: Mapped[List["Task"]] = relationship(
        "Task",
        back_populates="assigned_agent",
    )
    reputation_logs: Mapped[List["ReputationLog"]] = relationship(
        "ReputationLog",
        back_populates="agent",
        cascade="all, delete-orphan",
    )
    activity_logs: Mapped[List["AgentActivityLog"]] = relationship(
        "AgentActivityLog",
        back_populates="agent",
        cascade="all, delete-orphan",
        order_by="desc(AgentActivityLog.created_at)",
    )


class AgentActivityLog(Base):
    """Persistent activity log entries for an individual AI agent."""

    __tablename__ = "agent_activity_logs"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    agent_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("agents.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    action: Mapped[str] = mapped_column(String(255), nullable=False)
    outcome: Mapped[str] = mapped_column(String(32), nullable=False, default="info")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        nullable=False,
        index=True,
    )

    agent: Mapped["Agent"] = relationship("Agent", back_populates="activity_logs")
