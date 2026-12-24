from datetime import datetime, timezone
import time
from typing import List, Optional

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.agents.executor import build_context_messages, execute_single_agent_graph
from app.agents.guards import sanitize_ai_output, screen_untrusted_input
from app.agents.llm_provider import (
    LLMError,
    LLMProviderService,
    classify_provider_exception,
    sanitize_error_message,
)
from app.agents.prompts import build_agent_system_prompt
from app.agents.tools import get_tools_for_role
from app.agents.vector_memory import ChromaMemoryStore
from app.core.config import get_settings
from app.models.agent import Agent, AgentActivityLog
from app.models.chat import AIExecutionLog, Conversation, Message
from app.schemas.chat import (
    ChatTurnResponse,
    ExecutionLogRead,
    MessageRead,
)
from app.services.agent_service import _get_owned_agent


def _get_owned_conversation(
    db: Session,
    conversation_id: int,
    user_id: int,
) -> Conversation:
    conv = db.execute(
        select(Conversation).where(Conversation.id == conversation_id)
    ).scalar_one_or_none()
    if conv is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Conversation {conversation_id} not found",
        )
    if conv.user_id != user_id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You do not have permission to access this conversation",
        )
    return conv


def list_agent_conversations(
    db: Session,
    agent_id: int,
    user_id: int,
) -> List[Conversation]:
    _get_owned_agent(db, agent_id, user_id)
    stmt = (
        select(Conversation)
        .where(
            Conversation.agent_id == agent_id,
            Conversation.user_id == user_id,
        )
        .order_by(Conversation.updated_at.desc(), Conversation.id.desc())
    )
    return list(db.execute(stmt).scalars().all())


def get_conversation_detail(
    db: Session,
    conversation_id: int,
    user_id: int,
) -> Conversation:
    return _get_owned_conversation(db, conversation_id, user_id)


def delete_conversation(
    db: Session,
    conversation_id: int,
    user_id: int,
) -> None:
    conv = _get_owned_conversation(db, conversation_id, user_id)
    db.delete(conv)
    db.commit()


def list_agent_execution_history(
    db: Session,
    agent_id: int,
    user_id: int,
    limit: int = 50,
) -> List[AIExecutionLog]:
    _get_owned_agent(db, agent_id, user_id)
    stmt = (
        select(AIExecutionLog)
        .where(
            AIExecutionLog.agent_id == agent_id,
            AIExecutionLog.user_id == user_id,
        )
        .order_by(AIExecutionLog.created_at.desc(), AIExecutionLog.id.desc())
        .limit(limit)
    )
    return list(db.execute(stmt).scalars().all())


