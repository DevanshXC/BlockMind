from typing import List

from fastapi import APIRouter, Depends, Query, Response, status
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.dependencies import get_current_user
from app.core.rate_limit import rate_limit_dependency
from app.db.session import get_db
from app.models.user import User
from app.schemas.chat import (
    ChatMessageRequest,
    ChatTurnResponse,
    ContinueConversationRequest,
    ConversationDetail,
    ConversationSummary,
    ExecutionLogRead,
    LLMProviderStatusResponse,
)
from app.services import chat_service

router = APIRouter(prefix="/api", tags=["AI Agent Execution & Chat"])


@router.get(
    "/llm/status",
    response_model=LLMProviderStatusResponse,
    summary="Check LLM provider configuration status (never exposes secrets)",
)
def get_llm_status(_: User = Depends(get_current_user)) -> LLMProviderStatusResponse:
    settings = get_settings()
    return LLMProviderStatusResponse(
        default_provider=settings.llm_provider,
        default_model=settings.default_llm_model,
        gemini_configured=bool((settings.gemini_api_key or "").strip()),
        openai_configured=bool((settings.openai_api_key or "").strip()),
        temperature=settings.llm_temperature,
        max_tokens=settings.llm_max_tokens,
        timeout_seconds=settings.llm_timeout_seconds,
        context_window_messages=settings.llm_context_window_messages,
    )


@router.post(
    "/agents/{agent_id}/chat",
    response_model=ChatTurnResponse,
    summary="Send a message to an AI agent and persist conversation",
    dependencies=[Depends(rate_limit_dependency("agent_chat", max_requests=60, window_seconds=60))],
)
def chat_with_agent(
    agent_id: int,
    payload: ChatMessageRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> ChatTurnResponse:
    return chat_service.execute_agent_chat(
        db=db,
        agent_id=agent_id,
        user_id=current_user.id,
        user_message_text=payload.message,
        conversation_id=payload.conversation_id,
        temperature=payload.temperature,
    )


@router.get(
    "/agents/{agent_id}/conversations",
    response_model=List[ConversationSummary],
    summary="List conversations for an owned AI agent",
)
def list_agent_conversations(
    agent_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> List[ConversationSummary]:
    convs = chat_service.list_agent_conversations(db, agent_id, current_user.id)
    return [ConversationSummary.model_validate(c) for c in convs]


@router.get(
    "/conversations/{conversation_id}",
    response_model=ConversationDetail,
    summary="Retrieve conversation details and messages",
)
def get_conversation_detail(
    conversation_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> ConversationDetail:
    conv = chat_service.get_conversation_detail(db, conversation_id, current_user.id)
    return ConversationDetail.model_validate(conv)


@router.post(
    "/conversations/{conversation_id}/messages",
    response_model=ChatTurnResponse,
    summary="Continue an existing agent conversation",
)
def continue_conversation(
    conversation_id: int,
    payload: ContinueConversationRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> ChatTurnResponse:
    conv = chat_service.get_conversation_detail(db, conversation_id, current_user.id)
    return chat_service.execute_agent_chat(
        db=db,
        agent_id=conv.agent_id,
        user_id=current_user.id,
        user_message_text=payload.message,
        conversation_id=conv.id,
        temperature=payload.temperature,
    )


@router.delete(
    "/conversations/{conversation_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Delete an owned conversation",
)
def delete_conversation(
    conversation_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> Response:
    chat_service.delete_conversation(db, conversation_id, current_user.id)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.get(
    "/agents/{agent_id}/execution-history",
    response_model=List[ExecutionLogRead],
    summary="Retrieve AI execution history for an owned agent",
)
def get_agent_execution_history(
    agent_id: int,
    limit: int = Query(default=50, ge=1, le=200),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user),
) -> List[ExecutionLogRead]:
    logs = chat_service.list_agent_execution_history(
        db, agent_id, current_user.id, limit=limit
    )
    return [ExecutionLogRead.model_validate(entry) for entry in logs]
