"""Gifts made by earlier versions must keep working (see compat/README.md).

Each set under compat/ holds the exact objects an earlier server stored for real gifts, plus their
links, unwrap proofs and delete tokens. Here today's server gets those objects and must serve them:
read the old meta.json, accept the old proof, count old unwrap records, honour old tokens, delete
with the old delete link and clean up by the old expiry markers.
"""

from __future__ import annotations

import asyncio
import json
from datetime import datetime, timedelta
from pathlib import Path
from typing import Any

import pytest

from rozbal.config import Settings
from rozbal.ids import b64u_encode
from rozbal.storage import MemoryStorage

from .conftest import FakeClock, Harness

COMPAT = Path(__file__).resolve().parents[2] / "compat"
SETS = sorted(path.parent for path in COMPAT.glob("*/gifts.json"))


def bucket(set_dir: Path) -> dict[str, bytes]:
    root = set_dir / "bucket"
    return {
        path.relative_to(root).as_posix(): path.read_bytes() for path in root.rglob("*") if path.is_file()
    }


def gifts(set_dir: Path) -> list[dict[str, Any]]:
    return list(json.loads((set_dir / "gifts.json").read_text())["gifts"])


def harness(objects: dict[str, bytes], now: datetime) -> Harness:
    storage = MemoryStorage()
    for key, data in objects.items():
        storage.put(key, data)
    return Harness(Settings(), storage, FakeClock(now))


def bearer(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


def unwrap(h: Harness, gift_id: str, proof: str) -> Any:
    return h.client.post(f"/api/gifts/{gift_id}/unwrap", json={"proof": proof})


CASES = [pytest.param(s, g, id=f"{s.name}/{g['case']}") for s in SETS for g in gifts(s)]


def test_there_are_frozen_gifts() -> None:
    assert CASES, "compat/ has no frozen gifts"


@pytest.mark.parametrize(("set_dir", "gift"), CASES)
def test_old_gift_still_works(set_dir: Path, gift: dict[str, Any]) -> None:
    objects = bucket(set_dir)
    gift_id = gift["giftId"]
    stored = {
        key.removeprefix(f"gifts/{gift_id}/"): data for key, data in objects.items() if f"/{gift_id}/" in key
    }
    h = harness(objects, datetime.fromisoformat(gift["createdAt"]) + timedelta(minutes=1))
    unwrapped_before = 1 if gift["openedBefore"] else 0

    info = h.client.get(f"/api/gifts/{gift_id}")
    assert info.status_code == 200
    body = info.json()
    assert body["hasPassword"] is bool(gift["password"])
    assert body["unlockAt"] == gift["unlockAt"]
    assert body["expiresAt"] == gift["expiresAt"]
    assert body["fileCount"] == len(gift["expect"]["files"])
    assert body["unwrapsUsed"] == unwrapped_before
    assert body["envelope"] == b64u_encode(stored["envelope.bin"])

    if gift["unlockAt"]:
        assert unwrap(h, gift_id, gift["proof"]).status_code == 423
        h.clock.now = datetime.fromisoformat(gift["unlockAt"]) + timedelta(minutes=1)

    assert unwrap(h, gift_id, b64u_encode(b"\x00" * 32)).status_code == 403
    unwrapped = unwrap(h, gift_id, gift["proof"])
    assert unwrapped.status_code == 201, unwrapped.text
    token = unwrapped.json()["unwrapToken"]
    assert h.client.get(f"/api/gifts/{gift_id}").json()["unwrapsUsed"] == unwrapped_before + 1

    manifest = h.client.get(f"/api/gifts/{gift_id}/manifest", headers=bearer(token))
    assert manifest.status_code == 200
    assert manifest.content == stored["manifest.bin"]
    for index in range(len(gift["expect"]["files"])):
        file = h.client.get(f"/api/gifts/{gift_id}/files/{index}", headers=bearer(token))
        assert file.status_code == 200
        assert file.content == stored[f"file-{index}.bin"]

    if gift["openedBefore"]:
        # A browser that unwrapped under the old version keeps its token, and its downloads keep counting.
        old = gift["openedBefore"]
        file = h.client.get(f"/api/gifts/{gift_id}/files/0", headers=bearer(old["unwrapToken"]))
        assert file.status_code == 200
        old_key = next(k for k in objects if k.startswith(f"gifts/{gift_id}/unwraps/"))
        record = json.loads(h.storage.get(old_key) or b"{}")
        assert record["fetches"]["0"] == old["downloads"]["0"] + 1

    delete_token = gift["deleteLink"].split("#")[1].split(".")[1]
    assert h.client.delete(f"/api/gifts/{gift_id}", headers=bearer("wrong")).status_code == 403
    assert h.client.delete(f"/api/gifts/{gift_id}", headers=bearer(delete_token)).status_code == 204
    assert h.client.get(f"/api/gifts/{gift_id}").status_code in (404, 410)
    assert [key for key, _ in h.storage.scan("") if gift_id in key] == []


@pytest.mark.parametrize("set_dir", SETS, ids=[s.name for s in SETS])
def test_old_gifts_expire_and_are_cleaned_up(set_dir: Path) -> None:
    frozen = gifts(set_dir)
    last = max(datetime.fromisoformat(g["expiresAt"]) for g in frozen)
    h = harness(bucket(set_dir), last + timedelta(days=1))
    for gift in frozen:
        assert h.client.get(f"/api/gifts/{gift['giftId']}").status_code == 410
    assert asyncio.run(h.app.state.cleanup()) == len(frozen)
    assert h.storage.scan("gifts/") == [] and h.storage.scan("expiry/") == []
