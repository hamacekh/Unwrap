from __future__ import annotations

import asyncio
import contextlib
import hashlib
import json
import logging
from collections.abc import AsyncIterator, Awaitable, Callable
from datetime import UTC, date, datetime, timedelta
from pathlib import Path
from typing import Annotated, Any, Literal, TypeVar

import anyio
from fastapi import FastAPI, File, Form, Header, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field, ValidationError, field_validator

from .config import Settings
from .ids import GIFT_ID_RE, b64u_decode, b64u_encode, new_gift_id, new_token, same, sha256_hex
from .limits import RateLimiter
from .storage import Storage

log = logging.getLogger("rozbal")

# Daily totals for the admin overview: counts only, no gift IDs, tokens or IPs. Days are UTC.
STATS_KEY = "stats/daily.json"

Clock = Callable[[], datetime]
T = TypeVar("T")

CSP = (
    "default-src 'self'; img-src 'self' blob: data:; media-src 'self' blob:; worker-src 'self'; "
    "object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"
)


def utcnow() -> datetime:
    return datetime.now(UTC)


def iso(moment: datetime) -> str:
    return moment.astimezone(UTC).isoformat().replace("+00:00", "Z")


# ---------------------------------------------------------------- storage keys


def k_prefix(gift_id: str) -> str:
    return f"gifts/{gift_id}/"


def k_meta(gift_id: str) -> str:
    return f"gifts/{gift_id}/meta.json"


def k_blob(gift_id: str, name: str) -> str:
    return f"gifts/{gift_id}/{name}.bin"


def k_unwraps(gift_id: str) -> str:
    return f"gifts/{gift_id}/unwraps/"


def k_marker(expiry_day: date, gift_id: str) -> str:
    # Marker files named by expiry day: cleanup lists only past days, and the number of markers for
    # "today + TTL" is the number of gifts created today, which gives a daily cap without a database.
    return f"expiry/{expiry_day.isoformat()}/{gift_id}"


# ---------------------------------------------------------------- API models


class CreateMeta(BaseModel):
    v: Literal[1]
    unlockAt: datetime | None = None
    hasPassword: bool
    salt: str
    proofHash: str

    @field_validator("salt")
    @classmethod
    def _salt(cls, value: str) -> str:
        if len(b64u_decode(value)) != 16:
            raise ValueError("salt must be 16 bytes")
        return value

    @field_validator("proofHash")
    @classmethod
    def _proof_hash(cls, value: str) -> str:
        if len(b64u_decode(value)) != 32:
            raise ValueError("proofHash must be 32 bytes")
        return value


class Created(BaseModel):
    giftId: str
    deleteToken: str
    expiresAt: str


class GiftInfo(BaseModel):
    giftId: str
    unlockAt: str | None
    expiresAt: str
    hasPassword: bool
    salt: str
    envelope: str = Field(description="Sealed envelope, base64url")
    fileCount: int
    unwrapsUsed: int
    maxUnwraps: int
    serverTime: str


class UnwrapRequest(BaseModel):
    proof: str


class Unwrapped(BaseModel):
    unwrapToken: str
    unwrapsLeft: int


class ApiError(Exception):
    def __init__(self, status: int, code: str, **extra: Any) -> None:
        super().__init__(code)
        self.status = status
        self.code = code
        self.extra = extra


# ---------------------------------------------------------------- app


