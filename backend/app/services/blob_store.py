"""Content-addressed file store for original PDFs and other artifacts.

Files live under ``settings.data_dir / blobs / sha256[:2] / sha256``.
The digest is the identity: a renamed copy of the same bytes is a duplicate.
"""

from __future__ import annotations

import hashlib
from pathlib import Path

from app.config import settings


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def blob_path(digest: str) -> Path:
    digest = digest.lower()
    return Path(settings.data_dir) / "blobs" / digest[:2] / digest


def store_bytes(data: bytes) -> str:
    digest = sha256_bytes(data)
    path = blob_path(digest)
    path.parent.mkdir(parents=True, exist_ok=True)
    if not path.exists():
        tmp = path.with_suffix(".tmp")
        tmp.write_bytes(data)
        tmp.replace(path)
    return digest


def read_bytes(digest: str) -> bytes:
    path = blob_path(digest)
    if not path.is_file():
        raise FileNotFoundError(digest)
    return path.read_bytes()


def exists(digest: str) -> bool:
    return blob_path(digest).is_file()
