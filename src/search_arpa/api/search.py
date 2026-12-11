"""Search, facet, and safe media routes."""

from __future__ import annotations

import base64
import hashlib
import hmac
import json
import re
from collections.abc import AsyncIterator
from contextlib import AbstractAsyncContextManager
from dataclasses import dataclass
from pathlib import Path
from typing import Any, cast
from urllib.parse import quote

import httpx
from fastapi import FastAPI, HTTPException, Request, Response
from fastapi.responses import StreamingResponse

from search_arpa.api.context import ApiContext
from search_arpa.config import IndexPathMapping
from search_arpa.providers.sist2 import (
    SearchResult,
    UpstreamError,
    decode_ref,
    normalize_result,
)
from search_arpa.schemas import SearchFilters, SearchRequest
from search_arpa.trash import UnsafeTargetError, mapped_candidate_path

MAX_PREVIEW_BYTES = 1_048_576
MAX_DOWNLOAD_BYTES = 33_554_432
SAFE_PREVIEW_IMAGE_MIMES = frozenset(
    {
        "image/bmp",
        "image/gif",
        "image/jpeg",
        "image/png",
        "image/tiff",
        "image/webp",
    }
)
SEARCH_SORTS = {
    "relevance": "score",
    "name": "name",
    "modified": "mtime",
    "size": "size",
}


@dataclass(frozen=True)
class CursorClaims:
    """Bind a pagination cursor to one query, session, and signing key."""

    fingerprint: str
    session_id: str
    signing_key: bytes


@dataclass(frozen=True)
class _RelativeFile:
    """An indexed file location relative to its index root."""

    directory: str
    name: str
    extension: str


def _visual_index_ids(info: dict[str, Any], model_id: int) -> list[int]:
    indices = info.get("indices")
    if not isinstance(indices, list):
        return []
    result: list[int] = []
    for index in indices:
        index_id = _visual_index(index, model_id)
        if index_id is not None:
            result.append(index_id)
    return result


def _visual_index(index: object, model_id: int) -> int | None:
    if not isinstance(index, dict):
        return None
    index_id = index.get("id")
    if not isinstance(index_id, int) or isinstance(index_id, bool):
        return None
    if not _has_clip_model(index.get("models"), model_id):
        return None
    return index_id


def _has_clip_model(models: object, model_id: int) -> bool:
    if not isinstance(models, list):
        return False
    return any(
        isinstance(model, dict)
        and model.get("id") == model_id
        and model.get("size") == 512
        for model in models
    )


