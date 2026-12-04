from __future__ import annotations

from collections import defaultdict, deque


class RateLimiter:
    """Sliding-window counters kept in memory. They reset on redeploy and when the service sleeps,
    which is fine for brakes on bursts; the limits that must hold for good live in the bucket."""

    def __init__(self) -> None:
        self._hits: dict[str, deque[float]] = defaultdict(deque)

    def _prune(self, key: str, now: float, window: float) -> deque[float]:
        hits = self._hits[key]
        while hits and hits[0] <= now - window:
            hits.popleft()
        return hits

    def count(self, key: str, now: float, window: float) -> int:
        return len(self._prune(key, now, window))

    def record(self, key: str, now: float) -> None:
        self._hits[key].append(now)

    def allow(self, key: str, now: float, window: float, limit: int) -> bool:
        """Records the hit and returns True if it stays within the limit."""
        if self.count(key, now, window) >= limit:
            return False
        self.record(key, now)
        return True

    def forget_older_than(self, now: float, window: float) -> None:
        for key in list(self._hits):
            if not self._prune(key, now, window):
                del self._hits[key]
