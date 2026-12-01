"""HTTP adapter for the verified sist2 4.1.2 and 4.2.1 SQLite contract."""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import re
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Any
from urllib.parse import quote

import httpx

from search_arpa.config import Sist2Config

_MARK_RE = re.compile(r"<mark>(.*?)</mark>", re.DOTALL)


class UpstreamError(RuntimeError):
    """A bounded, sanitized upstream failure."""


@dataclass(frozen=True)
class SearchResult:
    ref: str
    index_id: int
    name: str
    display_path: str
    mime_type: str | None
    size_bytes: int | None
    modified_at: str | None
    snippet: list[dict[str, str]] | None
    tags: list[str]
    thumbnail_available: bool
    archive_member: bool
    sort: list[str]


@dataclass(frozen=True)
class ReferenceClaims:
    sid: str
    index_id: int
    archive_member: bool
    session_id: str
    name: str
    extension: str
    path: str
    mime: str | None
    size_bytes: int | None


class Sist2Provider:
    """Normalizes the release-specific JSON and guards all URL construction."""

    def __init__(
        self,
        config: Sist2Config,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> None:
        self.config = config
        self.client = httpx.AsyncClient(
            base_url=f"{config.base_url.rstrip('/')}/",
            timeout=httpx.Timeout(config.timeout_seconds),
            follow_redirects=False,
            headers={"Accept": "application/json"},
            transport=transport,
        )

    async def close(self) -> None:
        await self.client.aclose()

    async def info(self) -> dict[str, Any]:
        return await self._json("GET", "i")

    async def search(self, body: dict[str, Any]) -> dict[str, Any]:
        return await self._json("POST", "fts/search", json=body)

    async def mime_types(self) -> list[dict[str, Any]]:
        return await self._json_list("GET", "fts/mimetypes")

    async def tags(self) -> list[dict[str, Any]]:
        return await self._json_list("GET", "fts/tags")

    async def document(self, sid: str) -> dict[str, Any]:
        return await self._json("GET", f"fts/d/{quote(sid, safe='.')}")

    async def document_exists(self, sid: str) -> bool:
        """Check a known document ID; only a verified 404 means it is absent."""
        try:
            response = await self.client.get(f"fts/d/{quote(sid, safe='.')}")
            if response.is_redirect:
                raise UpstreamError("sist2 returned an unsupported redirect")
            if response.status_code == 404:
                return False
            response.raise_for_status()
            value = response.json()
        except UpstreamError:
            raise
        except httpx.TimeoutException as error:
            raise UpstreamError(
                "sist2 did not respond before the request timed out"
            ) from error
        except (httpx.HTTPError, json.JSONDecodeError) as error:
            raise UpstreamError(
                "sist2 returned an invalid or unavailable response"
            ) from error
        if not isinstance(value, dict):
            raise UpstreamError("sist2 returned an incompatible document response")
        return True

    async def bytes(
        self,
        route: str,
        *,
        limit: int,
        request_headers: dict[str, str] | None = None,
    ) -> tuple[bytes, httpx.Headers, int]:
        async with self.stream(
            route, limit=limit, request_headers=request_headers
        ) as response:
            output = bytearray()
            async for chunk in response.aiter_bytes():
                output.extend(chunk)
                if len(output) > limit:
                    raise UpstreamError("the file exceeds the configured preview limit")
            return bytes(output), response.headers, response.status_code

    @asynccontextmanager
    async def stream(
        self,
        route: str,
        *,
        limit: int,
        request_headers: dict[str, str] | None = None,
    ) -> AsyncIterator[httpx.Response]:
        try:
            async with self.client.stream(
                "GET", route, headers=request_headers
            ) as response:
                if response.is_redirect:
                    raise UpstreamError(
                        "sist2 returned a redirect; the file is unavailable"
                    )
                if response.status_code == 404:
                    raise UpstreamError("the indexed file is no longer available")
                response.raise_for_status()
                raw_length = response.headers.get("Content-Length")
                try:
                    content_length = int(raw_length) if raw_length is not None else None
                except ValueError as error:
                    raise UpstreamError(
                        "sist2 returned an invalid file length"
                    ) from error
                if content_length is not None and content_length < 0:
                    raise UpstreamError("sist2 returned an invalid file length")
                if content_length is not None and content_length > limit:
                    raise UpstreamError("the file exceeds the configured preview limit")
                yield response
        except UpstreamError:
            raise
        except httpx.TimeoutException as error:
            raise UpstreamError(
                "sist2 did not respond before the request timed out"
            ) from error
        except httpx.HTTPError as error:
            raise UpstreamError("sist2 could not serve this file") from error

    async def _json(self, method: str, route: str, **kwargs: Any) -> dict[str, Any]:
        try:
            response = await self.client.request(method, route, **kwargs)
            if response.is_redirect:
                raise UpstreamError("sist2 returned an unsupported redirect")
            response.raise_for_status()
            value = response.json()
        except UpstreamError:
            raise
        except httpx.TimeoutException as error:
            raise UpstreamError(
                "sist2 did not respond before the request timed out"
            ) from error
        except (httpx.HTTPError, json.JSONDecodeError) as error:
            raise UpstreamError(
                "sist2 returned an invalid or unavailable response"
            ) from error
        if not isinstance(value, dict):
            raise UpstreamError("sist2 returned an incompatible response")
        return value

    async def _json_list(self, method: str, route: str) -> list[dict[str, Any]]:
        try:
            response = await self.client.request(method, route)
            if response.is_redirect:
                raise UpstreamError("sist2 returned an unsupported redirect")
            response.raise_for_status()
            value = response.json()
        except UpstreamError:
            raise
        except httpx.TimeoutException as error:
            raise UpstreamError(
                "sist2 did not respond before the request timed out"
            ) from error
        except (httpx.HTTPError, json.JSONDecodeError) as error:
            raise UpstreamError(
                "sist2 returned an invalid or unavailable response"
            ) from error
        if not isinstance(value, list) or any(
            not isinstance(item, dict) for item in value
        ):
            raise UpstreamError("sist2 returned an incompatible response")
        return value


def is_compatible(info: dict[str, Any], config: Sist2Config) -> bool:
    return (
        info.get("version") in config.supported_versions
        and info.get("searchBackend") == "sqlite"
        and isinstance(info.get("indices"), list)
    )


def make_sid(hit: dict[str, Any]) -> tuple[str, int, bool]:
    source = hit.get("_source")
    if not isinstance(source, dict):
        raise UpstreamError("sist2 returned an incompatible result")
    try:
        decimal_id = int(hit["_id"])
        index_id = int(source["index"])
        document_id = decimal_id & 0xFFFFFFFF
    except (KeyError, TypeError, ValueError) as error:
        raise UpstreamError("sist2 returned an invalid document identifier") from error
    if decimal_id >> 32 != index_id or not (0 <= index_id <= 0xFFFFFFFF):
        raise UpstreamError("sist2 returned an inconsistent document identifier")
    sid = f"{index_id:08x}.{document_id:08x}"
    path = source.get("path")
    archive_member = "parent" in source or (isinstance(path, str) and "#" in path)
    return sid, index_id, archive_member


def encode_ref(claims: ReferenceClaims, key: bytes) -> str:
    payload = json.dumps(
        {
            "sid": claims.sid,
            "index": claims.index_id,
            "member": claims.archive_member,
            "session": claims.session_id,
            "name": claims.name,
            "extension": claims.extension,
            "path": claims.path,
            "mime": claims.mime,
            "size": claims.size_bytes,
        },
        separators=(",", ":"),
        sort_keys=True,
    ).encode()
    signature = hmac.new(key, payload, hashlib.sha256).digest()
    return base64.urlsafe_b64encode(payload + signature).decode().rstrip("=")


def decode_ref(
    token: str, session_id: str, key: bytes
) -> tuple[str, int, bool, str, str, str, str | None, int | None]:
    value = _decode_ref_payload(token, key)
    _validate_ref_session(value, session_id)
    sid, index_id, member = _validate_ref_identity(value)
    name, extension, path, mime, size = _validate_ref_metadata(value)
    return sid, index_id, member, name, extension, path, mime, size


def _decode_ref_payload(token: str, key: bytes) -> dict[str, Any]:
    try:
        raw = base64.urlsafe_b64decode(token + "=" * (-len(token) % 4))
        payload, signature = raw[:-32], raw[-32:]
        value = json.loads(payload)
    except (ValueError, json.JSONDecodeError) as error:
        raise UpstreamError("invalid file reference") from error
    if not isinstance(value, dict):
        raise UpstreamError("invalid file reference")
    expected = hmac.new(key, payload, hashlib.sha256).digest()
    if not hmac.compare_digest(signature, expected):
        raise UpstreamError("invalid file reference")
    return value


def _validate_ref_session(value: dict[str, Any], session_id: str) -> None:
    if value.get("session") != session_id:
        raise UpstreamError("invalid file reference")


def _validate_ref_identity(value: dict[str, Any]) -> tuple[str, int, bool]:
    sid = value.get("sid")
    index_id = value.get("index")
    member = value.get("member")
    if not isinstance(sid, str):
        raise UpstreamError("invalid file reference")
    if re.fullmatch(r"[0-9a-f]{8}\.[0-9a-f]{8}", sid) is None:
        raise UpstreamError("invalid file reference")
    if type(index_id) is not int:
        raise UpstreamError("invalid file reference")
    if not isinstance(member, bool):
        raise UpstreamError("invalid file reference")
    return sid, index_id, member


def _validate_ref_metadata(
    value: dict[str, Any],
) -> tuple[str, str, str, str | None, int | None]:
    name = value.get("name")
    extension = value.get("extension")
    path = value.get("path")
    mime = value.get("mime")
    size = value.get("size")
    if not isinstance(name, str):
        raise UpstreamError("invalid file reference")
    if not isinstance(extension, str):
        raise UpstreamError("invalid file reference")
    if not isinstance(path, str):
        raise UpstreamError("invalid file reference")
    if mime is not None and not isinstance(mime, str):
        raise UpstreamError("invalid file reference")
    if size is not None and type(size) is not int:
        raise UpstreamError("invalid file reference")
    if size is not None and size < 0:
        raise UpstreamError("invalid file reference")
    return name, extension, path, mime, size


def normalize_result(
    hit: dict[str, Any],
    session_id: str,
    key: bytes,
    *,
    sort_field: str | None = None,
) -> SearchResult:
    sid, index_id, archive_member = make_sid(hit)
    source = hit["_source"]
    raw_name = source.get("name")
    raw_extension = source.get("extension")
    raw_path = source.get("path")
    name = _unescape(raw_name)
    extension = _unescape(raw_extension)
    path = _unescape(raw_path)
    filename = name if not extension else f"{name}.{extension}"
    display_path = f"{path.rstrip('/')}/{filename}" if path else filename
    mime = source.get("mime")
    size = source.get("size")
    snippet = _normalized_snippet(hit)
    tags = _normalized_tags(source)
    sort_values = _sort_values(hit)
    return SearchResult(
        ref=encode_ref(
            ReferenceClaims(
                sid=sid,
                index_id=index_id,
                archive_member=archive_member,
                session_id=session_id,
                name=name,
                extension=extension,
                path=path,
                mime=source.get("mime")
                if isinstance(source.get("mime"), str)
                else None,
                size_bytes=size if isinstance(size, int) and size >= 0 else None,
            ),
            key,
        ),
        index_id=index_id,
        name=filename,
        display_path=display_path,
        mime_type=mime if isinstance(mime, str) else None,
        size_bytes=size if isinstance(size, int) else None,
        modified_at=_mtime_iso(sort_values, sort_field),
        snippet=snippet,
        tags=tags,
        thumbnail_available=isinstance(source.get("thumbnail"), int)
        and source.get("thumbnail", 0) > 0,
        archive_member=archive_member,
        sort=sort_values,
    )


def _normalized_snippet(hit: dict[str, Any]) -> list[dict[str, str]] | None:
    highlights = hit.get("highlight")
    if not isinstance(highlights, dict):
        return None
    value = highlights.get("content") or highlights.get("name")
    if not isinstance(value, str):
        return None
    return _highlight_segments(_unescape(value))


def _normalized_tags(source: dict[str, Any]) -> list[str]:
    tags = source.get("tag", [])
    if not isinstance(tags, list):
        return []
    return [tag for tag in tags if isinstance(tag, str)]


def _sort_values(hit: dict[str, Any]) -> list[str]:
    values = hit.get("sort")
    if not isinstance(values, list):
        return []
    return [str(value) for value in values]


def _mtime_iso(sort_values: list[str], sort_field: str | None) -> str | None:
    if sort_field != "mtime" or not sort_values:
        return None
    try:
        timestamp = int(sort_values[0])
        return (
            datetime.fromtimestamp(timestamp, tz=UTC).isoformat().replace("+00:00", "Z")
        )
    except (OverflowError, OSError, ValueError):
        return None


def _unescape(value: Any) -> str:
    if not isinstance(value, str):
        return ""
    output = bytearray()
    position = 0
    while position < len(value):
        if (
            value[position] == "]"
            and position + 1 < len(value)
            and value[position + 1] == "]"
        ):
            output.extend(b"]")
            position += 2
        elif (
            value[position] == "]"
            and position + 2 < len(value)
            and re.fullmatch(r"[0-9a-fA-F]{2}", value[position + 1 : position + 3])
        ):
            output.append(int(value[position + 1 : position + 3], 16))
            position += 3
        else:
            output.extend(value[position].encode("utf-8"))
            position += 1
    return output.decode("utf-8", errors="replace")


def unescape_filesystem_value(value: Any) -> str:
    """Decode a path field without replacement characters for filesystem use."""
    if not isinstance(value, str):
        raise UpstreamError("sist2 returned an invalid filesystem path")
    output = bytearray()
    position = 0
    while position < len(value):
        if value.startswith("]]", position):
            output.extend(b"]")
            position += 2
        elif (
            value[position] == "]"
            and position + 2 < len(value)
            and re.fullmatch(r"[0-9a-fA-F]{2}", value[position + 1 : position + 3])
        ):
            output.append(int(value[position + 1 : position + 3], 16))
            position += 3
        else:
            output.extend(value[position].encode("utf-8"))
            position += 1
    try:
        return output.decode("utf-8", errors="strict")
    except UnicodeDecodeError as error:
        raise UpstreamError("sist2 returned an ambiguous filesystem path") from error


def _highlight_segments(value: str) -> list[dict[str, str]]:
    segments: list[dict[str, str]] = []
    cursor = 0
    for match in _MARK_RE.finditer(value):
        if match.start() > cursor:
            segments.append(
                {
                    "id": f"segment-{len(segments)}",
                    "text": value[cursor : match.start()],
                    "match": "false",
                }
            )
        segments.append(
            {"id": f"segment-{len(segments)}", "text": match.group(1), "match": "true"}
        )
        cursor = match.end()
    if cursor < len(value):
        segments.append(
            {"id": f"segment-{len(segments)}", "text": value[cursor:], "match": "false"}
        )
    return segments
