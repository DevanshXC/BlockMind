from typing import Optional

from langchain_core.language_models.chat_models import BaseChatModel
from langchain_google_genai import ChatGoogleGenerativeAI
from langchain_openai import ChatOpenAI

from app.core.config import Settings, get_settings


class LLMError(Exception):
    """Base error for LLM provider failures."""

    status_code: int = 502
    error_code: str = "failed"

    def __init__(self, message: str, status_code: int = 502, error_code: str = "failed") -> None:
        super().__init__(message)
        self.status_code = status_code
        self.error_code = error_code


class LLMConfigurationError(LLMError):
    def __init__(self, message: str) -> None:
        super().__init__(message, status_code=400, error_code="invalid_config")


class LLMRateLimitError(LLMError):
    def __init__(self, message: str) -> None:
        super().__init__(message, status_code=429, error_code="rate_limited")


class LLMTimeoutError(LLMError):
    def __init__(self, message: str) -> None:
        super().__init__(message, status_code=504, error_code="timeout")


def sanitize_error_message(raw_message: str, settings: Settings) -> str:
    """Redact any accidental API key values from exception strings before logging or returning."""
    cleaned = raw_message
    for secret in (settings.gemini_api_key, settings.openai_api_key):
        if secret and len(secret) > 4:
            cleaned = cleaned.replace(secret, "[REDACTED_API_KEY]")
    return cleaned[:500]


def classify_provider_exception(exc: Exception, settings: Settings) -> LLMError:
    """Map provider/network exceptions into clean HTTP-aware domain errors."""
    if isinstance(exc, LLMError):
        return exc

    msg = sanitize_error_message(str(exc), settings)
    lower = msg.lower()

    if "api key" in lower or "api_key" in lower or "invalid_api_key" in lower or "401" in lower or "permission_denied" in lower:
        return LLMConfigurationError(
            "LLM provider rejected the configured API key. Verify GEMINI_API_KEY or OPENAI_API_KEY in .env."
        )
    if "429" in lower or "rate limit" in lower or "quota" in lower or "resource_exhausted" in lower:
        return LLMRateLimitError(
            "LLM provider rate limit or quota exceeded. Please wait briefly and try again."
        )
    if "timeout" in lower or "timed out" in lower or "deadline" in lower:
        return LLMTimeoutError(
            f"LLM provider request timed out after {settings.llm_timeout_seconds}s."
        )
    return LLMError(f"LLM provider request failed: {msg}", status_code=502, error_code="failed")


class LLMProviderService:
    """Central provider-independent factory supporting Gemini and OpenAI."""

    def __init__(self, settings: Optional[Settings] = None) -> None:
        self.settings = settings or get_settings()

    def resolve_provider_and_model(
        self,
        requested_provider: Optional[str],
        requested_model: Optional[str],
    ) -> tuple[str, str]:
        provider = (requested_provider or self.settings.llm_provider or "gemini").strip().lower()
        if provider not in ("gemini", "openai"):
            raise LLMConfigurationError(
                f"Unsupported LLM provider '{provider}'. Supported providers: gemini, openai."
            )

        if requested_model and requested_model.strip():
            model = requested_model.strip()
        elif provider == "gemini":
            model = self.settings.default_llm_model or "gemini-2.5-flash"
        else:
            model = "gpt-4o-mini"
        return provider, model

    def get_chat_model(
        self,
        provider: Optional[str] = None,
        model: Optional[str] = None,
        temperature: Optional[float] = None,
        max_tokens: Optional[int] = None,
    ) -> tuple[BaseChatModel, str, str]:
        """Instantiate a configured LangChain chat model for the requested provider."""
        resolved_provider, resolved_model = self.resolve_provider_and_model(provider, model)
        temp = self.settings.llm_temperature if temperature is None else temperature
        tokens = self.settings.llm_max_tokens if max_tokens is None else max_tokens

        if resolved_provider == "gemini":
            api_key = (self.settings.gemini_api_key or "").strip()
            if not api_key:
                raise LLMConfigurationError(
                    "GEMINI_API_KEY is not configured. Add a valid key to .env to run Gemini agents."
                )
            chat_model = ChatGoogleGenerativeAI(
                model=resolved_model,
                google_api_key=api_key,
                temperature=temp,
                max_output_tokens=tokens,
                timeout=self.settings.llm_timeout_seconds,
            )
            return chat_model, resolved_provider, resolved_model

        api_key = (self.settings.openai_api_key or "").strip()
        if not api_key:
            raise LLMConfigurationError(
                "OPENAI_API_KEY is not configured. Add a valid key to .env to run OpenAI agents."
            )
        chat_model = ChatOpenAI(
            model=resolved_model,
            api_key=api_key,
            temperature=temp,
            max_tokens=tokens,
            timeout=self.settings.llm_timeout_seconds,
        )
        return chat_model, resolved_provider, resolved_model
