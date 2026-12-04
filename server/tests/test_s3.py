from __future__ import annotations

from collections.abc import Iterator
from typing import Any

import boto3
import pytest
from moto import mock_aws

from rozbal.storage import S3Storage

from .conftest import Harness


@pytest.fixture
def s3() -> Iterator[S3Storage]:
    with mock_aws():
        client = boto3.client("s3", region_name="us-east-1")
        client.create_bucket(Bucket="gifts")
        yield S3Storage(client, "gifts")


def test_s3_storage_operations(s3: S3Storage) -> None:
    assert s3.get("missing") is None
    assert not s3.exists("missing")
    s3.put("a/1", b"one")
    s3.put("a/2", b"two!")
    s3.put("b/1", b"x")
    assert s3.get("a/1") == b"one"
    assert s3.exists("a/2")
    assert sorted(s3.scan("a/")) == [("a/1", 3), ("a/2", 4)]
    s3.delete(["a/1", "a/2", "never-existed"])
    assert s3.scan("a/") == []
    s3.ping()


def test_full_flow_on_s3(make: Any, s3: S3Storage) -> None:
    h: Harness = make(storage=s3)
    gift = h.create(files=[b"ticket"])
    token = h.unwrap(gift).json()["unwrapToken"]
    response = h.client.get(
        f"/api/gifts/{gift.gift_id}/files/0", headers={"Authorization": f"Bearer {token}"}
    )
    assert response.content == b"ticket"
    assert h.client.delete(
        f"/api/gifts/{gift.gift_id}", headers={"Authorization": f"Bearer {gift.delete_token}"}
    )
    assert s3.scan("gifts/") == [] and s3.scan("expiry/") == []
    assert [key for key, _ in s3.scan("stats/")] == ["stats/daily.json"]
