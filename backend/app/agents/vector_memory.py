from pathlib import Path
from threading import Lock
from typing import Dict, List, Optional

import chromadb

from app.core.config import BACKEND_DIR, get_settings

_CLIENT_CACHE: Dict[str, chromadb.ClientAPI] = {}
_CACHE_LOCK = Lock()


class ChromaMemoryStore:
    """
    Future-compatible vector storage wrapper built on ChromaDB.
    Persists agent interaction snippets locally without blocking chat execution if unavailable.
    """

    def __init__(self, persist_dir: Optional[str] = None) -> None:
        settings = get_settings()
        raw_dir = Path(persist_dir or settings.chroma_persist_dir)
        if not raw_dir.is_absolute():
            raw_dir = (BACKEND_DIR / raw_dir).resolve()
        raw_dir.mkdir(parents=True, exist_ok=True)
        self.persist_dir = str(raw_dir)
        self._client: Optional[chromadb.ClientAPI] = None

    def _get_client(self) -> chromadb.ClientAPI:
        if self._client is None:
            with _CACHE_LOCK:
                if self.persist_dir not in _CLIENT_CACHE:
                    _CLIENT_CACHE[self.persist_dir] = chromadb.PersistentClient(
                        path=self.persist_dir
                    )
                self._client = _CLIENT_CACHE[self.persist_dir]
        return self._client

    def store_interaction(
        self,
        agent_id: int,
        conversation_id: int,
        message_id: int,
        text: str,
    ) -> bool:
        """Persist a text snippet in the agent's local ChromaDB collection."""
        if not text.strip():
            return False
        try:
            client = self._get_client()
            collection = client.get_or_create_collection(name=f"agent_{agent_id}_memory")
            collection.upsert(
                ids=[f"conv_{conversation_id}_msg_{message_id}"],
                documents=[text[:2000]],
                metadatas=[
                    {
                        "agent_id": agent_id,
                        "conversation_id": conversation_id,
                        "message_id": message_id,
                    }
                ],
            )
            return True
        except Exception:
            return False

    def query_relevant(self, agent_id: int, query_text: str, n_results: int = 3) -> List[str]:
        """Retrieve relevant stored snippets for future semantic memory expansion."""
        if not query_text.strip():
            return []
        try:
            client = self._get_client()
            collection = client.get_or_create_collection(name=f"agent_{agent_id}_memory")
            if collection.count() == 0:
                return []
            res = collection.query(query_texts=[query_text[:500]], n_results=min(n_results, collection.count()))
            docs = res.get("documents") or [[]]
            return [str(doc) for doc in docs[0] if doc]
        except Exception:
            return []

    def store_shared_finding(
        self,
        execution_id: int,
        subtask_key: str,
        agent_id: int,
        content: str,
    ) -> bool:
        """
        Persist task-specific shared context in a dedicated execution collection,
        strictly isolated from private per-agent conversation memory.
        """
        if not content.strip():
            return False
        try:
            client = self._get_client()
            collection = client.get_or_create_collection(
                name=f"execution_{execution_id}_shared"
            )
            collection.upsert(
                ids=[f"exec_{execution_id}_{subtask_key}"],
                documents=[content[:2500]],
                metadatas=[
                    {
                        "execution_id": execution_id,
                        "subtask_key": subtask_key,
                        "agent_id": agent_id,
                    }
                ],
            )
            return True
        except Exception:
            return False

    def query_shared_context(
        self,
        execution_id: int,
        query_text: str,
        n_results: int = 4,
    ) -> List[str]:
        """Retrieve shared findings scoped strictly to a single execution."""
        if not query_text.strip():
            return []
        try:
            client = self._get_client()
            collection = client.get_or_create_collection(
                name=f"execution_{execution_id}_shared"
            )
            if collection.count() == 0:
                return []
            res = collection.query(
                query_texts=[query_text[:500]],
                n_results=min(n_results, collection.count()),
            )
            docs = res.get("documents") or [[]]
            return [str(doc) for doc in docs[0] if doc]
        except Exception:
            return []
