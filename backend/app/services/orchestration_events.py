import asyncio
from collections import defaultdict
import threading
from typing import Any, Dict, List, Set


class OrchestrationEventBus:
    """
    Thread-safe + asyncio bridge allowing synchronous/threaded LangGraph nodes
    to push real-time JSON events to WebSocket subscribers.
    """

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._subscribers: Dict[int, Set[tuple[asyncio.AbstractEventLoop, asyncio.Queue]]] = defaultdict(set)

    def subscribe(self, execution_id: int) -> tuple[asyncio.AbstractEventLoop, asyncio.Queue]:
        loop = asyncio.get_running_loop()
        queue: asyncio.Queue = asyncio.Queue(maxsize=200)
        with self._lock:
            self._subscribers[execution_id].add((loop, queue))
        return loop, queue

    def unsubscribe(
        self,
        execution_id: int,
        entry: tuple[asyncio.AbstractEventLoop, asyncio.Queue],
    ) -> None:
        with self._lock:
            subs = self._subscribers.get(execution_id)
            if subs:
                subs.discard(entry)
                if not subs:
                    self._subscribers.pop(execution_id, None)

    def publish(self, execution_id: int, event_type: str, data: Dict[str, Any]) -> None:
        payload = {"event": event_type, "execution_id": execution_id, "data": data}
        with self._lock:
            targets: List[tuple[asyncio.AbstractEventLoop, asyncio.Queue]] = list(
                self._subscribers.get(execution_id, set())
            )
        for loop, queue in targets:
            if loop.is_closed():
                continue
            try:
                loop.call_soon_threadsafe(self._enqueue_nowait, queue, payload)
            except RuntimeError:
                pass

    @staticmethod
    def _enqueue_nowait(queue: asyncio.Queue, payload: Dict[str, Any]) -> None:
        if queue.full():
            try:
                queue.get_nowait()
            except asyncio.QueueEmpty:
                pass
        try:
            queue.put_nowait(payload)
        except asyncio.QueueFull:
            pass


event_bus = OrchestrationEventBus()
