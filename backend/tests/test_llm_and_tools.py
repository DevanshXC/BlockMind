import pytest
from langchain_core.messages import AIMessage

from app.agents.executor import build_context_messages, execute_single_agent_graph
from app.agents.llm_provider import (
    LLMConfigurationError,
    LLMProviderService,
    classify_provider_exception,
    sanitize_error_message,
)
from app.agents.prompts import STARTER_AGENTS, build_agent_system_prompt
from app.agents.tools import (
    execute_controlled_tool,
    get_tools_for_role,
    run_calculator,
    run_datetime_formatter,
    run_structured_extractor,
    run_text_summariser,
)
from app.core.config import Settings
from app.models.agent import Agent


class _FakeToolCallingModel:
    """Deterministic fake LangChain model simulating one tool call followed by a final reply."""

    def __init__(self) -> None:
        self.calls = 0

    def bind_tools(self, _tools):
        return self

    def invoke(self, messages):
        self.calls += 1
        if self.calls == 1:
            return AIMessage(
                content="",
                tool_calls=[
                    {
                        "name": "calculator",
                        "args": {"expression": "(100 + 50) * 2"},
                        "id": "call_calc_1",
                    }
                ],
            )
        tool_contents = [m.content for m in messages if m.type == "tool"]
        return AIMessage(
            content=f"Computed result from tool: {tool_contents[-1]}",
            usage_metadata={"input_tokens": 25, "output_tokens": 12, "total_tokens": 37},
        )


def test_provider_configuration_and_secret_sanitization() -> None:
    empty_settings = Settings(gemini_api_key="", openai_api_key="", llm_provider="gemini")
    svc = LLMProviderService(empty_settings)

    with pytest.raises(LLMConfigurationError):
        svc.get_chat_model(provider="gemini", model="gemini-2.5-flash")

    with pytest.raises(LLMConfigurationError):
        svc.get_chat_model(provider="openai", model="gpt-4o-mini")

    # Ensure error sanitization redacts secret values
    secret_settings = Settings(gemini_api_key="AIzaFakeSecretKey12345")
    sanitized = sanitize_error_message(
        "Request failed for key AIzaFakeSecretKey12345",
        secret_settings,
    )
    assert "AIzaFakeSecretKey12345" not in sanitized
    assert "[REDACTED_API_KEY]" in sanitized

    assert classify_provider_exception(RuntimeError("429 resource_exhausted"), secret_settings).status_code == 429
    assert classify_provider_exception(RuntimeError("Request timed out"), secret_settings).status_code == 504


def test_role_specific_prompts_and_starter_agents() -> None:
    assert len(STARTER_AGENTS) == 5
    roles = {a["role"] for a in STARTER_AGENTS}
    assert roles == {"Research", "Coding", "Security", "Financial", "Coordinator"}

    dummy = Agent(
        id=1,
        owner_id=1,
        name="Sentinel-S9",
        description="Security specialist",
        role="Security",
        capabilities=["OWASP API Review"],
        system_prompt="Check access control rigorously.",
        llm_provider="gemini",
        llm_model="gemini-2.5-flash",
        status="active",
    )
    prompt = build_agent_system_prompt(dummy, ["text_summariser", "structured_extractor"])
    assert "Sentinel-S9" in prompt
    assert "Security" in prompt
    assert "Check access control rigorously." in prompt


def test_controlled_tools_and_langgraph_tool_loop() -> None:
    assert run_calculator("12 * (3 + 2)") == "60"
    with pytest.raises(ValueError):
        run_calculator("__import__('os').system('echo hi')")

    summary = run_text_summariser("First sentence. Second sentence! Third sentence? Fourth.", max_sentences=2)
    assert "First sentence." in summary
    assert "Third sentence?" not in summary

    extracted = run_structured_extractor("Revenue: 4500\nSite: https://example.com\nContact: a@example.com")
    assert "4500" in extracted["numbers"]
    assert "https://example.com" in extracted["urls"]
    assert extracted["key_values"]["Revenue"] == "4500"

    assert "2026" in run_datetime_formatter("2026-12-24T12:00:00Z")

    # Role restriction check: Coding role cannot run text_summariser
    coding_tools = get_tools_for_role("Coding")
    disallowed = execute_controlled_tool("text_summariser", {"text": "abc"}, coding_tools)
    assert disallowed["status"] == "rejected"

    # Full LangGraph single-agent tool loop with Financial tools
    fin_tools = get_tools_for_role("Financial")
    fake_model = _FakeToolCallingModel()
    msgs, _ = build_context_messages(
        system_prompt="You are Quantora-F2.",
        history_rows=[],
        user_input="Compute (100 + 50) * 2",
        window_size=6,
    )
    result = execute_single_agent_graph(fake_model, msgs, fin_tools)
    assert "300" in result["response_text"]
    assert result["token_usage"]["total_tokens"] == 37
    assert result["tool_calls"][0]["tool"] == "calculator"
    assert result["tool_calls"][0]["status"] == "success"