def create_app(settings: Settings, storage: Storage, clock: Clock = utcnow) -> FastAPI:
    limiter = RateLimiter()
    locks: dict[str, asyncio.Lock] = {}
    state: dict[str, int | None] = {"usage": None}

    async def run(fn: Callable[..., T], *args: Any) -> T:
        return await anyio.to_thread.run_sync(fn, *args)

    async def storage_usage() -> int:
        if state["usage"] is None:
            state["usage"] = sum(size for _, size in await run(storage.scan, "gifts/"))
        return state["usage"] or 0

    async def load_meta(gift_id: str) -> dict[str, Any]:
        if not GIFT_ID_RE.match(gift_id):
            raise ApiError(404, "not_found")
        raw = await run(storage.get, k_meta(gift_id))
        if raw is None:
            raise ApiError(404, "not_found")
        meta: dict[str, Any] = json.loads(raw)
        if clock() >= datetime.fromisoformat(meta["expiresAt"]):
            raise ApiError(410, "expired")
        return meta

    async def unwraps_used(gift_id: str) -> int:
        return len(await run(storage.scan, k_unwraps(gift_id)))

    def client_ip(request: Request) -> str:
        if settings.trust_proxy:
            real = request.headers.get("x-real-ip")
            if real:
                return real.strip()
        return request.client.host if request.client else "unknown"

    def bearer(authorization: str | None) -> str | None:
        if authorization and authorization.lower().startswith("bearer "):
            token = authorization[7:].strip()
            return token or None
        return None

    async def authorize(gift_id: str, meta: dict[str, Any], authorization: str | None) -> tuple[str, str]:
        """Returns ("owner" | "recipient", token hash) or raises 401."""
        token = bearer(authorization)
        if token is None:
            raise ApiError(401, "token_required")
        token_hash = sha256_hex(token)
        if same(token_hash, meta["deleteTokenHash"]):
            return "owner", token_hash
        if await run(storage.exists, f"{k_unwraps(gift_id)}{token_hash}.json"):
            return "recipient", token_hash
        raise ApiError(401, "bad_token")

    async def delete_gift(gift_id: str, meta: dict[str, Any] | None) -> None:
        keys = [key for key, _ in await run(storage.scan, k_prefix(gift_id))]
        if meta is not None:
            keys.append(k_marker(datetime.fromisoformat(meta["expiresAt"]).date(), gift_id))
        await run(storage.delete, keys)
        locks.pop(gift_id, None)
        state["usage"] = None

    async def cleanup() -> int:
        """Deletes every expired gift. Returns how many it removed."""
        now = clock()
        removed = 0
        for key, _ in await run(storage.scan, "expiry/"):
            _, day, gift_id = key.split("/", 2)
            if date.fromisoformat(day) > now.date():
                continue
            raw = await run(storage.get, k_meta(gift_id))
            meta = json.loads(raw) if raw else None
            if meta is not None and now < datetime.fromisoformat(meta["expiresAt"]):
                continue
            await delete_gift(gift_id, meta)
            await run(storage.delete, [key])
            removed += 1
        limiter.forget_older_than(now.timestamp(), 86400)
        state["usage"] = None
        await count("expired", removed)
        return removed

    @contextlib.asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        async def loop() -> None:
            # Runs at startup as well: with app sleeping on, the service may never stay up for a whole
            # interval, so every wake-up is a chance to delete what has expired.
            while True:
                try:
                    removed = await cleanup()
                    if removed:
                        log.info("cleanup removed %d expired gifts", removed)
                except Exception:
                    log.exception("cleanup failed")
                await asyncio.sleep(settings.cleanup_interval_seconds)

        task = asyncio.create_task(loop())
        try:
            yield
        finally:
            task.cancel()

    app = FastAPI(
        title="Dárečky",
        lifespan=lifespan,
        docs_url=None,
        redoc_url=None,
        max_body_size=256 * 1024,
    )
    app.state.cleanup = cleanup

    @app.exception_handler(ApiError)
    async def _api_error(_: Request, exc: ApiError) -> JSONResponse:
        return JSONResponse({"error": exc.code, **exc.extra}, status_code=exc.status)

    @app.middleware("http")
    async def _headers(request: Request, call_next: Callable[[Request], Awaitable[Response]]) -> Response:
        response = await call_next(request)
        response.headers["Content-Security-Policy"] = CSP
        response.headers["Referrer-Policy"] = "no-referrer"
        response.headers["X-Content-Type-Options"] = "nosniff"
        if request.url.path.startswith("/api/"):
            response.headers["Cache-Control"] = "no-store"
        return response

    # ------------------------------------------------------------ create

    @app.post("/api/gifts", status_code=201, response_model=Created, max_body_size=settings.max_upload_bytes)
    async def create_gift(
        request: Request,
        meta: Annotated[str, Form()],
        envelope: Annotated[UploadFile, File()],
        manifest: Annotated[UploadFile, File()],
        files: Annotated[list[UploadFile] | None, File()] = None,
    ) -> Created:
        now = clock()
        ip = client_ip(request)
        try:
            info = CreateMeta.model_validate_json(meta)
        except ValidationError as exc:
            raise ApiError(400, "bad_meta") from exc

        unlock_at = info.unlockAt
        if unlock_at is not None:
            if unlock_at.tzinfo is None:
                raise ApiError(400, "unlock_needs_timezone")
            if unlock_at < now - timedelta(minutes=5):
                raise ApiError(400, "unlock_in_past")
            if unlock_at > now + timedelta(days=settings.max_unlock_days):
                raise ApiError(400, "unlock_too_late", maxUnlockDays=settings.max_unlock_days)

        files = files or []
        envelope_data = await envelope.read()
        manifest_data = await manifest.read()
        file_data = [await f.read() for f in files]
        if len(file_data) > settings.max_files:
            raise ApiError(413, "too_many_files", maxFiles=settings.max_files)
        if (
            len(envelope_data) > settings.max_envelope_bytes
            or len(manifest_data) > settings.max_manifest_bytes
        ):
            raise ApiError(413, "too_large")
        # Each sealed blob carries 29 bytes of overhead (version, IV, tag) on top of the file.
        if sum(len(d) for d in file_data) > settings.max_total_bytes + 64 * len(file_data):
            raise ApiError(413, "too_large", maxTotalBytes=settings.max_total_bytes)
        if not envelope_data or not manifest_data:
            raise ApiError(400, "missing_blob")

        ts = now.timestamp()
        if (
            limiter.count(f"create-h:{ip}", ts, 3600) >= settings.create_per_ip_hour
            or limiter.count(f"create-d:{ip}", ts, 86400) >= settings.create_per_ip_day
        ):
            raise ApiError(429, "rate_limited")
        expires_at = now + timedelta(days=settings.gift_ttl_days)
        if (
            len(await run(storage.scan, f"expiry/{expires_at.date().isoformat()}/"))
            >= settings.create_per_day
        ):
            raise ApiError(429, "daily_cap")
        incoming = len(envelope_data) + len(manifest_data) + sum(len(d) for d in file_data)
        if await storage_usage() + incoming > settings.storage_cap_bytes:
            raise ApiError(507, "storage_full")
        limiter.record(f"create-h:{ip}", ts)
        limiter.record(f"create-d:{ip}", ts)

        gift_id = new_gift_id()
        while await run(storage.exists, k_meta(gift_id)):
            gift_id = new_gift_id()
        delete_token = new_token()
        expires_iso = iso(expires_at)
        record: dict[str, Any] = {
            "v": 1,
            "createdAt": iso(now),
            "unlockAt": iso(unlock_at) if unlock_at else None,
            "expiresAt": expires_iso,
            "hasPassword": info.hasPassword,
            "salt": info.salt,
            "proofHash": info.proofHash,
            "deleteTokenHash": sha256_hex(delete_token),
            "fileSizes": [len(d) for d in file_data],
        }
        await run(storage.put, k_blob(gift_id, "envelope"), envelope_data)
        await run(storage.put, k_blob(gift_id, "manifest"), manifest_data)
        for index, data in enumerate(file_data):
            await run(storage.put, k_blob(gift_id, f"file-{index}"), data)
        await run(storage.put, k_marker(expires_at.date(), gift_id), b"")
        # meta.json goes last: until it exists, the gift doesn't.
        await run(storage.put, k_meta(gift_id), json.dumps(record).encode())
        state["usage"] = (state["usage"] or 0) + incoming
        await count("created")
        return Created(giftId=gift_id, deleteToken=delete_token, expiresAt=expires_iso)

    # ------------------------------------------------------------ read

    @app.get("/api/gifts/{gift_id}", response_model=GiftInfo)
    async def get_gift(gift_id: str) -> GiftInfo:
        meta = await load_meta(gift_id)
        envelope = await run(storage.get, k_blob(gift_id, "envelope"))
        if envelope is None:
            raise ApiError(404, "not_found")
        return GiftInfo(
            giftId=gift_id,
            unlockAt=meta["unlockAt"],
            expiresAt=meta["expiresAt"],
            hasPassword=meta["hasPassword"],
            salt=meta["salt"],
            envelope=b64u_encode(envelope),
            fileCount=len(meta["fileSizes"]),
            unwrapsUsed=await unwraps_used(gift_id),
            maxUnwraps=settings.max_unwraps,
            serverTime=iso(clock()),
        )

    @app.post("/api/gifts/{gift_id}/unwrap", status_code=201, response_model=Unwrapped)
    async def unwrap(gift_id: str, body: UnwrapRequest, request: Request) -> Unwrapped:
        meta = await load_meta(gift_id)
        now = clock()
        if meta["unlockAt"] and now < datetime.fromisoformat(meta["unlockAt"]):
            raise ApiError(423, "locked", unlockAt=meta["unlockAt"])
        ip = client_ip(request)
        ts = now.timestamp()
        if limiter.count(f"wrong:{ip}", ts, 3600) >= settings.wrong_proofs_per_ip_hour:
            raise ApiError(429, "rate_limited")
        if not limiter.allow(f"unwrap:{ip}", ts, 3600, settings.unwrap_attempts_per_ip_hour):
            raise ApiError(429, "rate_limited")
        try:
            proof = b64u_decode(body.proof)
        except ValueError as exc:
            raise ApiError(400, "bad_proof") from exc
        # The client sends the proof; meta holds base64url(SHA-256(proof)) from the sender.
        if not same(b64u_encode(hashlib.sha256(proof).digest()), meta["proofHash"]):
            limiter.record(f"wrong:{ip}", ts)
            raise ApiError(403, "wrong_proof")

        lock = locks.setdefault(gift_id, asyncio.Lock())
        async with lock:
            used = await unwraps_used(gift_id)
            if used >= settings.max_unwraps:
                raise ApiError(403, "unwrap_limit", maxUnwraps=settings.max_unwraps)
            token = new_token()
            record = json.dumps({"unwrappedAt": iso(now)}).encode()
            await run(storage.put, f"{k_unwraps(gift_id)}{sha256_hex(token)}.json", record)
        await count("unwrapped")
        return Unwrapped(unwrapToken=token, unwrapsLeft=settings.max_unwraps - used - 1)

    stats_lock = asyncio.Lock()

    async def count(event: str, n: int = 1) -> None:
        """Adds to today's total. A failure here is logged and never fails the request."""
        if n <= 0:
            return
        try:
            async with stats_lock:
                raw = await run(storage.get, STATS_KEY)
                days: dict[str, dict[str, int]] = json.loads(raw) if raw else {}
                day = days.setdefault(clock().date().isoformat(), {})
                day[event] = day.get(event, 0) + n
                await run(storage.put, STATS_KEY, json.dumps(days, sort_keys=True).encode())
        except Exception:
            log.exception("stats update failed")

    def require_admin(authorization: str | None) -> None:
        token = bearer(authorization)
        if not settings.admin_token or token is None or not same(token, settings.admin_token):
            raise ApiError(403, "forbidden")

    async def take_fetch(gift_id: str, token_hash: str, index: int) -> None:
        """Counts a download in the token's unwrap record. Kept in the bucket, not in memory, so the cap
        survives redeploys and app sleeping; otherwise a token could become a public link after all."""
        key = f"{k_unwraps(gift_id)}{token_hash}.json"
        async with locks.setdefault(gift_id, asyncio.Lock()):
            raw = await run(storage.get, key)
            if raw is None:
                raise ApiError(401, "bad_token")
            record: dict[str, Any] = json.loads(raw)
            counts: dict[str, int] = record.setdefault("fetches", {})
            used = counts.get(str(index), 0)
            if used >= settings.fetches_per_file_per_token:
                raise ApiError(429, "download_limit")
            counts[str(index)] = used + 1
            await run(storage.put, key, json.dumps(record).encode())

    def blob_response(data: bytes) -> Response:
        return Response(content=data, media_type="application/octet-stream")

    @app.get("/api/gifts/{gift_id}/manifest")
    async def get_manifest(gift_id: str, authorization: Annotated[str | None, Header()] = None) -> Response:
        meta = await load_meta(gift_id)
        await authorize(gift_id, meta, authorization)
        data = await run(storage.get, k_blob(gift_id, "manifest"))
        if data is None:
            raise ApiError(404, "not_found")
        return blob_response(data)

    @app.get("/api/gifts/{gift_id}/files/{index}")
    async def get_file(
        gift_id: str, index: int, authorization: Annotated[str | None, Header()] = None
    ) -> Response:
        meta = await load_meta(gift_id)
        role, token_hash = await authorize(gift_id, meta, authorization)
        if not 0 <= index < len(meta["fileSizes"]):
            raise ApiError(404, "not_found")
        if role == "recipient":
            await take_fetch(gift_id, token_hash, index)
        data = await run(storage.get, k_blob(gift_id, f"file-{index}"))
        if data is None:
            raise ApiError(404, "not_found")
        if role == "recipient":
            await count("downloads")
        return blob_response(data)

    # ------------------------------------------------------------ delete

    @app.delete("/api/gifts/{gift_id}", status_code=204)
    async def delete(gift_id: str, authorization: Annotated[str | None, Header()] = None) -> Response:
        meta = await load_meta(gift_id)
        token = bearer(authorization)
        if token is None or not same(sha256_hex(token), meta["deleteTokenHash"]):
            raise ApiError(403, "forbidden")
        await delete_gift(gift_id, meta)
        await count("deleted")
        return Response(status_code=204)

    @app.delete("/api/admin/gifts/{gift_id}", status_code=204)
    async def admin_delete(gift_id: str, authorization: Annotated[str | None, Header()] = None) -> Response:
        require_admin(authorization)
        if not GIFT_ID_RE.match(gift_id):
            raise ApiError(404, "not_found")
        raw = await run(storage.get, k_meta(gift_id))
        if raw is None:
            raise ApiError(404, "not_found")
        await delete_gift(gift_id, json.loads(raw))
        await count("takedowns")
        return Response(status_code=204)

    @app.get("/api/admin/stats")
    async def admin_stats(authorization: Annotated[str | None, Header()] = None) -> dict[str, Any]:
        """Daily totals, newest first, plus what is stored right now."""
        require_admin(authorization)
        raw = await run(storage.get, STATS_KEY)
        days: dict[str, dict[str, int]] = json.loads(raw) if raw else {}
        totals: dict[str, int] = {}
        for counts in days.values():
            for event, n in counts.items():
                totals[event] = totals.get(event, 0) + n
        objects = await run(storage.scan, "gifts/")
        gifts = {key.split("/")[1] for key, _ in objects if key.endswith("/meta.json")}
        opened = {key.split("/")[1] for key, _ in objects if "/unwraps/" in key}
        return {
            "stored": {
                "gifts": len(gifts),
                "giftsUnwrapped": len(opened & gifts),
                "bytes": sum(size for _, size in objects),
            },
            "totals": totals,
            "days": dict(sorted(days.items(), reverse=True)),
        }

    @app.get("/healthz")
    async def healthz() -> JSONResponse:
        try:
            await run(storage.ping)
        except Exception:
            log.exception("storage ping failed")
            return JSONResponse({"ok": False}, status_code=503)
        return JSONResponse({"ok": True})

    @app.get("/api/config")
    async def public_config() -> dict[str, Any]:
        return {
            "abuseContact": settings.abuse_contact,
            "controllerName": settings.controller_name,
            "maxFiles": settings.max_files,
            "maxTotalBytes": settings.max_total_bytes,
            "maxUnlockDays": settings.max_unlock_days,
            "giftTtlDays": settings.gift_ttl_days,
            "maxUnwraps": settings.max_unwraps,
            "serverTime": iso(clock()),
        }

    # ------------------------------------------------------------ pages

    static = Path(settings.static_dir) if settings.static_dir else None
    if static is not None and static.is_dir():
        if (static / "assets").is_dir():
            app.mount("/assets", StaticFiles(directory=static / "assets"), name="assets")

        def page(name: str) -> Callable[..., Awaitable[FileResponse]]:
            async def serve() -> FileResponse:
                return FileResponse(static / name)

            return serve

        app.add_api_route("/", page("index.html"), methods=["GET", "HEAD"], include_in_schema=False)
        app.add_api_route("/zabalit", page("create.html"), methods=["GET", "HEAD"], include_in_schema=False)
        app.add_api_route("/info", page("info.html"), methods=["GET", "HEAD"], include_in_schema=False)
        app.add_api_route("/g/{gift_id}", page("open.html"), methods=["GET", "HEAD"], include_in_schema=False)
        app.add_api_route(
            "/g/{gift_id}/delete", page("delete.html"), methods=["GET", "HEAD"], include_in_schema=False
        )
        for extra in static.iterdir():
            if extra.is_file() and extra.suffix in {".ico", ".png", ".svg", ".webmanifest", ".txt"}:
                app.add_api_route(
                    f"/{extra.name}", page(extra.name), methods=["GET", "HEAD"], include_in_schema=False
                )

    @app.exception_handler(HTTPException)
    async def _http_error(_: Request, exc: HTTPException) -> JSONResponse:
        return JSONResponse({"error": str(exc.detail).lower().replace(" ", "_")}, status_code=exc.status_code)

    return app
