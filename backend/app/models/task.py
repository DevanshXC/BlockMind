from datetime import datetime, timezone
from typing import TYPE_CHECKING, List, Optional

from sqlalchemy import DateTime, ForeignKey, Integer, JSON, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base

if TYPE_CHECKING:
    from app.models.agent import Agent
    from app.models.user import User


class Task(Base):
    """Marketplace task created by a user and optionally assigned to an agent."""

    __tablename__ = "tasks"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    title: Mapped[str] = mapped_column(String(200), nullable=False, index=True)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    required_capabilities: Mapped[List[str]] = mapped_column(JSON, nullable=False, default=list)
    assigned_agent_id: Mapped[Optional[int]] = mapped_column(
        Integer,
        ForeignKey("agents.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    parent_task_id: Mapped[Optional[int]] = mapped_column(
        Integer,
        ForeignKey("tasks.id", ondelete="CASCADE"),
        nullable=True,
        index=True,
    )
    subtask_key: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    owner_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    priority: Mapped[str] = mapped_column(String(32), nullable=False, default="medium", index=True)
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="Pending", index=True)
    blockchain_task_id: Mapped[Optional[int]] = mapped_column(Integer, nullable=True, index=True)
    result_hash: Mapped[Optional[str]] = mapped_column(String(128), nullable=True)
    verification_status: Mapped[Optional[str]] = mapped_column(String(32), nullable=True, default="unverified")
    blockchain_tx_hash: Mapped[Optional[str]] = mapped_column(String(128), nullable=True)
    blockchain_network: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        nullable=False,
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
        nullable=False,
    )

    owner: Mapped["User"] = relationship("User", back_populates="tasks")
    assigned_agent: Mapped[Optional["Agent"]] = relationship(
        "Agent",
        back_populates="assigned_tasks",
    )
