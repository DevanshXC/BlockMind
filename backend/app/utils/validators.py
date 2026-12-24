"""Shared validation utilities."""

from typing import List
from fastapi import HTTPException, status


ALLOWED_TASK_STATUSES = {
    "Pending",
    "Assigned",
    "In Progress",
    "Completed",
    "Failed",
}


def normalize_capabilities(capabilities: List[str]) -> List[str]:
    """Strip whitespace and deduplicate capability strings while preserving order."""
    seen = set()
    cleaned: List[str] = []
    for item in capabilities:
        val = item.strip()
        if val and val.lower() not in seen:
            seen.add(val.lower())
            cleaned.append(val)
    if not cleaned:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="At least one non-empty capability is required",
        )
    return cleaned


def validate_task_status(status_value: str) -> str:
    """Ensure task status is one of the canonical Phase 3 statuses."""
    if status_value not in ALLOWED_TASK_STATUSES:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"Invalid task status '{status_value}'. Allowed: {sorted(ALLOWED_TASK_STATUSES)}",
        )
    return status_value
