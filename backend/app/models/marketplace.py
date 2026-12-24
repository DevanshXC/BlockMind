from datetime import datetime, timezone
from typing import List, Optional

from sqlalchemy import (
    Boolean,
    DateTime,
    Float,
    ForeignKey,
    Index,
    Integer,
    JSON,
    String,
    Text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base


class MarketplaceTask(Base):
    """Full lifecycle marketplace task supporting single-agent and multi-agent workflows."""

    __tablename__ = "marketplace_tasks"
    __table_args__ = (
        Index("ix_marketplace_tasks_owner_status", "owner_id", "status"),
    )

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    owner_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("users.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    linked_task_id: Mapped[Optional[int]] = mapped_column(
        Integer,
        ForeignKey("tasks.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    execution_id: Mapped[Optional[int]] = mapped_column(
        Integer,
        ForeignKey("multi_agent_executions.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    title: Mapped[str] = mapped_column(String(200), nullable=False, index=True)
    description: Mapped[str] = mapped_column(Text, nullable=False)
    category: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    required_skills: Mapped[List[str]] = mapped_column(JSON, nullable=False, default=list)
    complexity: Mapped[str] = mapped_column(String(24), nullable=False, default="medium")
    expected_deliverables: Mapped[str] = mapped_column(Text, nullable=False)
    deadline: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    assignment_mode: Mapped[str] = mapped_column(String(24), nullable=False, default="auto")
    preferred_agent_id: Mapped[Optional[int]] = mapped_column(
        Integer,
        ForeignKey("agents.id", ondelete="SET NULL"),
        nullable=True,
    )
    assigned_agent_id: Mapped[Optional[int]] = mapped_column(
        Integer,
        ForeignKey("agents.id", ondelete="SET NULL"),
        nullable=True,
        index=True,
    )
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="CREATED", index=True)
    blockchain_task_id: Mapped[Optional[int]] = mapped_column(Integer, nullable=True, index=True)
    blockchain_tx_hash: Mapped[Optional[str]] = mapped_column(String(128), nullable=True)
    blockchain_network: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    result_hash: Mapped[Optional[str]] = mapped_column(String(128), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        nullable=False,
        index=True,
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        onupdate=lambda: datetime.now(timezone.utc),
        nullable=False,
    )

    budget: Mapped[Optional["TaskBudget"]] = relationship(
        "TaskBudget",
        back_populates="task",
        uselist=False,
        cascade="all, delete-orphan",
    )
    assignments: Mapped[List["TaskAssignment"]] = relationship(
        "TaskAssignment",
        back_populates="task",
        cascade="all, delete-orphan",
        order_by="TaskAssignment.id.asc()",
    )
    deliverables: Mapped[List["TaskDeliverable"]] = relationship(
        "TaskDeliverable",
        back_populates="task",
        cascade="all, delete-orphan",
        order_by="TaskDeliverable.version.desc()",
    )
    reviews: Mapped[List["TaskReview"]] = relationship(
        "TaskReview",
        back_populates="task",
        cascade="all, delete-orphan",
        order_by="TaskReview.id.desc()",
    )
    status_history: Mapped[List["TaskStatusHistory"]] = relationship(
        "TaskStatusHistory",
        back_populates="task",
        cascade="all, delete-orphan",
        order_by="TaskStatusHistory.id.asc()",
    )
    blockchain_refs: Mapped[List["BlockchainTaskReference"]] = relationship(
        "BlockchainTaskReference",
        back_populates="task",
        cascade="all, delete-orphan",
        order_by="TaskStatusHistory.id.desc()" if False else "BlockchainTaskReference.id.desc()",
    )


class TaskBudget(Base):
    """Optional task budget metadata prepared for future escrow phases (no live payments)."""

    __tablename__ = "task_budgets"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    marketplace_task_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("marketplace_tasks.id", ondelete="CASCADE"),
        nullable=False,
        unique=True,
    )
    amount: Mapped[Optional[float]] = mapped_column(Float, nullable=True)
    currency: Mapped[str] = mapped_column(String(24), nullable=False, default="CREDITS")
    payment_status: Mapped[str] = mapped_column(
        String(32), nullable=False, default="not_required"
    )
    tx_reference: Mapped[Optional[str]] = mapped_column(String(128), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        nullable=False,
    )

    task: Mapped["MarketplaceTask"] = relationship("MarketplaceTask", back_populates="budget")


class TaskAssignment(Base):
    """Tracks agent assignments and acceptance state for a marketplace task."""

    __tablename__ = "task_assignments"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    marketplace_task_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("marketplace_tasks.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    agent_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("agents.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    assignment_type: Mapped[str] = mapped_column(String(32), nullable=False, default="primary")
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="assigned")
    match_score: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    match_reason: Mapped[str] = mapped_column(Text, nullable=False, default="")
    assigned_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        nullable=False,
    )
    accepted_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)

    task: Mapped["MarketplaceTask"] = relationship("MarketplaceTask", back_populates="assignments")


