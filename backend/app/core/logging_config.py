import json
import logging
import re
from typing import Any, Dict

_REDACT_PATTERNS = [
    (re.compile(r"Bearer\s+[A-Za-z0-9\-._~+/]+=*", re.IGNORECASE), "Bearer [REDACTED]"),
    (re.compile(r"AIza[0-9A-Za-z\-_]{20,}"), "[REDACTED_GEMINI_KEY]"),
    (re.compile(r"\bsk-(?:proj-)?[A-Za-z0-9\-_]{20,}"), "[REDACTED_OPENAI_KEY]"),
    (
        re.compile(r"(private[_\s]?key|jwt[_\s]?secret|password)\s*[=:]\s*\S+", re.IGNORECASE),
        r"\1=[REDACTED]",
    ),
]


def redact_sensitive_text(message: str) -> str:
    cleaned = message
    for pattern, repl in _REDACT_PATTERNS:
        cleaned = pattern.sub(repl, cleaned)
    return cleaned


class SensitiveDataFilter(logging.Filter):
    """Filter secrets/credentials out of all emitted log records."""

    def filter(self, record: logging.LogRecord) -> bool:
        if isinstance(record.msg, str):
            record.msg = redact_sensitive_text(record.msg)
        if record.args:
            if isinstance(record.args, tuple):
                record.args = tuple(
                    redact_sensitive_text(a) if isinstance(a, str) else a
                    for a in record.args
                )
        return True


class StructuredJsonFormatter(logging.Formatter):
    """Emit structured JSON log lines suitable for Render, Datadog, or Cloud Logging."""

    def format(self, record: logging.LogRecord) -> str:
        payload: Dict[str, Any] = {
            "timestamp": self.formatTime(record, self.datefmt),
            "level": record.levelname,
            "logger": record.name,
            "message": redact_sensitive_text(record.getMessage()),
        }
        for attr in ("method", "path", "status_code", "duration_ms"):
            val = getattr(record, attr, None)
            if val is not None:
                payload[attr] = val
        return json.dumps(payload, ensure_ascii=False)


def configure_logging(app_env: str = "development") -> logging.Logger:
    root = logging.getLogger("blockmind")
    root.setLevel(logging.INFO)
    if not root.handlers:
        handler = logging.StreamHandler()
        handler.addFilter(SensitiveDataFilter())
        if app_env.strip().lower() == "production":
            handler.setFormatter(StructuredJsonFormatter())
        else:
            handler.setFormatter(
                logging.Formatter("[%(asctime)s] %(levelname)s %(name)s: %(message)s")
            )
        root.addHandler(handler)
    return root
