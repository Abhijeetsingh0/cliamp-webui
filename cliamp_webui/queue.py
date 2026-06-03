"""Thread-safe in-memory play queue.

The queue mirrors what the web UI shows; the actual playback queue lives inside
cliamp itself. Access is guarded by a lock because HTTP handlers run in
multiple threads.
"""
from __future__ import annotations

import threading
from typing import Any, Dict, List


class Queue:
    """A simple, monotonically-numbered list of queued items."""

    def __init__(self) -> None:
        self._items: List[Dict[str, Any]] = []
        self._counter = 0
        self._lock = threading.Lock()

    def add(self, label: str, path: str, source: str = "local") -> Dict[str, Any]:
        with self._lock:
            self._counter += 1
            item = {"id": self._counter, "label": label, "path": path, "source": source}
            self._items.append(item)
            return item

    def remove(self, item_id: int) -> bool:
        with self._lock:
            before = len(self._items)
            self._items = [i for i in self._items if i["id"] != item_id]
            return len(self._items) < before

    def clear(self) -> None:
        with self._lock:
            self._items = []

    def items(self) -> List[Dict[str, Any]]:
        with self._lock:
            return list(self._items)
