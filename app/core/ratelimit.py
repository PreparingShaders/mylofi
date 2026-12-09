"""Tiny in-process fixed-window rate limiter for auth endpoints.

The project runs as a single uvicorn process (no Redis/ARQ), so keeping the
counters in memory is enough to stop the cheap attacks: password guessing,
six-digit code brute force, and email bombing. The counters are deliberately
not persisted: a restart clears them, which is acceptable for a pet project
and far better than having no limit at all.

Keys are plain strings chosen by the caller, e.g. ``login:ip:1.2.3.4`` or
``code:register:user@example.com``. A window starts on the first hit and
expires as a whole, so a caller can never exceed ``limit`` attempts inside
``window_seconds``.
"""

from __future__ import annotations

import time
from dataclasses import dataclass
from typing import Dict

# Large enough for normal traffic, small enough that an attacker cannot grow
# the dict without bound. When it is exceeded the oldest windows are dropped.
_MAX_KEYS = 10_000


@dataclass
class _Window:
    started: float
    count: int


_windows: Dict[str, _Window] = {}


def _prune(now: float) -> None:
    if len(_windows) <= _MAX_KEYS:
        return
    # Sweep windows that are safely older than any window the callers use.
    stale = [key for key, window in _windows.items() if now - window.started > 3600]
    for key in stale:
        _windows.pop(key, None)
    if len(_windows) > _MAX_KEYS:
        # Drop only the oldest windows needed to get back under the cap. A
        # full clear would let an attacker flush an active login bucket by
        # flooding the limiter with randomly keyed requests.
        overflow = len(_windows) - _MAX_KEYS
        oldest = sorted(_windows.items(), key=lambda item: item[1].started)[:overflow]
        for key, _ in oldest:
            _windows.pop(key, None)


def hit(key: str, limit: int, window_seconds: int) -> tuple[bool, int]:
    """Record one attempt against ``key``.

    Returns ``(allowed, retry_after_seconds)``. ``retry_after`` is 0 when the
    attempt was allowed, otherwise the number of seconds until the window
    resets.
    """
    now = time.monotonic()
    _prune(now)
    current = _windows.get(key)
    if current is None or now - current.started >= window_seconds:
        _windows[key] = _Window(started=now, count=1)
        return True, 0
    if current.count >= limit:
        return False, max(1, int(window_seconds - (now - current.started)))
    current.count += 1
    return True, 0


def reset(key: str) -> None:
    """Forget one key, e.g. after a successful login or code verification."""
    _windows.pop(key, None)


def clear() -> None:
    """Drop every window. Used by tests and by administrative resets."""
    _windows.clear()