class SearchRoutes:
    def __init__(self, context: ApiContext) -> None:
        self.context = context

    def register(self, app: FastAPI) -> None:
        app.add_api_route("/api/search", self.search, methods=["POST"])
        app.add_api_route("/api/files/{ref}", self.file_info, methods=["GET"])
        app.add_api_route("/api/files/{ref}/thumbnail", self.thumbnail, methods=["GET"])
        app.add_api_route("/api/files/{ref}/preview", self.preview, methods=["GET"])
        app.add_api_route("/api/files/{ref}/download", self.download, methods=["GET"])

    async def search(self, request: Request, data: SearchRequest) -> dict[str, Any]:
        self.context.check_origin(request)
        session_id = self.context.require_session(request)
        info = await self.context.compatible_info()
        if data.visual is not None:
            visual_indices = _visual_index_ids(info, data.visual.model_id)
            if not visual_indices:
                raise HTTPException(
                    status_code=503,
                    detail="the requested CLIP model is not registered in sist2",
                )
            selected_indices = data.filters.index_ids
            allowed_indices = (
                [index for index in selected_indices if index in visual_indices]
                if selected_indices
                else visual_indices
            )
            if not allowed_indices:
                raise HTTPException(
                    status_code=422,
                    detail="the selected index does not contain this CLIP model",
                )
            if allowed_indices != selected_indices:
                data = data.model_copy(
                    update={
                        "filters": data.filters.model_copy(
                            update={"index_ids": allowed_indices}
                        )
                    }
                )
        fingerprint = cursor_fingerprint(data.model_dump())
        claims = CursorClaims(
            fingerprint=fingerprint,
            session_id=session_id,
            signing_key=self.context.signing_key,
        )
        upstream = build_search_body(data, claims)
        response = await self.context.provider.search(upstream)
        hits = _search_hits(response)
        results = [
            normalize_result(
                hit,
                session_id,
                self.context.signing_key,
                sort_field=SEARCH_SORTS[data.sort],
            )
            for hit in hits
        ]
        items, suppressed = self._suppress_stale(results, info, session_id)
        return _search_response(
            response,
            items,
            hits,
            suppressed,
            claims,
            self.context,
            info,
            data.page_size,
        )

    def _suppress_stale(
        self,
        items: list[SearchResult],
        info: dict[str, Any],
        session_id: str,
    ) -> tuple[list[SearchResult], bool]:
        journal = self.context.journal
        if journal is None:
            return items, False
        stale_candidates: set[Path] = set()
        for stale_index_id, relative_path, _ in journal.stale_paths():
            stale_mapping = self.context.mapped_index(
                info, stale_index_id, require_trash=False
            )
            if stale_mapping is None:
                continue
            directory, _, filename = relative_path.rpartition("/")
            try:
                candidate, normalized_path = mapped_candidate_path(
                    stale_mapping,
                    relative_directory=directory,
                    name=filename,
                    extension="",
                )
            except UnsafeTargetError:
                continue
            if normalized_path == relative_path:
                stale_candidates.add(candidate)
        visible: list[SearchResult] = []
        suppressed = False
        for item in items:
            if self._is_stale(item, info, session_id, stale_candidates):
                suppressed = True
                continue
            visible.append(item)
        return visible, suppressed

    def _is_stale(
        self,
        item: SearchResult,
        info: dict[str, Any],
        session_id: str,
        stale_candidates: set[Path],
    ) -> bool:
        _, index_id, member, name, extension, path, _, _ = decode_ref(
            item.ref, session_id, self.context.signing_key
        )
        if member:
            return False
        mapping = self.context.mapped_index(info, index_id, require_trash=False)
        if mapping is None:
            return False
        return _candidate_is_missing(
            mapping, _RelativeFile(path, name, extension), stale_candidates
        )

    async def file_info(self, ref: str, request: Request) -> dict[str, Any]:
        session_id = self.context.require_session(request, csrf=False)
        sid, index_id, member, name, extension, path, mime, size = (
            self.context.validated_ref(ref, session_id)
        )
        await self.context.validate_document(sid, name, extension, path)
        filename = _filename(name, extension)
        return {
            "ref": ref,
            "index_id": str(index_id),
            "name": filename,
            "display_path": f"{path.rstrip('/')}/{filename}" if path else filename,
            "mime_type": mime,
            "size_bytes": size,
            "archive_member": member,
            "actions": {"preview": not member, "download": not member, "trash": False},
        }

    async def thumbnail(self, ref: str, request: Request) -> Response:
        session_id = self.context.require_session(request, csrf=False)
        sid, _, member, name, extension, path, _, _ = self.context.validated_ref(
            ref, session_id
        )
        if member:
            raise HTTPException(
                status_code=415, detail="archive member thumbnails are unavailable"
            )
        await self.context.validate_document(sid, name, extension, path)
        body, _, _ = await self.context.provider.bytes(
            f"t/{quote(sid, safe='.')}", limit=4_194_304
        )
        media_type = thumbnail_media_type(body)
        return Response(
            body, media_type=media_type, headers={"Cache-Control": "no-store"}
        )

    async def preview(self, ref: str, request: Request) -> dict[str, Any]:
        session_id = self.context.require_session(request, csrf=False)
        sid, _, member, name, extension, path, mime, _ = self.context.validated_ref(
            ref, session_id
        )
        if member:
            raise HTTPException(
                status_code=415, detail="archive member previews are unavailable"
            )
        await self.context.validate_document(sid, name, extension, path)
        if mime in SAFE_PREVIEW_IMAGE_MIMES or mime == "application/pdf":
            return {"kind": "image", "thumbnail_url": f"/api/files/{ref}/thumbnail"}
        if mime != "text/plain":
            raise HTTPException(
                status_code=415, detail="use download for this file type"
            )
        body, _, _ = await self.context.provider.bytes(
            f"f/{quote(sid, safe='.')}", limit=MAX_PREVIEW_BYTES
        )
        return {"kind": "text", "content": decode_preview(body)}

    async def download(self, ref: str, request: Request) -> Response:
        session_id = self.context.require_session(request, csrf=False)
        sid, _, member, name, extension, path, mime, size = self.context.validated_ref(
            ref, session_id
        )
        if member:
            raise HTTPException(
                status_code=415, detail="archive member downloads are unavailable"
            )
        await self.context.validate_document(sid, name, extension, path)
        requested_range = _parse_byte_range(request.headers.get("range"), size)
        upstream_headers = {"Accept-Encoding": "identity"}
        if requested_range is not None:
            upstream_headers["Range"] = (
                f"bytes={requested_range[0]}-{requested_range[1]}"
            )
        stream_context = self.context.provider.stream(
            f"f/{quote(sid, safe='.')}",
            limit=MAX_DOWNLOAD_BYTES,
            request_headers=upstream_headers,
        )
        upstream_response = await stream_context.__aenter__()
        try:
            plan = _download_plan(
                requested_range=requested_range,
                size=size,
                filename=_filename(name, extension),
                upstream=upstream_response,
            )
        except BaseException:
            # The StreamingResponse only owns the stream once validation passes,
            # so every early exit must release it, including cancellation.
            await stream_context.__aexit__(None, None, None)
            raise
        return StreamingResponse(
            _stream_download(
                upstream_response,
                stream_context,
                expected_length=plan.expected_length,
            ),
            media_type=mime or "application/octet-stream",
            headers=plan.headers,
            status_code=plan.status_code,
        )


