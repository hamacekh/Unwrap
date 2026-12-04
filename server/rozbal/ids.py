from __future__ import annotations

import base64
import binascii
import hashlib
import hmac
import re
import secrets
import string

GIFT_ID_ALPHABET = string.ascii_letters + string.digits
GIFT_ID_LENGTH = 12
GIFT_ID_RE = re.compile(rf"^[A-Za-z0-9]{{{GIFT_ID_LENGTH}}}$")
_B64U_RE = re.compile(r"^[A-Za-z0-9_-]*$")


def new_gift_id() -> str:
    return "".join(secrets.choice(GIFT_ID_ALPHABET) for _ in range(GIFT_ID_LENGTH))


def new_token() -> str:
    """32 random bytes as base64url: used for delete tokens and unwrap tokens."""
    return b64u_encode(secrets.token_bytes(32))


def b64u_encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def b64u_decode(text: str) -> bytes:
    if not _B64U_RE.match(text):
        raise ValueError("not base64url")
    try:
        return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))
    except (binascii.Error, ValueError) as exc:
        raise ValueError("not base64url") from exc


def sha256_hex(data: bytes | str) -> str:
    if isinstance(data, str):
        data = data.encode("utf-8")
    return hashlib.sha256(data).hexdigest()


def same(a: str, b: str) -> bool:
    return hmac.compare_digest(a.encode("ascii", "ignore"), b.encode("ascii", "ignore"))
