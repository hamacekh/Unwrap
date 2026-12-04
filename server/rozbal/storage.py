from __future__ import annotations

import os
import threading
from typing import Any, Protocol


class Storage(Protocol):
    """A tiny object store. Every method is blocking; the app calls them from a worker thread."""

    def put(self, key: str, data: bytes) -> None: ...
    def get(self, key: str) -> bytes | None: ...
    def exists(self, key: str) -> bool: ...
    def scan(self, prefix: str) -> list[tuple[str, int]]: ...
    def delete(self, keys: list[str]) -> None: ...
    def ping(self) -> None: ...


class MemoryStorage:
    """For tests and local development."""

    def __init__(self) -> None:
        self._objects: dict[str, bytes] = {}
        self._lock = threading.Lock()

    def put(self, key: str, data: bytes) -> None:
        with self._lock:
            self._objects[key] = bytes(data)

    def get(self, key: str) -> bytes | None:
        with self._lock:
            return self._objects.get(key)

    def exists(self, key: str) -> bool:
        with self._lock:
            return key in self._objects

    def scan(self, prefix: str) -> list[tuple[str, int]]:
        with self._lock:
            return sorted((k, len(v)) for k, v in self._objects.items() if k.startswith(prefix))

    def delete(self, keys: list[str]) -> None:
        with self._lock:
            for key in keys:
                self._objects.pop(key, None)

    def ping(self) -> None:
        return None


class S3Storage:
    """Railway Buckets (or any S3-compatible store). Uses only the operations Railway documents."""

    def __init__(self, client: Any, bucket: str) -> None:
        self._s3 = client
        self._bucket = bucket

    @classmethod
    def from_env(cls) -> S3Storage:
        import boto3
        from botocore.config import Config

        s3_config: Any = {"addressing_style": os.environ.get("S3_ADDRESSING_STYLE", "virtual")}
        client = boto3.client(
            "s3",
            endpoint_url=os.environ["ENDPOINT"],
            region_name=os.environ.get("REGION", "auto"),
            aws_access_key_id=os.environ["ACCESS_KEY_ID"],
            aws_secret_access_key=os.environ["SECRET_ACCESS_KEY"],
            config=Config(s3=s3_config),
        )
        return cls(client, os.environ["BUCKET"])

    def put(self, key: str, data: bytes) -> None:
        self._s3.put_object(Bucket=self._bucket, Key=key, Body=data)

    def get(self, key: str) -> bytes | None:
        try:
            response = self._s3.get_object(Bucket=self._bucket, Key=key)
        except self._s3.exceptions.NoSuchKey:
            return None
        body: bytes = response["Body"].read()
        return body

    def exists(self, key: str) -> bool:
        from botocore.exceptions import ClientError

        try:
            self._s3.head_object(Bucket=self._bucket, Key=key)
        except ClientError as exc:
            if exc.response.get("Error", {}).get("Code") in {"404", "NoSuchKey", "NotFound"}:
                return False
            raise
        return True

    def scan(self, prefix: str) -> list[tuple[str, int]]:
        found: list[tuple[str, int]] = []
        paginator = self._s3.get_paginator("list_objects_v2")
        for page in paginator.paginate(Bucket=self._bucket, Prefix=prefix):
            for item in page.get("Contents", []):
                found.append((item["Key"], int(item["Size"])))
        return found

    def delete(self, keys: list[str]) -> None:
        for key in keys:
            self._s3.delete_object(Bucket=self._bucket, Key=key)

    def ping(self) -> None:
        self._s3.list_objects_v2(Bucket=self._bucket, MaxKeys=1)


def storage_from_env() -> Storage:
    if os.environ.get("BUCKET"):
        return S3Storage.from_env()
    return MemoryStorage()