@dataclass(frozen=True)
class _DownloadPlan:
    status_code: int
    headers: dict[str, str]
    expected_length: int | None


def _download_plan(
    *,
    requested_range: tuple[int, int] | None,
    size: int | None,
    filename: str,
    upstream: httpx.Response,
) -> _DownloadPlan:
    headers = {
        "Content-Disposition": (
            f"attachment; filename*=UTF-8''{quote(filename, safe='')}"
        ),
        "Accept-Ranges": "bytes",
    }
    if requested_range is None:
        if upstream.status_code != 200:
            raise UpstreamError("sist2 returned an incompatible download response")
        expected_length = size
        status_code = 200
    else:
        start, end = requested_range
        content_range = f"bytes {start}-{end}/{size}"
        if (
            upstream.status_code != 206
            or upstream.headers.get("Content-Range") != content_range
        ):
            raise UpstreamError("sist2 returned an incompatible byte range")
        headers["Content-Range"] = content_range
        expected_length = end - start + 1
        status_code = 206
    content_length = upstream.headers.get("Content-Length")
    if content_length is not None:
        if expected_length is not None and int(content_length) != expected_length:
            raise UpstreamError("sist2 returned an incompatible file length")
        headers["Content-Length"] = content_length
    return _DownloadPlan(status_code, headers, expected_length)


_BYTE_RANGE_RE = re.compile(r"bytes=(\d*)-(\d*)", re.IGNORECASE)


def _parse_byte_range(value: str | None, size: int | None) -> tuple[int, int] | None:
    if value is None:
        return None
    first_text, last_text, total = _byte_range_groups(value, size)
    if first_text:
        return _bounded_range(int(first_text), last_text, total)
    if last_text:
        return _suffix_range(int(last_text), total)
    raise _range_not_satisfiable(total)


def _byte_range_groups(value: str, size: int | None) -> tuple[str, str, int]:
    if len(value) > 128:
        raise _range_not_satisfiable(size)
    match = _BYTE_RANGE_RE.fullmatch(value.strip())
    if match is None or size is None or size <= 0:
        raise _range_not_satisfiable(size)
    first_text, last_text = match.groups()
    return first_text, last_text, size


def _bounded_range(first: int, last_text: str, size: int) -> tuple[int, int]:
    last = min(int(last_text), size - 1) if last_text else size - 1
    if first >= size or last < first:
        raise _range_not_satisfiable(size)
    return first, last


def _suffix_range(length: int, size: int) -> tuple[int, int]:
    if length <= 0:
        raise _range_not_satisfiable(size)
    return max(size - length, 0), size - 1


def _range_not_satisfiable(size: int | None) -> HTTPException:
    total = str(size) if size is not None and size >= 0 else "*"
    return HTTPException(
        status_code=416,
        detail="requested byte range is not satisfiable",
        headers={"Content-Range": f"bytes */{total}"},
    )


