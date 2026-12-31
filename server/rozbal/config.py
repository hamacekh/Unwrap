from __future__ import annotations

import os
from dataclasses import dataclass, fields

KB = 1024
MB = 1024 * KB
GB = 1024 * MB


@dataclass(frozen=True)
class Settings:
    """Every limit from the spec; each can be overridden by an env var of the same name in upper case."""

    public_url: str = ""
    admin_token: str = ""
    abuse_contact: str = ""
    controller_name: str = ""
    static_dir: str = ""
    trust_proxy: bool = False

    max_files: int = 5
    max_total_bytes: int = 25 * MB
    max_envelope_bytes: int = 16 * KB
    max_manifest_bytes: int = 64 * KB
    gift_ttl_days: int = 90
    max_unlock_days: int = 60
    max_unwraps: int = 10

    create_per_ip_hour: int = 10
    create_per_ip_day: int = 30
    create_per_day: int = 200
    storage_cap_bytes: int = 5 * GB
    unwrap_attempts_per_ip_hour: int = 60
    wrong_proofs_per_ip_hour: int = 20
    fetches_per_file_per_token: int = 50

    cleanup_interval_seconds: int = 3600

    @property
    def max_upload_bytes(self) -> int:
        """Whole body allowed on POST /api/gifts: files, envelope, manifest and multipart overhead."""
        return self.max_total_bytes + self.max_envelope_bytes + self.max_manifest_bytes + MB

    @classmethod
    def from_env(cls, env: dict[str, str] | None = None) -> Settings:
        env = dict(os.environ) if env is None else env
        values: dict[str, object] = {}
        for f in fields(cls):
            raw = env.get(f.name.upper())
            if raw is None:
                continue
            if f.type in ("bool", bool):
                values[f.name] = raw.strip().lower() in {"1", "true", "yes", "on"}
            elif f.type in ("int", int):
                values[f.name] = int(raw)
            else:
                values[f.name] = raw
        # On Railway, X-Real-IP carries the client's address; trust it there unless told otherwise.
        if "trust_proxy" not in values and env.get("RAILWAY_ENVIRONMENT"):
            values["trust_proxy"] = True
        return cls(**values)  # type: ignore[arg-type]
