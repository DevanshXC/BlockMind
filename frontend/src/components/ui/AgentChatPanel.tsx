import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import ReactMarkdown from "react-markdown";
import {
  AlertTriangle,
  Bot,
  Loader2,
  MessageSquarePlus,
  Send,
  Trash2,
  User,
  Wrench,
} from "lucide-react";
import { useToast } from "../../context/ToastContext";
import {
  ApiError,
  chatWithAgentApi,
  continueConversationApi,
  deleteConversationApi,
  fetchAgentConversationsApi,
  fetchConversationDetailApi,
  fetchLLMStatusApi,
} from "../../services/api";
import type {
  Agent,
  ChatMessage,
  ConversationSummary,
  LLMProviderStatus,
} from "../../types/blockmind";
import { StatusBadge } from "./StatusBadge";

interface AgentChatPanelProps {
  agent: Agent;
  onExecutionComplete: () => Promise<void> | void;
}

export function AgentChatPanel({
  agent,
  onExecutionComplete,
}: AgentChatPanelProps) {
  const { showToast } = useToast();
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [activeConvId, setActiveConvId] = useState<number | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [llmStatus, setLlmStatus] = useState<LLMProviderStatus | null>(null);
  const [loadingConvs, setLoadingConvs] = useState(true);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [sending, setSending] = useState(false);
  const [input, setInput] = useState("");
  const [chatError, setChatError] = useState<string | null>(null);

  const bottomRef = useRef<HTMLDivElement>(null);

  const loadConversations = useCallback(async () => {
    setLoadingConvs(true);
    try {
      const [convList, statusInfo] = await Promise.all([
        fetchAgentConversationsApi(agent.id),
        fetchLLMStatusApi(),
      ]);
      setConversations(convList);
      setLlmStatus(statusInfo);
    } catch {
      // Handled gracefully in UI
    } finally {
      setLoadingConvs(false);
    }
  }, [agent.id]);

  useEffect(() => {
    void loadConversations();
  }, [loadConversations]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, sending]);

  const selectConversation = async (convId: number) => {
    setActiveConvId(convId);
    setChatError(null);
    setLoadingMessages(true);
    try {
      const detail = await fetchConversationDetailApi(convId);
      setMessages(detail.messages);
    } catch (err) {
      setChatError(
        err instanceof Error ? err.message : "Failed to load conversation"
      );
    } finally {
      setLoadingMessages(false);
    }
  };

  const handleNewConversation = () => {
    setActiveConvId(null);
    setMessages([]);
    setChatError(null);
  };

  const handleDeleteConversation = async (convId: number) => {
    try {
      await deleteConversationApi(convId);
      if (activeConvId === convId) {
        setActiveConvId(null);
        setMessages([]);
      }
      setConversations((prev) => prev.filter((c) => c.id !== convId));
      showToast("Conversation deleted", undefined, "info");
    } catch (err) {
      showToast(
        "Delete failed",
        err instanceof Error ? err.message : "Unable to delete conversation",
        "error"
      );
    }
  };

  const handleSend = async (e?: FormEvent) => {
    if (e) e.preventDefault();
    const trimmed = input.trim();
    if (!trimmed || sending) return;

    setChatError(null);
    setSending(true);
    try {
      const res = activeConvId
        ? await continueConversationApi(activeConvId, trimmed)
        : await chatWithAgentApi(agent.id, trimmed, null);

      setInput("");
      setActiveConvId(res.conversation_id);
      setMessages((prev) => [...prev, res.user_message, res.assistant_message]);
      await loadConversations();
      await onExecutionComplete();
    } catch (err) {
      const msg =
        err instanceof ApiError || err instanceof Error
          ? err.message
          : "LLM execution failed";
      setChatError(msg);
      showToast("Agent execution failed", msg, "error");
      await onExecutionComplete();
    } finally {
      setSending(false);
    }
  };

  const providerReady = llmStatus
    ? agent.llmProvider === "gemini"
      ? llmStatus.gemini_configured
      : llmStatus.openai_configured
    : true;

  return (
    <section className="glass-card overflow-hidden rounded-2xl">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/80 px-5 py-4">
        <div className="flex items-center gap-2.5">
          <Bot className="h-5 w-5 text-electric-400" />
          <div>
            <h2 className="text-sm font-semibold text-white">
              Agent Chat Workspace
            </h2>
            <p className="text-[11px] text-slate-400">
              Provider:{" "}
              <span className="font-mono uppercase text-electric-400">
                {agent.llmProvider}
              </span>{" "}
              · Model:{" "}
              <span className="font-mono text-slate-200">{agent.llmModel}</span>
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <StatusBadge
            label={providerReady ? "Provider Key Ready" : "API Key Not Set"}
            tone={providerReady ? "emerald" : "amber"}
            dot
          />
          <button
            type="button"
            onClick={handleNewConversation}
            className="btn-secondary py-1.5 text-xs"
          >
            <MessageSquarePlus className="h-3.5 w-3.5 text-electric-400" />
            New Chat
          </button>
        </div>
      </div>

      {!providerReady && (
        <div className="flex items-start gap-2.5 border-b border-amber-500/20 bg-amber-500/10 px-5 py-2.5 text-xs text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
          <p>
            No{" "}
            <code className="font-mono">
              {agent.llmProvider === "gemini"
                ? "GEMINI_API_KEY"
                : "OPENAI_API_KEY"}
            </code>{" "}
            is configured in <code className="font-mono">.env</code>. Sending a
            message will return a real configuration error and log the failed
            attempt instead of faking an AI reply.
          </p>
        </div>
      )}

      <div className="grid min-h-[460px] lg:grid-cols-4">
        {/* Conversation History Sidebar */}
        <aside className="border-b border-slate-800/80 bg-navy-950/50 p-3.5 lg:border-b-0 lg:border-r">
          <p className="mb-2.5 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
            Conversations ({conversations.length})
          </p>

          {loadingConvs ? (
            <p className="text-xs text-slate-500">Loading threads...</p>
          ) : conversations.length === 0 ? (
            <p className="text-xs text-slate-500">
              No saved conversations yet. Send a message to begin.
            </p>
          ) : (
            <div className="max-h-96 space-y-1.5 overflow-y-auto pr-1">
              {conversations.map((conv) => (
                <div
                  key={conv.id}
                  className={`group flex items-center justify-between gap-2 rounded-xl border px-3 py-2 text-xs transition ${
                    activeConvId === conv.id
                      ? "border-electric-400/40 bg-electric-500/15 text-white"
                      : "border-transparent bg-navy-900/50 text-slate-300 hover:bg-white/5"
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => void selectConversation(conv.id)}
                    className="min-w-0 flex-1 text-left"
                  >
                    <p className="truncate font-medium">{conv.title}</p>
                    <p className="text-[10px] text-slate-500">
                      {new Date(conv.updated_at).toLocaleDateString()}
                    </p>
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleDeleteConversation(conv.id)}
                    aria-label="Delete conversation"
                    className="rounded p-1 text-slate-500 opacity-70 hover:bg-rose-500/20 hover:text-rose-300 group-hover:opacity-100"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </aside>

        {/* Chat Transcript + Composer */}
        <div className="flex flex-col justify-between lg:col-span-3">
          <div className="max-h-[420px] flex-1 space-y-4 overflow-y-auto p-5">
            {loadingMessages ? (
              <div className="flex items-center gap-2 text-xs text-slate-400">
                <Loader2 className="h-4 w-4 animate-spin text-electric-400" />
                Loading messages...
              </div>
            ) : messages.length === 0 ? (
              <div className="flex h-full min-h-[260px] flex-col items-center justify-center text-center">
                <Bot className="h-8 w-8 text-electric-400/70" />
                <p className="mt-3 text-sm font-medium text-slate-200">
                  Start a conversation with {agent.name}
                </p>
                <p className="mt-1 max-w-md text-xs text-slate-400">
                  {agent.name} operates as a {agent.role} Agent with bounded
                  conversation memory and controlled role tools.
                </p>
              </div>
            ) : (
              messages.map((msg) => {
                const isUser = msg.sender === "user";
                return (
                  <div
                    key={msg.id}
                    className={`flex gap-3 ${
                      isUser ? "justify-end" : "justify-start"
                    }`}
                  >
                    {!isUser && (
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-electric-400/30 bg-electric-500/10 text-electric-400">
                        <Bot className="h-4 w-4" />
                      </div>
                    )}

                    <div
                      className={`max-w-[85%] rounded-2xl border px-4 py-3 text-xs leading-relaxed ${
                        isUser
                          ? "border-electric-400/30 bg-electric-500/15 text-slate-100"
                          : "border-slate-700/60 bg-navy-950/80 text-slate-200"
                      }`}
                    >
                      {isUser ? (
                        <p className="whitespace-pre-wrap">{msg.content}</p>
                      ) : (
                        <div className="prose prose-invert prose-xs max-w-none prose-pre:overflow-x-auto prose-pre:rounded-xl prose-pre:border prose-pre:border-slate-700/60 prose-pre:bg-obsidian prose-pre:p-3 prose-code:text-electric-400">
                          <ReactMarkdown>{msg.content}</ReactMarkdown>
                        </div>
                      )}

                      {msg.tool_calls && msg.tool_calls.length > 0 && (
                        <div className="mt-2.5 flex flex-wrap gap-1.5 border-t border-slate-800 pt-2">
                          {msg.tool_calls.map((tc, idx) => (
                            <span
                              key={idx}
                              className="inline-flex items-center gap-1 rounded-md border border-violetglow-400/30 bg-violetglow-500/10 px-2 py-0.5 font-mono text-[10px] text-violetglow-400"
                            >
                              <Wrench className="h-2.5 w-2.5" />
                              {tc.tool} ({tc.status})
                            </span>
                          ))}
                        </div>
                      )}

                      <div className="mt-2 flex items-center justify-between gap-3 text-[10px] text-slate-500">
                        <span>
                          {new Date(msg.created_at).toLocaleTimeString([], {
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </span>
                        {msg.token_usage?.total_tokens && (
                          <span className="font-mono">
                            {msg.token_usage.total_tokens} tokens
                          </span>
                        )}
                      </div>
                    </div>

                    {isUser && (
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-slate-700 bg-navy-900 text-slate-300">
                        <User className="h-4 w-4" />
                      </div>
                    )}
                  </div>
                );
              })
            )}

            {sending && (
              <div className="flex items-center gap-3">
                <div className="flex h-8 w-8 items-center justify-center rounded-xl border border-electric-400/30 bg-electric-500/10 text-electric-400">
                  <Loader2 className="h-4 w-4 animate-spin" />
                </div>
                <div className="rounded-2xl border border-slate-800 bg-navy-950/70 px-4 py-2.5 text-xs text-slate-400">
                  {agent.name} is reasoning...
                </div>
              </div>
            )}
            <div ref={bottomRef} />
          </div>

          {/* Error & Input Area */}
          <div className="border-t border-slate-800/80 p-4">
            {chatError && (
              <div className="mb-3 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-200">
                {chatError}
              </div>
            )}

            <form
              onSubmit={(e) => void handleSend(e)}
              className="flex items-end gap-2.5"
            >
              <div className="flex-1">
                <textarea
                  rows={2}
                  maxLength={4000}
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      void handleSend();
                    }
                  }}
                  placeholder={`Message ${agent.name} (${agent.role})... Press Enter to send`}
                  className="input-field resize-none text-xs"
                />
              </div>
              <button
                type="submit"
                disabled={sending || !input.trim()}
                className="btn-primary h-10 shrink-0 px-4 text-xs"
              >
                {sending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Send className="h-4 w-4" />
                )}
                Send
              </button>
            </form>
          </div>
        </div>
      </div>
    </section>
  );
}