async def _stream_download(
    upstream_response: httpx.Response,
    stream_context: AbstractAsyncContextManager[httpx.Response],
    *,
    expected_length: int | None,
) -> AsyncIterator[bytes]:
    transferred = 0
    try:
        async for chunk in upstream_response.aiter_bytes():
            transferred += len(chunk)
            if transferred > MAX_DOWNLOAD_BYTES:
                raise UpstreamError("the file exceeds the configured download limit")
            yield chunk
        if expected_length is not None and transferred != expected_length:
            raise UpstreamError("sist2 returned an incomplete file")
    except httpx.TimeoutException as error:
        raise UpstreamError("sist2 did not finish serving this file") from error
    except httpx.HTTPError as error:
        raise UpstreamError("sist2 could not finish serving this file") from error
    finally:
        await stream_context.__aexit__(None, None, None)


def cursor_fingerprint(body: dict[str, Any]) -> str:
    without_cursor = {key: value for key, value in body.items() if key != "cursor"}
    encoded = json.dumps(without_cursor, sort_keys=True, separators=(",", ":")).encode()
    return hashlib.sha256(encoded).hexdigest()


def encode_cursor(sort: list[str], claims: CursorClaims) -> str:
    payload = json.dumps(
        {
            "after": sort,
            "query": claims.fingerprint,
            "session": claims.session_id,
        },
        separators=(",", ":"),
        sort_keys=True,
    ).encode()
    signature = hmac.new(claims.signing_key, payload, hashlib.sha256).digest()
    return base64.urlsafe_b64encode(payload + signature).decode().rstrip("=")


def build_search_body(data: SearchRequest, claims: CursorClaims) -> dict[str, Any]:
    body: dict[str, Any] = {
        "pageSize": data.page_size,
        "sort": SEARCH_SORTS[data.sort],
        "searchInPath": True,
        "highlight": True,
        "highlightContextSize": 100,
    }
    if data.query:
        body["query"] = '"' + data.query.replace('"', '""') + '"'
    if data.visual is not None:
        # The text is represented by the CLIP vector in visual mode. Keeping
        # it as an FTS query would restrict results to lexical matches.
        body["query"] = ""
        body["model"] = data.visual.model_id
        body["embedding"] = data.visual.embedding
        body["sort"] = "embedding"
        body["sortAsc"] = False
    elif data.sort == "name":
        body["sortAsc"] = True
    elif data.sort in {"modified", "size"}:
        body["sortAsc"] = False
    if data.cursor is None:
        body["fetchAggregations"] = True
    else:
        body["after"] = decode_cursor(data.cursor, claims)
    _add_filters(body, data.filters)
    return body


def _add_filters(body: dict[str, Any], filters: SearchFilters) -> None:
    fields = (
        ("indexIds", filters.index_ids),
        ("mimeTypes", filters.mime_types),
        ("paths", filters.paths),
        ("tags", [_sist2_tag_filter(tag) for tag in filters.tags]),
        ("sizeMin", filters.size_min),
        ("sizeMax", filters.size_max),
        ("dateMin", filters.date_min),
        ("dateMax", filters.date_max),
    )
    for key, value in fields:
        if value:
            body[key] = value


def _sist2_tag_filter(tag: str) -> str:
    """Use the PII tag parent because sist2 matches descendants, not exact tags."""
    if tag.startswith("pii."):
        return re.sub(r"\.#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$", "", tag)
    return tag


def decode_cursor(token: str, claims: CursorClaims) -> list[str]:
    value, signature, payload = _cursor_parts(token)
    _validate_cursor(value, signature, payload, claims)
    return cast(list[str], value["after"])


def _cursor_parts(token: str) -> tuple[dict[str, Any], bytes, bytes]:
    try:
        raw = base64.urlsafe_b64decode(token + "=" * (-len(token) % 4))
        payload, signature = raw[:-32], raw[-32:]
        value = json.loads(payload)
    except (ValueError, json.JSONDecodeError) as error:
        raise HTTPException(status_code=400, detail="invalid search cursor") from error
    if not isinstance(value, dict):
        raise HTTPException(status_code=400, detail="invalid search cursor")
    return value, signature, payload


def _validate_cursor(
    value: dict[str, Any],
    signature: bytes,
    payload: bytes,
    claims: CursorClaims,
) -> None:
    expected = hmac.new(claims.signing_key, payload, hashlib.sha256).digest()
    if not hmac.compare_digest(signature, expected):
        raise HTTPException(status_code=400, detail="invalid search cursor")
    if (
        value.get("query") != claims.fingerprint
        or value.get("session") != claims.session_id
    ):
        raise HTTPException(status_code=400, detail="invalid search cursor")
    after = value.get("after")
    if not isinstance(after, list) or not after:
        raise HTTPException(status_code=400, detail="invalid search cursor")
    if any(not isinstance(part, str) for part in after):
        raise HTTPException(status_code=400, detail="invalid search cursor")


