"""Shared request context and invariants for API route groups."""

from __future__ import annotations

import asyncio
import hmac
import re
import shutil
from collections import defaultdict, deque
from collections.abc import Mapping
from dataclasses import dataclass, field
from typing import Any
from urllib.parse import urlsplit

from fastapi import HTTPException, Request

from search_arpa.config import AppConfig, IndexPathMapping
from search_arpa.journal import TrashJournal
from search_arpa.providers.sist2 import (
    Sist2Provider,
    UpstreamError,
    decode_ref,
    is_compatible,
    unescape_filesystem_value,
)
from search_arpa.trash import UnsafeTargetError, map_regular_file


@dataclass
class ApiContext:
    config: AppConfig
    secret: bytes
    signing_key: bytes
    provider: Sist2Provider
    journal: TrashJournal | None
    trash_mutations_verified: bool
    trash_environment: Mapping[str, str] | None
    operation_lock: asyncio.Lock = field(default_factory=asyncio.Lock)
    operation_tasks: dict[str, asyncio.Task[None]] = field(default_factory=dict)
    attempts: defaultdict[str, deque[float]] = field(
        default_factory=lambda: defaultdict(deque)
    )
    refresh_lock: asyncio.Lock = field(default_factory=asyncio.Lock)

    def check_origin(self, request: Request) -> None:
        origin = request.headers.get("origin")
        host = request.headers.get("host", "").lower()
        expected_hosts = {
            urlsplit(value).netloc.lower()
            for value in self.config.server.allowed_origins
        }
        if origin not in self.config.server.allowed_origins:
            raise HTTPException(status_code=403, detail="request origin is not allowed")
        if host not in expected_hosts:
            raise HTTPException(status_code=403, detail="request origin is not allowed")

    def require_session(self, request: Request, *, csrf: bool = True) -> str:
        session_id = request.session.get("session_id")
        csrf_token = request.session.get("csrf")
        if request.session.get("authenticated") is not True:
            raise HTTPException(status_code=401, detail="sign in to continue")
        if not isinstance(session_id, str):
            raise HTTPException(status_code=401, detail="sign in to continue")
        if csrf:
            supplied = request.headers.get("x-csrf-token", "")
            if not isinstance(csrf_token, str):
                raise HTTPException(status_code=403, detail="invalid request token")
            if not hmac.compare_digest(supplied, csrf_token):
                raise HTTPException(status_code=403, detail="invalid request token")
        return session_id

    async def compatible_info(self) -> dict[str, Any]:
        info = await self.provider.info()
        if not is_compatible(info, self.config.sist2):
            raise HTTPException(
                status_code=503,
                detail=(
                    "this sist2 version or backend has not passed the "
                    "compatibility gate"
                ),
            )
        return info

    def mapped_index(
        self, info: dict[str, Any], index_id: int, *, require_trash: bool = True
    ) -> IndexPathMapping | None:
        if require_trash and not self.trash_mutations_verified:
            return None
        mapping = self._configured_mapping(index_id, require_trash)
        if mapping is None:
            return None
        upstream = self._upstream_index(info, index_id)
        if upstream is None:
            return None
        if any(
            upstream.get(key) not in (None, "") for key in ("rewriteUrl", "rewrite_url")
        ):
            return None
        root = upstream.get("root")
        if not isinstance(root, str):
            return None
        if root.rstrip("/") + "/" != mapping.upstream_root:
            return None
        return mapping

    def _configured_mapping(
        self, index_id: int, require_trash: bool
    ) -> IndexPathMapping | None:
        for mapping in self.config.filesystem.index_mappings:
            if mapping.index_id != index_id:
                continue
            if require_trash and not mapping.allow_trash:
                continue
            return mapping
        return None

    @staticmethod
    def _upstream_index(info: dict[str, Any], index_id: int) -> dict[str, Any] | None:
        indices = info.get("indices")
        if not isinstance(indices, list):
            return None
        for item in indices:
            if isinstance(item, dict) and item.get("id") == index_id:
                return item
        return None

    def trash_eligible(self, info: dict[str, Any], ref: str, session_id: str) -> bool:
        return self.trash_unavailable_reason(info, ref, session_id) is None

    def trash_unavailable_reason(
        self, info: dict[str, Any], ref: str, session_id: str
    ) -> str | None:
        """Explain why a result cannot be sent to Trash, or None when it can."""
        if not self.trash_mutations_verified or shutil.which("gio") is None:
            return "Trash is not available on this server"
        try:
            _, index_id, member, name, extension, path, _, indexed_size = decode_ref(
                ref, session_id, self.signing_key
            )
        except UpstreamError:
            return "the file reference is invalid"
        if member:
            return "archive members cannot be sent to Trash"
        if indexed_size is None:
            return "the indexed file size is unknown"
        mapping = self.mapped_index(info, index_id)
        if mapping is None:
            return "this index has no verified writable path mapping"
        try:
            target = map_regular_file(
                mapping,
                relative_directory=path,
                name=name,
                extension=extension,
            )
        except UnsafeTargetError as error:
            return str(error)
        if target.identity.size != indexed_size:
            return "file size differs from the indexed record"
        return None

    def validated_ref(
        self, ref: str, session_id: str
    ) -> tuple[str, int, bool, str, str, str, str | None, int | None]:
        if len(ref) > 2048:
            raise HTTPException(status_code=404, detail="file reference not found")
        try:
            return decode_ref(ref, session_id, self.signing_key)
        except UpstreamError as error:
            raise HTTPException(
                status_code=404, detail="file reference not found"
            ) from error

    async def validate_document(
        self, sid: str, name: str, extension: str, path: str
    ) -> None:
        document = await self.provider.document(sid)
        values = self._document_path_values(document)
        if values != (name, extension, path):
            raise HTTPException(status_code=404, detail="indexed file has changed")

    @staticmethod
    def _document_path_values(document: dict[str, Any]) -> tuple[str, str, str]:
        try:
            return (
                unescape_filesystem_value(document.get("name")),
                unescape_filesystem_value(document.get("extension")),
                unescape_filesystem_value(document.get("path")),
            )
        except UpstreamError as error:
            raise HTTPException(
                status_code=404, detail="indexed path is ambiguous"
            ) from error


def index_id_from_ref(ref: str, session_id: str, signing_key: bytes) -> int | None:
    """Read a signed reference's index only for trusted adapter operations."""
    try:
        _, index_id, *_ = decode_ref(ref, session_id, signing_key)
    except UpstreamError:
        return None
    return index_id


def valid_sist2_sid(value: str) -> bool:
    return re.fullmatch(r"[0-9a-f]{8}\.[0-9a-f]{8}", value) is not None
