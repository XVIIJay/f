"""S3-compatible object storage, plus the worker's local file cache."""

import fcntl
import functools
import os
import re
import shutil
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from pathlib import Path
from typing import Any

import boto3
from boto3.s3.transfer import TransferConfig
from botocore.config import Config
from botocore.exceptions import ClientError

from .config import settings

Progress = Callable[[float], None]


def _client(endpoint: str) -> Any:
    s = settings()
    return boto3.client(
        "s3",
        endpoint_url=endpoint,
        aws_access_key_id=s.s3_access_key,
        aws_secret_access_key=s.s3_secret_key,
        region_name=s.s3_region,
        config=Config(
            signature_version="s3v4",
            s3={"addressing_style": "path"},
            # Browsers send plain part bodies; do not require SDK checksums in signed URLs.
            request_checksum_calculation="when_required",
            response_checksum_validation="when_required",
        ),
    )


@functools.lru_cache
def s3() -> Any:
    return _client(settings().s3_endpoint)


@functools.lru_cache
def _public() -> Any:
    """Signs URLs for the address the browser uses. Never makes requests itself."""
    return _client(settings().s3_public_endpoint)


def ensure_bucket() -> None:
    bucket = settings().s3_bucket
    try:
        s3().head_bucket(Bucket=bucket)
    except ClientError:
        s3().create_bucket(Bucket=bucket)


def create_multipart(key: str) -> str:
    response = s3().create_multipart_upload(Bucket=settings().s3_bucket, Key=key)
    return str(response["UploadId"])


def part_url(key: str, upload_id: str, number: int) -> str:
    return str(
        _public().generate_presigned_url(
            "upload_part",
            Params={
                "Bucket": settings().s3_bucket,
                "Key": key,
                "UploadId": upload_id,
                "PartNumber": number,
            },
            ExpiresIn=settings().url_ttl_seconds,
        )
    )


def list_parts(key: str, upload_id: str) -> list[dict[str, Any]]:
    pages = (
        s3()
        .get_paginator("list_parts")
        .paginate(Bucket=settings().s3_bucket, Key=key, UploadId=upload_id)
    )
    return [
        {"number": p["PartNumber"], "size": p["Size"], "etag": p["ETag"]}
        for page in pages
        for p in page.get("Parts", [])
    ]


def complete_multipart(key: str, upload_id: str, parts: list[dict[str, Any]]) -> None:
    s3().complete_multipart_upload(
        Bucket=settings().s3_bucket,
        Key=key,
        UploadId=upload_id,
        MultipartUpload={"Parts": [{"PartNumber": p["number"], "ETag": p["etag"]} for p in parts]},
    )


def download_url(key: str, filename: str | None = None) -> str:
    params = {"Bucket": settings().s3_bucket, "Key": key}
    if filename:
        safe = re.sub(r"[^\w.-]+", "_", filename, flags=re.ASCII)
        params["ResponseContentDisposition"] = f'attachment; filename="{safe}"'
    return str(
        _public().generate_presigned_url(
            "get_object", Params=params, ExpiresIn=settings().url_ttl_seconds
        )
    )


def exists(key: str) -> bool:
    try:
        s3().head_object(Bucket=settings().s3_bucket, Key=key)
        return True
    except ClientError as exc:
        if exc.response["ResponseMetadata"]["HTTPStatusCode"] == 404:
            return False
        raise


def upload(path: Path, key: str, content_type: str, on_progress: Progress | None = None) -> None:
    s3().upload_file(
        str(path),
        settings().s3_bucket,
        key,
        ExtraArgs={"ContentType": content_type},
        Config=TransferConfig(multipart_chunksize=32 * 1024**2, max_concurrency=4),
        Callback=_counter(path.stat().st_size, on_progress),
    )


def upload_bytes(data: bytes, key: str, content_type: str) -> None:
    s3().put_object(Bucket=settings().s3_bucket, Key=key, Body=data, ContentType=content_type)


def download_bytes(key: str) -> bytes:
    body = s3().get_object(Bucket=settings().s3_bucket, Key=key)["Body"]
    return bytes(body.read())


def delete(key: str) -> None:
    s3().delete_object(Bucket=settings().s3_bucket, Key=key)


def _counter(total: int, on_progress: Progress | None) -> Callable[[int], None] | None:
    if on_progress is None:
        return None
    done = 0

    def callback(n: int) -> None:
        nonlocal done
        done += n
        on_progress(done / max(total, 1))

    return callback


@contextmanager
def local_copy(key: str, on_progress: Progress | None = None) -> Iterator[Path]:
    """The object as a local file, downloaded once and shared by the worker's activities.

    A shared lock is held while the file is in use, so eviction cannot delete it.
    """
    root = settings().work_dir / "cache"
    path = root / key
    path.parent.mkdir(parents=True, exist_ok=True)
    lock = path.with_name(path.name + ".lock")
    with lock.open("w") as handle:
        while True:
            fcntl.flock(handle, fcntl.LOCK_SH)
            if path.exists():
                break
            fcntl.flock(handle, fcntl.LOCK_UN)
            fcntl.flock(handle, fcntl.LOCK_EX)
            if not path.exists():
                size = s3().head_object(Bucket=settings().s3_bucket, Key=key)["ContentLength"]
                _make_room(root, size)
                partial = path.with_name(path.name + ".partial")
                s3().download_file(
                    settings().s3_bucket, key, str(partial), Callback=_counter(size, on_progress)
                )
                partial.rename(path)
            fcntl.flock(handle, fcntl.LOCK_UN)
        os.utime(path)
        yield path


def _make_room(root: Path, needed: int) -> None:
    """Delete least recently used cached files that nobody is reading."""
    limit = settings().cache_max_gb * 1024**3
    files = [p for p in root.rglob("*") if p.is_file() and p.suffix not in (".lock", ".partial")]
    files.sort(key=lambda p: p.stat().st_mtime)
    used = sum(p.stat().st_size for p in files)
    for p in files:
        if used + needed <= limit and shutil.disk_usage(root).free > needed * 1.1:
            return
        with p.with_name(p.name + ".lock").open("w") as handle:
            try:
                fcntl.flock(handle, fcntl.LOCK_EX | fcntl.LOCK_NB)
            except BlockingIOError:
                continue
            used -= p.stat().st_size
            p.unlink()