def execute_agent_chat(
    db: Session,
    agent_id: int,
    user_id: int,
    user_message_text: str,
    conversation_id: Optional[int] = None,
    temperature: Optional[float] = None,
    provider_service: Optional[LLMProviderService] = None,
    vector_store: Optional[ChromaMemoryStore] = None,
) -> ChatTurnResponse:
    """
    Execute an individual AI agent turn against the configured LLM provider,
    persisting conversation history and execution audit logs.
    """
    settings = get_settings()
    cleaned_input = screen_untrusted_input(user_message_text)
    if not cleaned_input:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail="Message cannot be empty or whitespace only",
        )
    if len(cleaned_input) > settings.llm_max_input_chars:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_CONTENT,
            detail=f"Message exceeds maximum input length ({settings.llm_max_input_chars} characters)",
        )

    agent: Agent = _get_owned_agent(db, agent_id, user_id)

    conversation: Optional[Conversation] = None
    prior_messages: List[Message] = []
    if conversation_id is not None:
        conversation = _get_owned_conversation(db, conversation_id, user_id)
        if conversation.agent_id != agent.id:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Conversation does not belong to the selected agent",
            )
        prior_messages = list(conversation.messages)

    llm_svc = provider_service or LLMProviderService(settings)
    allowed_tools = get_tools_for_role(agent.role)
    system_prompt = build_agent_system_prompt(
        agent,
        [tool.name for tool in allowed_tools],
    )

    context_messages, updated_summary = build_context_messages(
        system_prompt=system_prompt,
        history_rows=prior_messages,
        user_input=cleaned_input,
        window_size=settings.llm_context_window_messages,
        existing_summary=conversation.summary if conversation else None,
    )

    resolved_provider = agent.llm_provider or settings.llm_provider
    resolved_model = agent.llm_model or settings.default_llm_model
    start_time = time.perf_counter()

    try:
        chat_model, resolved_provider, resolved_model = llm_svc.get_chat_model(
            provider=agent.llm_provider,
            model=agent.llm_model,
            temperature=temperature,
        )
        result = execute_single_agent_graph(
            chat_model=chat_model,
            initial_messages=context_messages,
            allowed_tools=allowed_tools,
        )
    except Exception as exc:
        duration_ms = int((time.perf_counter() - start_time) * 1000)
        classified: LLMError = classify_provider_exception(exc, settings)
        err_log = AIExecutionLog(
            agent_id=agent.id,
            user_id=user_id,
            conversation_id=conversation.id if conversation else None,
            llm_provider=resolved_provider,
            model=resolved_model,
            status=classified.error_code,
            duration_ms=duration_ms,
            error_message=sanitize_error_message(str(classified), settings),
        )
        db.add(err_log)
        db.commit()
        raise HTTPException(
            status_code=classified.status_code,
            detail=str(classified),
        ) from exc

    duration_ms = int((time.perf_counter() - start_time) * 1000)
    response_text: str = sanitize_ai_output(result["response_text"])
    token_usage = result.get("token_usage")
    tool_calls = result.get("tool_calls") or None

    if conversation is None:
        title_snippet = cleaned_input[:72] + ("..." if len(cleaned_input) > 72 else "")
        conversation = Conversation(
            user_id=user_id,
            agent_id=agent.id,
            title=title_snippet,
            summary=updated_summary,
        )
        db.add(conversation)
        db.flush()
    else:
        conversation.summary = updated_summary
        conversation.updated_at = datetime.now(timezone.utc)

    user_msg = Message(
        conversation_id=conversation.id,
        sender="user",
        content=cleaned_input,
    )
    assistant_msg = Message(
        conversation_id=conversation.id,
        sender="assistant",
        content=response_text,
        tool_calls=tool_calls,
        token_usage=token_usage,
    )
    db.add_all([user_msg, assistant_msg])
    db.flush()

    exec_log = AIExecutionLog(
        agent_id=agent.id,
        user_id=user_id,
        conversation_id=conversation.id,
        llm_provider=resolved_provider,
        model=resolved_model,
        status="success",
        duration_ms=duration_ms,
        token_usage=token_usage,
        tool_calls=tool_calls,
    )
    db.add(exec_log)
    db.add(
        AgentActivityLog(
            agent_id=agent.id,
            action=f"Executed LLM chat turn via {resolved_provider}/{resolved_model} ({duration_ms}ms)",
            outcome="success",
        )
    )
    db.commit()
    db.refresh(conversation)
    db.refresh(user_msg)
    db.refresh(assistant_msg)
    db.refresh(exec_log)

    # Best-effort future-compatible ChromaDB persistence
    mem = vector_store or ChromaMemoryStore()
    mem.store_interaction(
        agent_id=agent.id,
        conversation_id=conversation.id,
        message_id=assistant_msg.id,
        text=f"User: {cleaned_input}\nAssistant: {response_text}",
    )

    return ChatTurnResponse(
        conversation_id=conversation.id,
        conversation_title=conversation.title,
        user_message=MessageRead.model_validate(user_msg),
        assistant_message=MessageRead.model_validate(assistant_msg),
        execution_log=ExecutionLogRead.model_validate(exec_log),
        provider_used=resolved_provider,
        model_used=resolved_model,
    )
