from __future__ import annotations

import hashlib
import json
import secrets
from collections.abc import Iterator
from dataclasses import dataclass, field
from datetime import UTC, datetime, timedelta
from typing import Any

import pytest
from fastapi.testclient import TestClient

from rozbal.app import create_app
from rozbal.config import Settings
from rozbal.ids import b64u_encode
from rozbal.storage import MemoryStorage, Storage


@dataclass
class FakeClock:
    now: datetime = field(default_factory=lambda: datetime(2026, 12, 4, 12, 0, tzinfo=UTC))

    def __call__(self) -> datetime:
        return self.now

    def advance(self, **kwargs: float) -> None:
        self.now += timedelta(**kwargs)


@dataclass
class Gift:
    gift_id: str
    delete_token: str
    proof: bytes

    @property
    def proof_b64(self) -> str:
        return b64u_encode(self.proof)


class Harness:
    def __init__(self, settings: Settings, storage: Storage, clock: FakeClock) -> None:
        self.settings = settings
        self.storage = storage
        self.clock = clock
        self.app = create_app(settings, storage, clock)
        self.client = TestClient(self.app)

    def create(
        self,
        *,
        unlock_at: datetime | None = None,
        files: list[bytes] | None = None,
        has_password: bool = False,
        headers: dict[str, str] | None = None,
        expect: int = 201,
    ) -> Gift | Any:
        proof = secrets.token_bytes(32)
        meta = {
            "v": 1,
            "unlockAt": unlock_at.isoformat() if unlock_at else None,
            "hasPassword": has_password,
            "salt": b64u_encode(secrets.token_bytes(16)),
            "proofHash": b64u_encode(hashlib.sha256(proof).digest()),
        }
        upload = [("envelope", ("envelope.bin", b"E" * 64)), ("manifest", ("manifest.bin", b"M" * 128))]
        for i, data in enumerate([b"F" * 100] if files is None else files):
            upload.append(("files", (f"file-{i}.bin", data)))
        response = self.client.post(
            "/api/gifts", data={"meta": json.dumps(meta)}, files=upload, headers=headers
        )
        assert response.status_code == expect, response.text
        if expect != 201:
            return response
        body = response.json()
        return Gift(body["giftId"], body["deleteToken"], proof)

    def unwrap(self, gift: Gift, proof: str | None = None, headers: dict[str, str] | None = None) -> Any:
        return self.client.post(
            f"/api/gifts/{gift.gift_id}/unwrap", json={"proof": proof or gift.proof_b64}, headers=headers
        )


@pytest.fixture
def clock() -> FakeClock:
    return FakeClock()


@pytest.fixture
def make(clock: FakeClock) -> Iterator[Any]:
    def build(storage: Storage | None = None, **overrides: Any) -> Harness:
        return Harness(Settings(**overrides), storage or MemoryStorage(), clock)

    yield build


@pytest.fixture
def h(make: Any) -> Harness:
    harness: Harness = make()
    return harness
