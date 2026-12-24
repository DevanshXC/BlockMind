from datetime import datetime
from typing import Any, Dict, List, Optional
from pydantic import BaseModel, ConfigDict, Field


class ChatMessageRequest(BaseModel):
    message: str = Field(..., min_length=1, max_length=4000)
    conversation_id: Optional[int] = Field(default=None, gt=0)
    temperature: Optional[float] = Field(default=None, ge=0.0, le=1.0)


class ContinueConversationRequest(BaseModel):
    message: str = Field(..., min_length=1, max_length=4000)
    temperature: Optional[float] = Field(default=None, ge=0.0, le=1.0)


class MessageRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    conversation_id: int
    sender: str
    content: str
    tool_calls: Optional[List[Dict[str, Any]]] = None
    token_usage: Optional[Dict[str, Any]] = None
    created_at: datetime


class ConversationSummary(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    user_id: int
    agent_id: int
    title: str
    summary: Optional[str] = None
    created_at: datetime
    updated_at: datetime


class ConversationDetail(ConversationSummary):
    messages: List[MessageRead]


class ExecutionLogRead(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    agent_id: int
    user_id: int
    conversation_id: Optional[int]
    llm_provider: str
    model: str
    status: str
    duration_ms: int
    token_usage: Optional[Dict[str, Any]] = None
    tool_calls: Optional[List[Dict[str, Any]]] = None
    error_message: Optional[str] = None
    created_at: datetime


class ChatTurnResponse(BaseModel):
    conversation_id: int
    conversation_title: str
    user_message: MessageRead
    assistant_message: MessageRead
    execution_log: ExecutionLogRead
    provider_used: str
    model_used: str


class LLMProviderStatusResponse(BaseModel):
    default_provider: str
    default_model: str
    gemini_configured: bool
    openai_configured: bool
    temperature: float
    max_tokens: int
    timeout_seconds: int
    context_window_messages: int
