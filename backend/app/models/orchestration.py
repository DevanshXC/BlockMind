from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

from sqlalchemy import Boolean, DateTime, ForeignKey, Integer, JSON, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base


class MultiAgentExecution(Base):
    """Persisted multi-agent LangGraph orchestration run."""

    __tablename__ = "multi_agent_executions"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    owner_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    parent_task_id: Mapped[Optional[int]] = mapped_column(
        Integer,
        ForeignKey("tasks.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    coordinator_agent_id: Mapped[Optional[int]] = mapped_column(
        Integer,
        ForeignKey("agents.id", ondelete="SET NULL"),
        nullable=True,
    )
    user_request: Mapped[str] = mapped_column(Text, nullable=False)
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="Pending", index=True)
    execution_plan: Mapped[Optional[Dict[str, Any]]] = mapped_column(JSON, nullable=True)
    shared_context: Mapped[Dict[str, Any]] = mapped_column(JSON, nullable=False, default=dict)
    participating_agent_ids: Mapped[List[int]] = mapped_column(JSON, nullable=False, default=list)
    review_summary: Mapped[Optional[Dict[str, Any]]] = mapped_column(JSON, nullable=True)
    final_output: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    error_message: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    total_executions: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    token_usage: Mapped[Optional[Dict[str, Any]]] = mapped_column(JSON, nullable=True)
    cancel_requested: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    human_approval_required: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    human_approved: Mapped[Optional[bool]] = mapped_column(Boolean, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        nullable=False,
        index=True,
    )
    started_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    completed_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)

    subtasks: Mapped[List["OrchestrationSubtask"]] = relationship(
        "OrchestrationSubtask",
        back_populates="execution",
        cascade="all, delete-orphan",
        order_by="OrchestrationSubtask.id.asc()",
    )
    messages: Mapped[List["AgentMessage"]] = relationship(
        "AgentMessage",
        back_populates="execution",
        cascade="all, delete-orphan",
        order_by="AgentMessage.id.asc()",
    )


class OrchestrationSubtask(Base):
    """Decomposed subtask tracked within a MultiAgentExecution without duplicate retries."""

    __tablename__ = "orchestration_subtasks"
    __table_args__ = (
        UniqueConstraint("execution_id", "subtask_key", name="uq_orch_subtask_key"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    execution_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("multi_agent_executions.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    linked_task_id: Mapped[Optional[int]] = mapped_column(
        Integer,
        ForeignKey("tasks.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    subtask_key: Mapped[str] = mapped_column(String(64), nullable=False)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    required_role: Mapped[str] = mapped_column(String(64), nullable=False)
    required_capabilities: Mapped[List[str]] = mapped_column(JSON, nullable=False, default=list)
    assigned_agent_id: Mapped[Optional[int]] = mapped_column(
        Integer,
        ForeignKey("agents.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    depends_on: Mapped[List[str]] = mapped_column(JSON, nullable=False, default=list)
    execution_mode: Mapped[str] = mapped_column(String(24), nullable=False, default="parallel")
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="Pending", index=True)
    retry_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    output: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    review_status: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)
    review_reason: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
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

    execution: Mapped["MultiAgentExecution"] = relationship(
        "MultiAgentExecution",
        back_populates="subtasks",
    )


class AgentMessage(Base):
    """Structured inter-agent communication log persisted per orchestration execution."""

    __tablename__ = "agent_messages"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    execution_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("multi_agent_executions.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    sender_agent_id: Mapped[Optional[int]] = mapped_column(
        Integer,
        ForeignKey("agents.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    receiver_agent_id: Mapped[Optional[int]] = mapped_column(
        Integer,
        ForeignKey("agents.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    task_id: Mapped[Optional[int]] = mapped_column(
        Integer,
        ForeignKey("tasks.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    message_type: Mapped[str] = mapped_column(String(40), nullable=False, index=True)
    content: Mapped[str] = mapped_column(Text, nullable=False)
    execution_status: Mapped[str] = mapped_column(String(32), nullable=False, default="sent")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        nullable=False,
        index=True,
    )

    execution: Mapped["MultiAgentExecution"] = relationship(
        "MultiAgentExecution",
        back_populates="messages",
    )
