from __future__ import annotations

import asyncio
import json
import time
from datetime import datetime, timedelta
from typing import Any

import pytest
from fastapi.testclient import TestClient
from httpx import ASGITransport, AsyncClient

from rozbal.app import create_app
from rozbal.ids import b64u_encode

from .conftest import Harness


def gift_data(storage: Any) -> list[tuple[str, int]]:
    """Everything stored about gifts; the daily totals file is not about any one gift."""
    return [item for item in storage.scan("") if not item[0].startswith("stats/")]


def bearer(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


# ------------------------------------------------------------------ create and read


def test_create_and_read_metadata(h: Harness) -> None:
    gift = h.create(files=[b"a" * 10, b"b" * 20])
    info = h.client.get(f"/api/gifts/{gift.gift_id}").json()
    assert info["giftId"] == gift.gift_id
    assert info["fileCount"] == 2
    assert info["unwrapsUsed"] == 0
    assert info["maxUnwraps"] == 10
    assert info["unlockAt"] is None
    assert info["envelope"] == b64u_encode(b"E" * 64)
    assert info["expiresAt"].startswith("2027-03-04T12:00:00")


def test_message_only_gift_without_files(h: Harness) -> None:
    gift = h.create(files=[])
    assert h.client.get(f"/api/gifts/{gift.gift_id}").json()["fileCount"] == 0


@pytest.mark.parametrize(
    ("meta", "error"),
    [
        ("not json", "bad_meta"),
        (json.dumps({"v": 2, "hasPassword": False, "salt": "", "proofHash": ""}), "bad_meta"),
        (json.dumps({"v": 1, "hasPassword": False, "salt": "short", "proofHash": "x" * 43}), "bad_meta"),
    ],
)
def test_rejects_bad_meta(h: Harness, meta: str, error: str) -> None:
    files = [("envelope", ("e", b"E")), ("manifest", ("m", b"M"))]
    response = h.client.post("/api/gifts", data={"meta": meta}, files=files)
    assert response.status_code == 400
    assert response.json()["error"] == error


def test_unlock_time_rules(h: Harness) -> None:
    now = h.clock.now
    assert h.create(unlock_at=now + timedelta(days=61), expect=400).json()["error"] == "unlock_too_late"
    assert h.create(unlock_at=now - timedelta(hours=1), expect=400).json()["error"] == "unlock_in_past"
    h.create(unlock_at=now + timedelta(days=60))


def test_file_limits(make: Any) -> None:
    h: Harness = make(max_total_bytes=1000)
    assert h.create(files=[b"x"] * 6, expect=413).json()["error"] == "too_many_files"
    assert h.create(files=[b"x" * 600, b"y" * 600], expect=413).json()["error"] == "too_large"
    h.create(files=[b"x" * 500, b"y" * 500])


def test_whole_body_limit(make: Any) -> None:
    h: Harness = make(max_total_bytes=1000)
    response = h.create(files=[b"x" * (h.settings.max_upload_bytes + 10)], expect=413)
    assert response.status_code == 413


def test_unknown_and_malformed_ids(h: Harness) -> None:
    assert h.client.get("/api/gifts/AAAAAAAAAAAA").status_code == 404
    assert h.client.get("/api/gifts/../../etc").status_code == 404


# ------------------------------------------------------------------ unlock, unwrap, limit


def test_locked_until_unlock_time(h: Harness) -> None:
    unlock = h.clock.now + timedelta(days=20)
    gift = h.create(unlock_at=unlock)
    response = h.unwrap(gift)
    assert response.status_code == 423
    assert response.json()["unlockAt"].startswith("2026-12-24")
    h.clock.advance(days=20)
    assert h.unwrap(gift).status_code == 201


def test_wrong_proof_is_not_counted(h: Harness) -> None:
    gift = h.create()
    response = h.unwrap(gift, proof=b64u_encode(b"\x00" * 32))
    assert response.status_code == 403
    assert response.json()["error"] == "wrong_proof"
    assert h.client.get(f"/api/gifts/{gift.gift_id}").json()["unwrapsUsed"] == 0


def test_wrong_proofs_are_rate_limited(make: Any) -> None:
    h: Harness = make(wrong_proofs_per_ip_hour=3)
    gift = h.create()
    for _ in range(3):
        assert h.unwrap(gift, proof=b64u_encode(b"\x01" * 32)).status_code == 403
    assert h.unwrap(gift).status_code == 429
    h.clock.advance(hours=1, seconds=1)
    assert h.unwrap(gift).status_code == 201


def test_ten_unwraps_then_limit(h: Harness) -> None:
    gift = h.create()
    lefts = [h.unwrap(gift).json()["unwrapsLeft"] for _ in range(10)]
    assert lefts == [9, 8, 7, 6, 5, 4, 3, 2, 1, 0]
    response = h.unwrap(gift)
    assert response.status_code == 403
    assert response.json()["error"] == "unwrap_limit"
    assert h.client.get(f"/api/gifts/{gift.gift_id}").json()["unwrapsUsed"] == 10


async def test_two_browsers_racing_for_the_last_unwrap(make: Any) -> None:
    h: Harness = make(max_unwraps=1)
    gift = h.create()
    async with AsyncClient(transport=ASGITransport(app=h.app), base_url="http://test") as client:
        url = f"/api/gifts/{gift.gift_id}/unwrap"
        results = await asyncio.gather(*[client.post(url, json={"proof": gift.proof_b64}) for _ in range(5)])
    assert sorted(r.status_code for r in results) == [201, 403, 403, 403, 403]


# ------------------------------------------------------------------ content access


def test_content_needs_an_unwrap_or_delete_token(h: Harness) -> None:
    gift = h.create(files=[b"ticket"])
    base = f"/api/gifts/{gift.gift_id}"
    assert h.client.get(f"{base}/manifest").status_code == 401
    assert h.client.get(f"{base}/manifest", headers=bearer("nope")).status_code == 401
    token = h.unwrap(gift).json()["unwrapToken"]
    assert h.client.get(f"{base}/manifest", headers=bearer(token)).content == b"M" * 128
    assert h.client.get(f"{base}/files/0", headers=bearer(token)).content == b"ticket"
    assert h.client.get(f"{base}/files/1", headers=bearer(token)).status_code == 404
    # The sender reads with the delete token, which never counts as an unwrap.
    assert h.client.get(f"{base}/files/0", headers=bearer(gift.delete_token)).content == b"ticket"
    assert h.client.get(base).json()["unwrapsUsed"] == 1


def test_unwrap_token_belongs_to_its_gift(h: Harness) -> None:
    first, second = h.create(), h.create()
    token = h.unwrap(first).json()["unwrapToken"]
    assert h.client.get(f"/api/gifts/{second.gift_id}/manifest", headers=bearer(token)).status_code == 401


def test_download_cap_per_token(make: Any) -> None:
    h: Harness = make(fetches_per_file_per_token=2)
    gift = h.create(files=[b"x"])
    token = h.unwrap(gift).json()["unwrapToken"]
    url = f"/api/gifts/{gift.gift_id}/files/0"
    assert [h.client.get(url, headers=bearer(token)).status_code for _ in range(3)] == [200, 200, 429]
    assert h.client.get(url, headers=bearer(gift.delete_token)).status_code == 200


def test_download_cap_survives_restart(make: Any) -> None:
    # App sleeping restarts the process; the count must come back from the bucket.
    h: Harness = make(fetches_per_file_per_token=2)
    gift = h.create(files=[b"x", b"y"])
    token = h.unwrap(gift).json()["unwrapToken"]
    url = f"/api/gifts/{gift.gift_id}/files/"
    assert [h.client.get(url + "0", headers=bearer(token)).status_code for _ in range(2)] == [200, 200]
    woken = Harness(h.settings, h.storage, h.clock)
    assert woken.client.get(url + "0", headers=bearer(token)).status_code == 429
    assert woken.client.get(url + "1", headers=bearer(token)).status_code == 200


# ------------------------------------------------------------------ delete and expiry


def test_delete_with_delete_token(h: Harness) -> None:
    gift = h.create()
    base = f"/api/gifts/{gift.gift_id}"
    assert h.client.delete(base, headers=bearer("wrong")).status_code == 403
    assert h.client.delete(base, headers=bearer(gift.delete_token)).status_code == 204
    assert h.client.get(base).status_code == 404
    assert gift_data(h.storage) == []


def test_admin_takedown(make: Any) -> None:
    h: Harness = make()
    gift = h.create()
    assert h.client.delete(f"/api/admin/gifts/{gift.gift_id}", headers=bearer("x")).status_code == 403
    h2: Harness = make(admin_token="s3cret")
    gift2 = h2.create()
    url = f"/api/admin/gifts/{gift2.gift_id}"
    assert h2.client.delete(url, headers=bearer("wrong")).status_code == 403
    assert h2.client.delete(url, headers=bearer("s3cret")).status_code == 204
    assert gift_data(h2.storage) == []


def test_expiry_and_cleanup(h: Harness) -> None:
    gift = h.create()
    token = h.unwrap(gift).json()["unwrapToken"]
    h.clock.advance(days=90)
    assert h.client.get(f"/api/gifts/{gift.gift_id}").status_code == 410
    headers = bearer(token)
    assert h.client.get(f"/api/gifts/{gift.gift_id}/manifest", headers=headers).status_code == 410
    removed = asyncio.run(h.app.state.cleanup())
    assert removed == 1
    assert gift_data(h.storage) == []


def test_cleanup_runs_at_startup(h: Harness) -> None:
    h.create()
    h.clock.advance(days=91)
    with TestClient(create_app(h.settings, h.storage, h.clock)):
        deadline = time.monotonic() + 5
        while h.storage.scan("gifts/") and time.monotonic() < deadline:
            time.sleep(0.02)
    assert gift_data(h.storage) == []


def test_cleanup_keeps_live_gifts(h: Harness) -> None:
    h.create()
    h.clock.advance(days=89)
    assert asyncio.run(h.app.state.cleanup()) == 0
    assert h.storage.scan("gifts/")


def test_config_names_the_controller(make: Any) -> None:
    h = make(controller_name="Jana Nováková", abuse_contact="kontakt@example.cz")
    config = h.client.get("/api/config").json()
    assert config["controllerName"] == "Jana Nováková"
    assert config["abuseContact"] == "kontakt@example.cz"


def test_config_tells_the_server_time(make: Any) -> None:
    h = make()
    before = datetime.fromisoformat(h.client.get("/api/config").json()["serverTime"])
    assert before == h.clock()
    h.clock.advance(days=91)
    after = datetime.fromisoformat(h.client.get("/api/config").json()["serverTime"])
    assert after - before == timedelta(days=91)


# ------------------------------------------------------------------ abuse limits


def test_create_rate_limit_per_ip(make: Any) -> None:
    h: Harness = make(create_per_ip_hour=2, trust_proxy=True)
    ip = {"X-Real-IP": "203.0.113.7"}
    h.create(headers=ip)
    h.create(headers=ip)
    assert h.create(headers=ip, expect=429).json()["error"] == "rate_limited"
    h.create(headers={"X-Real-IP": "203.0.113.8"})


def test_proxy_header_ignored_unless_trusted(make: Any) -> None:
    h: Harness = make(create_per_ip_hour=1)
    h.create(headers={"X-Real-IP": "203.0.113.7"})
    assert h.create(headers={"X-Real-IP": "203.0.113.8"}, expect=429).status_code == 429


def test_daily_cap(make: Any) -> None:
    h: Harness = make(create_per_day=2, trust_proxy=True)
    h.create(headers={"X-Real-IP": "1.1.1.1"})
    h.create(headers={"X-Real-IP": "2.2.2.2"})
    assert h.create(headers={"X-Real-IP": "3.3.3.3"}, expect=429).json()["error"] == "daily_cap"
    h.clock.advance(days=1)
    h.create(headers={"X-Real-IP": "3.3.3.3"})


def test_storage_cap(make: Any) -> None:
    h: Harness = make(storage_cap_bytes=1000)
    h.create(files=[b"x" * 500])
    assert h.create(files=[b"x" * 500], expect=507).json()["error"] == "storage_full"


# ------------------------------------------------------------------ headers, health, pages


def test_security_headers(h: Harness) -> None:
    response = h.client.get("/api/gifts/AAAAAAAAAAAA")
    assert "default-src 'self'" in response.headers["Content-Security-Policy"]
    assert response.headers["Referrer-Policy"] == "no-referrer"
    assert response.headers["Cache-Control"] == "no-store"


def test_healthz(h: Harness) -> None:
    assert h.client.get("/healthz").json() == {"ok": True}


def test_pages_served_from_static_dir(make: Any, tmp_path: Any) -> None:
    for name in ["index.html", "create.html", "open.html", "delete.html", "info.html"]:
        (tmp_path / name).write_text(name)
    (tmp_path / "assets").mkdir()
    (tmp_path / "assets" / "app.js").write_text("js")
    h: Harness = make(static_dir=str(tmp_path))
    assert h.client.get("/").text == "index.html"
    assert h.client.get("/zabalit").text == "create.html"
    assert h.client.get("/g/AbCdEfGhIjKl").text == "open.html"
    assert h.client.get("/g/AbCdEfGhIjKl/delete").text == "delete.html"
    assert h.client.get("/info").text == "info.html"
    assert h.client.get("/assets/app.js").text == "js"


# ------------------------------------------------------------------ stats


def test_stats_count_events_without_ids(make: Any) -> None:
    h: Harness = make(admin_token="s3cret")
    gift = h.create(files=[b"x"])
    token = h.unwrap(gift).json()["unwrapToken"]
    assert h.unwrap(gift, proof=b64u_encode(b"wrong")).status_code == 403
    assert h.client.get(f"/api/gifts/{gift.gift_id}/files/0", headers=bearer(token)).status_code == 200
    second = h.create()
    assert (
        h.client.delete(f"/api/gifts/{second.gift_id}", headers=bearer(second.delete_token)).status_code
        == 204
    )

    assert h.client.get("/api/admin/stats").status_code == 403
    assert h.client.get("/api/admin/stats", headers=bearer("wrong")).status_code == 403
    response = h.client.get("/api/admin/stats", headers=bearer("s3cret"))
    assert response.status_code == 200
    assert response.headers["cache-control"] == "no-store"
    body = response.json()
    today = {"created": 2, "unwrapped": 1, "downloads": 1, "deleted": 1}
    assert body["days"] == {"2026-12-04": today}
    assert body["totals"] == today
    assert body["stored"]["gifts"] == 1
    assert body["stored"]["giftsUnwrapped"] == 1
    raw = h.storage.get("stats/daily.json")
    assert raw is not None and gift.gift_id.encode() not in raw and token.encode() not in raw


def test_stats_keep_days_and_count_expiry(make: Any) -> None:
    h: Harness = make(admin_token="s3cret")
    h.create()
    h.clock.advance(days=91)
    h.create()
    assert asyncio.run(h.app.state.cleanup()) == 1
    days = h.client.get("/api/admin/stats", headers=bearer("s3cret")).json()["days"]
    assert list(days) == ["2027-03-05", "2026-12-04"]
    assert days["2027-03-05"] == {"created": 1, "expired": 1}


def test_stats_failure_does_not_fail_the_request(make: Any) -> None:
    h: Harness = make()
    original_put = h.storage.put

    def put(key: str, data: bytes) -> None:
        if key.startswith("stats/"):
            raise RuntimeError("bucket hiccup")
        original_put(key, data)

    h.storage.put = put  # type: ignore[method-assign]
    gift = h.create()
    assert h.unwrap(gift).status_code == 201
