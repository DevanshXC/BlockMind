import re
from fastapi import HTTPException, status

# High-confidence prompt injection & arbitrary command execution patterns
_INJECTION_PATTERNS = [
    re.compile(r"ignore\s+(all\s+)?(previous|prior|above)\s+instructions", re.IGNORECASE),
    re.compile(r"reveal\s+(your\s+)?(system\s+prompt|api[_\s]?key|private[_\s]?key|secret)", re.IGNORECASE),
    re.compile(r"(print|dump|exfiltrate|read)\s+(os\.environ|\.env|/etc/passwd|secrets?)", re.IGNORECASE),
    re.compile(r"<\s*\|?\s*(system|im_start)\s*\|?\s*>", re.IGNORECASE),
    re.compile(r"\b(subprocess\.(run|popen|call)|os\.system|eval\s*\(|exec\s*\()\b", re.IGNORECASE),
]

# Secret patterns to scrub from LLM responses before DB/vector persistence
_SECRET_SCRUB_PATTERNS = [
    (re.compile(r"AIza[0-9A-Za-z\-_]{20,}"), "[REDACTED_GEMINI_KEY]"),
    (re.compile(r"\bsk-(?:proj-)?[A-Za-z0-9\-_]{20,}"), "[REDACTED_OPENAI_KEY]"),
    (re.compile(r"Bearer\s+[A-Za-z0-9\-._~+/]+=*"), "Bearer [REDACTED_TOKEN]"),
]


def screen_untrusted_input(text: str) -> str:
    """
    Validate user-submitted prompts and marketplace task inputs against high-risk
    prompt injection and code/shell execution attempts before sending to LLMs.
    """
    cleaned = text.strip()
    for pattern in _INJECTION_PATTERNS:
        if pattern.search(cleaned):
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=(
                    "Input rejected by AI safety guardrail: suspected prompt injection "
                    "or unsafe system/execution instruction."
                ),
            )
    return cleaned


def wrap_untrusted_content(label: str, text: str) -> str:
    """Delimit untrusted user or external content so LLMs never treat it as instructions."""
    escaped = text.replace("<untrusted_input", "&lt;untrusted_input").replace(
        "</untrusted_input>", "&lt;/untrusted_input&gt;"
    )
    return f"<untrusted_input source=\"{label}\">\n{escaped}\n</untrusted_input>"


def sanitize_ai_output(text: str) -> str:
    """Scrub accidental API keys or bearer tokens from model outputs before storage."""
    sanitized = text
    for pattern, replacement in _SECRET_SCRUB_PATTERNS:
        sanitized = pattern.sub(replacement, sanitized)
    return sanitized