class TaskDeliverable(Base):
    """Versioned off-chain deliverable submitted by an agent or orchestration run."""

    __tablename__ = "task_deliverables"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    marketplace_task_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("marketplace_tasks.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    submitted_by_agent_id: Mapped[Optional[int]] = mapped_column(
        Integer,
        ForeignKey("agents.id", ondelete="SET NULL"),
        nullable=True,
    )
    version: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    content: Mapped[str] = mapped_column(Text, nullable=False)
    summary: Mapped[str] = mapped_column(Text, nullable=False)
    result_hash: Mapped[str] = mapped_column(String(128), nullable=False, index=True)
    execution_mode: Mapped[str] = mapped_column(String(32), nullable=False, default="single_agent")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        nullable=False,
    )

    task: Mapped["MarketplaceTask"] = relationship("MarketplaceTask", back_populates="deliverables")


class TaskReview(Base):
    """AI quality assessment and human verification decision records."""

    __tablename__ = "task_reviews"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    marketplace_task_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("marketplace_tasks.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    deliverable_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("task_deliverables.id", ondelete="CASCADE"),
        nullable=False,
    )
    reviewer_type: Mapped[str] = mapped_column(String(32), nullable=False)
    reviewer_agent_id: Mapped[Optional[int]] = mapped_column(
        Integer,
        ForeignKey("agents.id", ondelete="SET NULL"),
        nullable=True,
    )
    reviewer_user_id: Mapped[Optional[int]] = mapped_column(
        Integer,
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )
    decision: Mapped[str] = mapped_column(String(32), nullable=False)
    quality_score: Mapped[float] = mapped_column(Float, nullable=False, default=0.0)
    comments: Mapped[str] = mapped_column(Text, nullable=False)
    verified_onchain: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    tx_hash: Mapped[Optional[str]] = mapped_column(String(128), nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        nullable=False,
    )

    task: Mapped["MarketplaceTask"] = relationship("MarketplaceTask", back_populates="reviews")


class TaskStatusHistory(Base):
    """Immutable lifecycle transition history for each marketplace task."""

    __tablename__ = "task_status_history"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    marketplace_task_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("marketplace_tasks.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    from_status: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)
    to_status: Mapped[str] = mapped_column(String(32), nullable=False)
    changed_by_user_id: Mapped[Optional[int]] = mapped_column(
        Integer,
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )
    note: Mapped[str] = mapped_column(String(255), nullable=False, default="")
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        nullable=False,
    )

    task: Mapped["MarketplaceTask"] = relationship("MarketplaceTask", back_populates="status_history")


class AgentMatch(Base):
    """Persisted intelligent matching score breakdown for transparency."""

    __tablename__ = "agent_matches"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    marketplace_task_id: Mapped[Optional[int]] = mapped_column(
        Integer,
        ForeignKey("marketplace_tasks.id", ondelete="CASCADE"),
        nullable=True,
        index=True,
    )
    agent_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("agents.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    total_score: Mapped[float] = mapped_column(Float, nullable=False)
    skill_score: Mapped[float] = mapped_column(Float, nullable=False)
    reputation_score: Mapped[float] = mapped_column(Float, nullable=False)
    availability_score: Mapped[float] = mapped_column(Float, nullable=False)
    performance_score: Mapped[float] = mapped_column(Float, nullable=False)
    explanation: Mapped[str] = mapped_column(Text, nullable=False)
    recommended_for_multi_agent: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        nullable=False,
    )


class BlockchainTaskReference(Base):
    """Reconciliation log between marketplace tasks and on-chain TaskRegistry receipts."""

    __tablename__ = "blockchain_task_references"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    marketplace_task_id: Mapped[int] = mapped_column(
        Integer,
        ForeignKey("marketplace_tasks.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    event_type: Mapped[str] = mapped_column(String(48), nullable=False)
    blockchain_task_id: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    tx_hash: Mapped[Optional[str]] = mapped_column(String(128), nullable=True)
    block_number: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    network: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    result_hash: Mapped[Optional[str]] = mapped_column(String(128), nullable=True)
    status: Mapped[str] = mapped_column(String(32), nullable=False, default="pending_sync")
    error_message: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        nullable=False,
    )

    task: Mapped["MarketplaceTask"] = relationship(
        "MarketplaceTask", back_populates="blockchain_refs"
    )
