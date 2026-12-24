import operator
from typing import Annotated, Any, Dict, List, Optional, Sequence, TypedDict

from langchain_core.language_models.chat_models import BaseChatModel
from langchain_core.messages import (
    AIMessage,
    BaseMessage,
    HumanMessage,
    SystemMessage,
    ToolMessage,
)
from langchain_core.tools import StructuredTool
from langgraph.graph import END, StateGraph

from app.agents.tools import execute_controlled_tool

MAX_TOOL_ITERATIONS = 3


class AgentGraphState(TypedDict):
    messages: Annotated[List[BaseMessage], operator.add]
    tool_calls_log: Annotated[List[Dict[str, Any]], operator.add]
    iterations: int


def _extract_text_content(content: Any) -> str:
    """Normalize LangChain string or multipart content blocks into clean text."""
    if isinstance(content, str):
        return content.strip()
    if isinstance(content, list):
        parts: List[str] = []
        for item in content:
            if isinstance(item, str):
                parts.append(item)
            elif isinstance(item, dict) and "text" in item:
                parts.append(str(item["text"]))
        return "\n".join(p.strip() for p in parts if p and p.strip()).strip()
    return str(content).strip() if content is not None else ""


def _extract_token_usage(ai_message: AIMessage) -> Optional[Dict[str, Any]]:
    """Extract normalized token usage counts if provided by the LLM SDK."""
    usage = getattr(ai_message, "usage_metadata", None)
    if isinstance(usage, dict) and usage:
        return {
            "input_tokens": usage.get("input_tokens"),
            "output_tokens": usage.get("output_tokens"),
            "total_tokens": usage.get("total_tokens"),
        }
    meta = getattr(ai_message, "response_metadata", None)
    if isinstance(meta, dict):
        token_usage = meta.get("token_usage") or meta.get("usage_metadata")
        if isinstance(token_usage, dict) and token_usage:
            return dict(token_usage)
    return None


def build_context_messages(
    system_prompt: str,
    history_rows: Sequence[Any],
    user_input: str,
    window_size: int,
    existing_summary: Optional[str] = None,
) -> tuple[List[BaseMessage], Optional[str]]:
    """
    Construct bounded LLM context: system prompt + optional older-turn summary +
    last `window_size` messages + new user message.
    """
    messages: List[BaseMessage] = [SystemMessage(content=system_prompt)]

    older_count = max(0, len(history_rows) - window_size)
    recent_rows = history_rows[-window_size:] if window_size > 0 else []

    updated_summary = existing_summary
    if older_count > 0:
        older_rows = history_rows[:older_count]
        snippets = [
            f"{row.sender.upper()}: {' '.join(row.content.split())[:120]}"
            for row in older_rows[-6:]
        ]
        updated_summary = (
            f"Condensed earlier context ({older_count} earlier messages): "
            + " | ".join(snippets)
        )
        messages.append(SystemMessage(content=updated_summary))
    elif existing_summary:
        messages.append(SystemMessage(content=existing_summary))

    for row in recent_rows:
        if row.sender == "user":
            messages.append(HumanMessage(content=row.content))
        else:
            messages.append(AIMessage(content=row.content))

    messages.append(HumanMessage(content=user_input))
    return messages, updated_summary


def execute_single_agent_graph(
    chat_model: BaseChatModel,
    initial_messages: List[BaseMessage],
    allowed_tools: List[StructuredTool],
) -> Dict[str, Any]:
    """
    Run a LangGraph single-agent execution loop with bounded controlled tool calling.
    """
    model_with_tools = chat_model
    if allowed_tools and hasattr(chat_model, "bind_tools"):
        try:
            model_with_tools = chat_model.bind_tools(allowed_tools)
        except NotImplementedError:
            model_with_tools = chat_model

    def agent_node(state: AgentGraphState) -> Dict[str, Any]:
        ai_msg = model_with_tools.invoke(state["messages"])
        if not isinstance(ai_msg, AIMessage):
            ai_msg = AIMessage(content=_extract_text_content(ai_msg))
        return {
            "messages": [ai_msg],
            "tool_calls_log": [],
            "iterations": state["iterations"] + 1,
        }

    def tool_node(state: AgentGraphState) -> Dict[str, Any]:
        last_msg = state["messages"][-1]
        tool_calls = getattr(last_msg, "tool_calls", None) or []
        tool_messages: List[BaseMessage] = []
        logs: List[Dict[str, Any]] = []

        for tc in tool_calls:
            name = tc.get("name", "")
            args = tc.get("args") or {}
            call_id = tc.get("id") or f"call_{name}"
            result = execute_controlled_tool(name, args, allowed_tools)
            logs.append(result)
            tool_messages.append(
                ToolMessage(
                    content=str(result.get("output") or result.get("error") or result),
                    tool_call_id=call_id,
                    name=name,
                )
            )

        return {
            "messages": tool_messages,
            "tool_calls_log": logs,
            "iterations": state["iterations"],
        }

    def should_continue(state: AgentGraphState) -> str:
        last_msg = state["messages"][-1]
        tool_calls = getattr(last_msg, "tool_calls", None) or []
        if tool_calls and state["iterations"] < MAX_TOOL_ITERATIONS:
            return "tools"
        return END

    graph = StateGraph(AgentGraphState)
    graph.add_node("agent", agent_node)
    graph.add_node("tools", tool_node)
    graph.set_entry_point("agent")
    graph.add_conditional_edges("agent", should_continue, {"tools": "tools", END: END})
    graph.add_edge("tools", "agent")

    compiled = graph.compile()
    final_state = compiled.invoke(
        {
            "messages": initial_messages,
            "tool_calls_log": [],
            "iterations": 0,
        }
    )

    ai_messages = [m for m in final_state["messages"] if isinstance(m, AIMessage)]
    if not ai_messages:
        raise ValueError("Agent produced no response message")

    final_ai = ai_messages[-1]
    response_text = _extract_text_content(final_ai.content)
    if not response_text:
        raise ValueError("LLM returned an empty response")

    return {
        "response_text": response_text,
        "token_usage": _extract_token_usage(final_ai),
        "tool_calls": final_state.get("tool_calls_log") or [],
    }