def _search_hits(response: dict[str, Any]) -> list[dict[str, Any]]:
    hits = response.get("hits")
    raw_hits = hits.get("hits") if isinstance(hits, dict) else None
    if not isinstance(raw_hits, list) or any(
        not isinstance(hit, dict) for hit in raw_hits
    ):
        raise UpstreamError("sist2 returned an incompatible search response")
    return raw_hits


def _search_response(
    response: dict[str, Any],
    items: list[SearchResult],
    hits: list[dict[str, Any]],
    suppressed: bool,
    claims: CursorClaims,
    context: ApiContext,
    info: dict[str, Any],
    page_size: int,
) -> dict[str, Any]:
    total = _search_total(response)
    next_cursor = _next_cursor(hits, page_size, claims)
    warnings = []
    if suppressed:
        total = None
        warnings.append(
            "Some files are hidden after Trash; sist2 totals remain stale "
            "until refresh."
        )
    return {
        "items": [
            _serialize_item(item, claims.session_id, context, info) for item in items
        ],
        "next_cursor": next_cursor,
        "total": total,
        "total_relation": "eq" if total is not None and not suppressed else "unknown",
        "warnings": warnings,
    }


def _search_total(response: dict[str, Any]) -> int | None:
    aggregates = response.get("aggregations")
    total_count = (
        aggregates.get("total_count") if isinstance(aggregates, dict) else None
    )
    total = total_count.get("value") if isinstance(total_count, dict) else None
    return total if isinstance(total, int) else None


def _next_cursor(
    hits: list[dict[str, Any]],
    page_size: int,
    claims: CursorClaims,
) -> str | None:
    if not hits or len(hits) != page_size:
        return None
    raw_sort = hits[-1].get("sort")
    if not isinstance(raw_sort, list) or any(
        not isinstance(value, str) for value in raw_sort
    ):
        return None
    return encode_cursor(raw_sort, claims)


def _serialize_item(
    item: SearchResult,
    session_id: str,
    context: ApiContext,
    info: dict[str, Any],
) -> dict[str, Any]:
    trash_reason = context.trash_unavailable_reason(info, item.ref, session_id)
    return {
        "ref": item.ref,
        "index_id": str(item.index_id),
        "name": item.name,
        "display_path": item.display_path,
        "mime_type": item.mime_type,
        "size_bytes": item.size_bytes,
        "modified_at": item.modified_at,
        "snippet": item.snippet,
        "tags": item.tags,
        "thumbnail_available": item.thumbnail_available,
        "archive_member": item.archive_member,
        "thumbnail_url": f"/api/files/{item.ref}/thumbnail"
        if item.thumbnail_available and not item.archive_member
        else None,
        "actions": {
            "preview": _preview_available(item),
            "download": not item.archive_member,
            "trash": trash_reason is None,
        },
        "trash_reason": trash_reason,
    }


def _preview_available(item: SearchResult) -> bool:
    return (
        item.mime_type in SAFE_PREVIEW_IMAGE_MIMES | {"text/plain"}
        or (item.mime_type == "application/pdf" and item.thumbnail_available)
    ) and not item.archive_member


def _candidate_is_missing(
    mapping: IndexPathMapping,
    file: _RelativeFile,
    stale_candidates: set[Path],
) -> bool:
    try:
        candidate, relative_path = mapped_candidate_path(
            mapping,
            relative_directory=file.directory,
            name=file.name,
            extension=file.extension,
        )
    except UnsafeTargetError:
        return False
    if relative_path != candidate.relative_to(mapping.host_root).as_posix():
        return False
    if candidate not in stale_candidates:
        return False
    try:
        candidate.lstat()
    except FileNotFoundError:
        return True
    except OSError:
        return False
    return False


def _filename(name: str, extension: str) -> str:
    return f"{name}.{extension}" if extension else name


def thumbnail_media_type(body: bytes) -> str:
    if body.startswith(b"RIFF") and body[8:12] == b"WEBP":
        return "image/webp"
    if body.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if body.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    raise HTTPException(status_code=415, detail="thumbnail format is unsupported")


def decode_preview(body: bytes) -> str:
    try:
        return body.decode("utf-8")
    except UnicodeDecodeError as error:
        raise HTTPException(
            status_code=415, detail="text preview is not valid UTF-8"
        ) from error
