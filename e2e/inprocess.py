"""The real Dárečky app in this process, with in-memory storage and a clock the script moves.

The compatibility generator and test need both: they read or set exactly what the server stores,
and they move time (unlock, expiry) without waiting.
"""

from __future__ import annotations

import socket
import sys
import threading
import time
from collections.abc import Iterator
from contextlib import contextmanager
from dataclasses import dataclass, replace
from datetime import datetime, timedelta
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DIST = ROOT / "web" / "dist"
sys.path.insert(0, str(ROOT / "server"))

import uvicorn  # noqa: E402

from rozbal.app import create_app  # noqa: E402
from rozbal.config import Settings  # noqa: E402
from rozbal.storage import MemoryStorage  # noqa: E402

# What belongs to gifts; stats/ holds only daily totals and is left out.
GIFT_PREFIXES = ("gifts/", "expiry/")


@dataclass
class Clock:
    now: datetime

    def __call__(self) -> datetime:
        return self.now

    def advance(self, **kwargs: float) -> None:
        self.now += timedelta(**kwargs)


def _free_port() -> int:
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return int(s.getsockname()[1])


@contextmanager
def serve(storage: MemoryStorage, clock: Clock) -> Iterator[str]:
    """Runs the app on a free local port and yields its base URL."""
    if not (DIST / "index.html").exists():
        raise SystemExit("Build the pages first: cd web && npx vite build")
    settings = replace(Settings.from_env({}), static_dir=str(DIST))
    app = create_app(settings, storage, clock)
    port = _free_port()
    server = uvicorn.Server(uvicorn.Config(app, host="127.0.0.1", port=port, log_level="warning", access_log=False))
    thread = threading.Thread(target=server.run, daemon=True)
    thread.start()
    deadline = time.monotonic() + 15
    while not server.started:
        if time.monotonic() > deadline:
            raise RuntimeError("server did not start")
        time.sleep(0.05)
    try:
        yield f"http://127.0.0.1:{port}"
    finally:
        server.should_exit = True
        thread.join(10)


def dump(storage: MemoryStorage) -> dict[str, bytes]:
    objects: dict[str, bytes] = {}
    for prefix in GIFT_PREFIXES:
        for key, _ in storage.scan(prefix):
            data = storage.get(key)
            assert data is not None
            objects[key] = data
    return objects


def load(objects: dict[str, bytes]) -> MemoryStorage:
    storage = MemoryStorage()
    for key, data in objects.items():
        storage.put(key, data)
    return storage


def read_bucket(folder: Path) -> dict[str, bytes]:
    return {path.relative_to(folder).as_posix(): path.read_bytes() for path in folder.rglob("*") if path.is_file()}


def write_bucket(folder: Path, objects: dict[str, bytes]) -> None:
    for key, data in objects.items():
        path = folder / key
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
