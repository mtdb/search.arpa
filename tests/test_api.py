"""Synthetic HTTP tests for the local API; these are not sist2 integration tests."""

from __future__ import annotations

import asyncio
import json
import multiprocessing
import os
import re
import shutil
import sys
import time
import uuid
from collections.abc import Awaitable, Callable, Iterator, Sequence
from dataclasses import asdict, dataclass
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Any, cast
from urllib.parse import unquote

import httpx
import pytest
from fastapi import FastAPI, HTTPException, Request
from pydantic import ValidationError

from search_arpa import main as search_arpa_main
from search_arpa.api import trash as trash_api
from search_arpa.api.search import (
    CursorClaims,
    build_search_body,
    decode_cursor,
    encode_cursor,
)
from search_arpa.api.session import SessionRoutes
from search_arpa.config import (
    AppConfig,
    FilesystemConfig,
    IndexPathMapping,
    RefreshConfig,
    ServerConfig,
    Sist2Config,
)
from search_arpa.journal import JournalItem, TrashJournal
from search_arpa.main import create_app
from search_arpa.schemas import SearchRequest
from search_arpa.trash import map_regular_file, send_to_desktop_trash

APP_ORIGIN = "http://127.0.0.1:18765"
SIST2_ORIGIN = "http://127.0.0.1:14091"
BOOTSTRAP_SECRET = b"synthetic-test-secret-for-search-arpa"
INDEX_ID = 10
DOCUMENT_ID = 7
DOCUMENT_DECIMAL_ID = str((INDEX_ID << 32) | DOCUMENT_ID)
DOCUMENT_SID = f"{INDEX_ID:08x}.{DOCUMENT_ID:08x}"
UPSTREAM_ROOT = "/fixture/corpus/"
SYNTHETIC_NOTE_TEXT = "Synthetic local note and text.\n"
SYNTHETIC_NOTE = SYNTHETIC_NOTE_TEXT.encode()
ApiCase = Callable[[httpx.AsyncClient], Awaitable[None]]


@pytest.fixture
def local_filesystem_tmp_path() -> Iterator[Path]:
    with TemporaryDirectory(prefix=".search-arpa-api-trash-", dir=Path.cwd()) as root:
        yield Path(root)


def auth_headers(csrf: str) -> dict[str, str]:
    return {"Origin": APP_ORIGIN, "X-CSRF-Token": csrf}


async def search_local(
    client: httpx.AsyncClient,
    csrf: str,
    *,
    filters: dict[str, Any] | None = None,
) -> httpx.Response:
    body: dict[str, Any] = {"query": "local"}
    if filters is not None:
        body["filters"] = filters
    return await client.post("/api/search", json=body, headers=auth_headers(csrf))


async def get_capabilities(client: httpx.AsyncClient) -> dict[str, Any]:
    response = await client.get("/api/capabilities")
    assert response.status_code == 200
    return cast(dict[str, Any], response.json())


def require_desktop_trash_backend() -> None:
    if shutil.which("gio") is None:
        pytest.skip("GIO is not installed")
    if os.getuid() == 0:
        pytest.skip("Trash integration must run as an unprivileged user")


def synthetic_transport(
    *,
    version: str = "4.1.2",
    mime_type: str = "text/plain",
    thumbnail: int = 0,
    redirect_thumbnail: bool = False,
    missing_document: bool = False,
    models: list[dict[str, Any]] | None = None,
    rewrite_url: str | None = None,
    index_ids: Sequence[int] = (INDEX_ID,),
) -> tuple[httpx.MockTransport, list[dict[str, Any]]]:
    requests: list[dict[str, Any]] = []

    def index_listing() -> httpx.Response:
        return httpx.Response(
            200,
            json={
                "version": version,
                "searchBackend": "sqlite",
                "indices": [
                    {
                        "id": index_id,
                        "name": f"synthetic-{index_id}",
                        "root": UPSTREAM_ROOT,
                        "rewriteUrl": rewrite_url,
                        "models": models or [],
                    }
                    for index_id in index_ids
                ],
            },
        )

    def search_results() -> httpx.Response:
        hits = []
        for index_id in index_ids:
            decimal_id = str((index_id << 32) | DOCUMENT_ID)
            hits.append(
                {
                    "_id": decimal_id,
                    "_source": {
                        "index": index_id,
                        "name": "local-note",
                        "extension": "txt",
                        "path": "notes",
                        "mime": mime_type,
                        "size": 31,
                        "thumbnail": thumbnail,
                        "tag": ["synthetic"],
                    },
                    "highlight": {
                        "content": ("Synthetic <mark>local</mark> note &amp; text.")
                    },
                    "sort": ["-1.25", decimal_id],
                }
            )
        return httpx.Response(
            200,
            json={
                "hits": {"hits": hits},
                "aggregations": {"total_count": {"value": len(hits)}},
            },
        )

    def document_metadata() -> httpx.Response:
        if missing_document:
            return httpx.Response(404)
        return httpx.Response(
            200,
            json={"name": "local-note", "extension": "txt", "path": "notes"},
        )

    def file_content(request: httpx.Request) -> httpx.Response:
        range_header = request.headers.get("range")
        if range_header:
            match = re.fullmatch(r"bytes=(\d+)-(\d+)", range_header)
            if match is None:
                return httpx.Response(416)
            start, end = (int(value) for value in match.groups())
            return httpx.Response(
                206,
                content=SYNTHETIC_NOTE[start : end + 1],
                headers={
                    "Content-Type": "text/plain",
                    "Accept-Ranges": "bytes",
                    "Content-Range": f"bytes {start}-{end}/{len(SYNTHETIC_NOTE)}",
                },
            )
        return httpx.Response(
            200,
            content=SYNTHETIC_NOTE,
            headers={"Content-Type": "text/plain", "Accept-Ranges": "bytes"},
        )

    async def respond(request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content) if request.content else None
        recorded_request = {
            "method": request.method,
            "path": request.url.path,
            "body": body,
        }
        range_header = request.headers.get("range")
        if range_header is not None:
            recorded_request["range"] = range_header
        requests.append(recorded_request)

        path = request.url.path
        if path == "/i":
            return index_listing()
        if path == "/fts/search":
            return search_results()
        if path.startswith("/fts/d/"):
            return document_metadata()
        if path.startswith("/f/"):
            return file_content(request)
        if path.startswith("/t/") and redirect_thumbnail:
            return httpx.Response(308, headers={"Location": "http://example.invalid/a"})
        if path == "/fts/mimetypes":
            return httpx.Response(200, json=[{"mime": "text/plain", "count": 1}])
        if path == "/fts/tags":
            return httpx.Response(200, json=[{"tag": "synthetic", "count": 1}])
        return httpx.Response(404)

    return httpx.MockTransport(respond), requests


def app_config() -> AppConfig:
    return AppConfig(
        server=ServerConfig(port=18765, allowed_origins=[APP_ORIGIN]),
        sist2=Sist2Config(
            base_url=SIST2_ORIGIN,
            allowed_origins=[SIST2_ORIGIN],
        ),
    )


def trash_app_config(
    root: Path,
    *,
    allow_trash: bool = True,
    index_ids: Sequence[int] = (INDEX_ID,),
) -> AppConfig:
    return AppConfig(
        server=ServerConfig(port=18765, allowed_origins=[APP_ORIGIN]),
        sist2=Sist2Config(
            base_url=SIST2_ORIGIN,
            allowed_origins=[SIST2_ORIGIN],
        ),
        filesystem=FilesystemConfig(
            index_mappings=[
                IndexPathMapping(
                    index_id=index_id,
                    upstream_root=UPSTREAM_ROOT,
                    host_root=root,
                    allow_trash=allow_trash,
                )
                for index_id in index_ids
            ]
        ),
    )


@dataclass(frozen=True)
class SyntheticTrashFixture:
    """Isolated file tree, journal and XDG trash environment for a trash test."""

    tmp_path: Path
    root: Path
    target: Path
    home: Path
    xdg_data_home: Path
    journal_path: Path

    @property
    def trash_root(self) -> Path:
        return self.xdg_data_home / "Trash"

    @property
    def note_directory(self) -> Path:
        return self.target.parent

    @property
    def environment(self) -> dict[str, str]:
        return {"HOME": str(self.home), "XDG_DATA_HOME": str(self.xdg_data_home)}

    def start_app(
        self,
        transport: httpx.MockTransport | None = None,
        *,
        allow_trash: bool = True,
        index_ids: Sequence[int] = (INDEX_ID,),
    ) -> FastAPI:
        return create_app(
            trash_app_config(self.root, allow_trash=allow_trash, index_ids=index_ids),
            bootstrap_secret=BOOTSTRAP_SECRET,
            upstream_transport=transport or synthetic_transport()[0],
            journal_path=self.journal_path,
            trash_environment=self.environment,
        )


def prepare_trash_fixture(
    tmp_path: Path,
    *,
    name: str = "local-note.txt",
    content: bytes | None = SYNTHETIC_NOTE,
    note_directory: bool = True,
) -> SyntheticTrashFixture:
    (tmp_path / ".search-arpa-synthetic-fixture").touch()
    root = tmp_path / "mapped-root"
    target = (root / "notes" / name) if note_directory else (root / name)
    target.parent.mkdir(parents=True, mode=0o700)
    if content is not None:
        target.write_bytes(content)
    home = tmp_path / "home"
    xdg_data_home = tmp_path / "xdg-data"
    home.mkdir(mode=0o700)
    xdg_data_home.mkdir(mode=0o700)
    return SyntheticTrashFixture(
        tmp_path=tmp_path,
        root=root,
        target=target,
        home=home,
        xdg_data_home=xdg_data_home,
        journal_path=tmp_path / "state" / "operations.sqlite3",
    )


def run_api(app: FastAPI, case: ApiCase) -> None:
    async def run() -> None:
        async with (
            app.router.lifespan_context(app),
            httpx.AsyncClient(
                transport=httpx.ASGITransport(app=app), base_url=APP_ORIGIN
            ) as client,
        ):
            await case(client)

    asyncio.run(run())


async def login(client: httpx.AsyncClient) -> str:
    response = await client.post(
        "/api/login",
        json={"secret": BOOTSTRAP_SECRET.decode()},
        headers={"Origin": APP_ORIGIN},
    )
    assert response.status_code == 200
    csrf = (await client.get("/api/session")).json()["csrf_token"]
    assert isinstance(csrf, str)
    return csrf


def test_login_csrf_and_read_only_capabilities() -> None:
    transport, _ = synthetic_transport()
    app = create_app(
        app_config(),
        bootstrap_secret=BOOTSTRAP_SECRET,
        upstream_transport=transport,
    )

    async def scenario(client: httpx.AsyncClient) -> None:
        health = await client.get("/api/health")
        assert health.json() == {"status": "ok"}
        csp = health.headers["content-security-policy"]
        assert "'wasm-unsafe-eval'" in csp
        assert "'unsafe-eval'" not in csp
        unauthenticated = await client.get("/api/capabilities")
        assert unauthenticated.status_code == 401
        unauthenticated_index_status = await client.get("/api/index/status")
        assert unauthenticated_index_status.status_code == 401
        invalid_login = await client.post("/api/login", json={"secret": "invalid"})
        assert invalid_login.status_code == 403
        login_response = await client.post(
            "/api/login",
            json={"secret": BOOTSTRAP_SECRET.decode()},
            headers={"Origin": APP_ORIGIN},
        )
        assert login_response.status_code == 200
        cookie = login_response.headers["set-cookie"].lower()
        assert "httponly" in cookie
        assert "samesite=strict" in cookie
        csrf = (await client.get("/api/session")).json()["csrf_token"]
        assert isinstance(csrf, str)
        capabilities = await client.get("/api/capabilities")
        assert capabilities.json()["features"]["trash"] is False
        assert capabilities.json()["features"]["refresh"] is False
        assert capabilities.json()["models"] == []
        assert capabilities.json()["features"]["visual_search"] is False
        unavailable_refresh = await client.post(
            "/api/refresh",
            json={},
            headers={"Origin": APP_ORIGIN, "X-CSRF-Token": csrf},
        )
        assert unavailable_refresh.status_code == 503
        rejected = await client.post(
            "/api/search",
            json={"query": "local"},
            headers={"Origin": APP_ORIGIN},
        )
        assert rejected.status_code == 403

    run_api(app, scenario)


def test_host_origin_csrf_and_media_guards_reject_before_upstream_access() -> None:
    transport, upstream_requests = synthetic_transport()
    app = create_app(
        app_config(),
        bootstrap_secret=BOOTSTRAP_SECRET,
        upstream_transport=transport,
    )

    async def scenario(client: httpx.AsyncClient) -> None:
        bad_host = await client.get(
            "/api/session", headers={"Host": "attacker.invalid"}
        )
        assert bad_host.status_code == 403
        assert bad_host.json()["detail"] == "request host is not allowed"
        assert bad_host.headers["x-content-type-options"] == "nosniff"
        assert bad_host.headers["cache-control"] == "no-store"

        unauthenticated_media = await client.get("/api/files/not-a-reference/preview")
        assert unauthenticated_media.status_code == 401

        csrf = await login(client)
        missing_csrf = await client.post(
            "/api/search",
            json={"query": "synthetic"},
            headers={"Origin": APP_ORIGIN},
        )
        assert missing_csrf.status_code == 403

        wrong_origin = await client.post(
            "/api/search",
            json={"query": "synthetic"},
            headers={
                "Origin": "http://attacker.invalid",
                "X-CSRF-Token": csrf,
            },
        )
        assert wrong_origin.status_code == 403
        assert upstream_requests == []

    run_api(app, scenario)


def test_capabilities_discover_models_without_exposing_urls_or_enabling_search() -> (
    None
):
    model_metadata = [
        {"id": 3, "name": "Synthetic CLIP", "url": "models/encoder.onnx", "size": 512},
        {"id": 3, "name": "duplicate", "url": "https://fixture.invalid/duplicate.onnx"},
        {"id": 4, "name": "Registered without encoder", "url": ""},
        {"id": True, "name": "Invalid boolean ID", "url": "unexpected"},
        {"id": 5, "name": "   ", "url": "unexpected"},
    ]
    transport, _ = synthetic_transport(models=model_metadata)
    app = create_app(
        app_config(),
        bootstrap_secret=BOOTSTRAP_SECRET,
        upstream_transport=transport,
    )

    async def scenario(client: httpx.AsyncClient) -> None:
        await login(client)
        response = await client.get("/api/capabilities")
        assert response.status_code == 200
        body = response.json()
        assert body["models"] == [
            {
                "id": 3,
                "name": "Synthetic CLIP",
                "text_encoder_registered": True,
                "size": 512,
            },
            {
                "id": 4,
                "name": "Registered without encoder",
                "text_encoder_registered": False,
                "size": None,
            },
        ]
        assert body["features"]["visual_search"] is False
        assert "url" not in str(body["models"])

    run_api(app, scenario)


def test_visual_search_body_matches_pinned_upstream_query_shape() -> None:
    embedding = [0.125] * 512
    data = SearchRequest.model_validate(
        {
            "query": "synthetic beach",
            "filters": {"index_ids": [INDEX_ID], "mime_types": ["image/jpeg"]},
            "visual": {"model_id": 3, "embedding": embedding},
        }
    )

    body = build_search_body(
        data,
        CursorClaims(
            fingerprint="synthetic-fingerprint",
            session_id="synthetic-session",
            signing_key=BOOTSTRAP_SECRET,
        ),
    )

    assert body["model"] == 3
    assert body["embedding"] == embedding
    assert body["query"] == ""
    assert body["sort"] == "embedding"
    assert body["sortAsc"] is False
    assert body["indexIds"] == [INDEX_ID]
    assert body["mimeTypes"] == ["image/jpeg"]


def test_search_accepts_all_mime_facets_from_a_large_index() -> None:
    mime_types = [f"application/x-type-{index}" for index in range(111)]

    data = SearchRequest.model_validate(
        {"query": "synthetic", "filters": {"mime_types": mime_types}}
    )

    assert data.filters.mime_types == mime_types
    with pytest.raises(ValidationError):
        SearchRequest.model_validate(
            {
                "query": "synthetic",
                "filters": {
                    "mime_types": [
                        f"application/x-type-{index}" for index in range(257)
                    ]
                },
            }
        )


def test_pii_color_tag_filter_uses_sist2_parent_tag() -> None:
    data = SearchRequest.model_validate(
        {
            "query": "Mauricio",
            "filters": {"tags": ["pii.detected.#dc2626", "synthetic.tag"]},
        }
    )

    body = build_search_body(
        data,
        CursorClaims(
            fingerprint="synthetic-fingerprint",
            session_id="synthetic-session",
            signing_key=BOOTSTRAP_SECRET,
        ),
    )

    assert body["tags"] == ["pii.detected", "synthetic.tag"]


def test_cursor_round_trip_is_bound_to_query_and_session() -> None:
    claims = CursorClaims(
        fingerprint="synthetic-fingerprint",
        session_id="synthetic-session",
        signing_key=BOOTSTRAP_SECRET,
    )
    after = ["-1.25", DOCUMENT_DECIMAL_ID]

    cursor = encode_cursor(after, claims)

    assert decode_cursor(cursor, claims) == after
    for mismatch in (
        CursorClaims(claims.fingerprint, "other-session", claims.signing_key),
        CursorClaims("other-fingerprint", claims.session_id, claims.signing_key),
        CursorClaims(claims.fingerprint, claims.session_id, b"other-signing-key"),
    ):
        with pytest.raises(HTTPException) as rejected:
            decode_cursor(cursor, mismatch)
        assert rejected.value.status_code == 400


def test_visual_search_refuses_unregistered_models() -> None:
    transport, upstream_requests = synthetic_transport(
        models=[
            {
                "id": 3,
                "name": "Synthetic CLIP",
                "url": "https://fixture.invalid/synthetic.onnx",
                "size": 512,
            }
        ]
    )
    app = create_app(
        app_config(),
        bootstrap_secret=BOOTSTRAP_SECRET,
        upstream_transport=transport,
    )

    async def scenario(client: httpx.AsyncClient) -> None:
        csrf = await login(client)
        response = await client.post(
            "/api/search",
            json={
                "query": "synthetic beach",
                "visual": {"model_id": 99, "embedding": [0.125] * 512},
            },
            headers={"Origin": APP_ORIGIN, "X-CSRF-Token": csrf},
        )
        assert response.status_code == 503
        assert "not registered" in response.json()["detail"]
        assert [item["path"] for item in upstream_requests] == ["/i"]

    run_api(app, scenario)


def test_visual_search_defaults_to_indexes_with_the_requested_model() -> None:
    transport, upstream_requests = synthetic_transport(
        models=[
            {
                "id": 3,
                "name": "Synthetic CLIP",
                "url": "https://fixture.invalid/synthetic.onnx",
                "size": 512,
            }
        ]
    )
    app = create_app(
        app_config(),
        bootstrap_secret=BOOTSTRAP_SECRET,
        upstream_transport=transport,
    )

    async def scenario(client: httpx.AsyncClient) -> None:
        csrf = await login(client)
        response = await client.post(
            "/api/search",
            json={
                "query": "synthetic beach",
                "visual": {"model_id": 3, "embedding": [0.125] * 512},
            },
            headers={"Origin": APP_ORIGIN, "X-CSRF-Token": csrf},
        )
        assert response.status_code == 200
        search_request = next(
            request for request in upstream_requests if request["path"] == "/fts/search"
        )
        assert search_request["body"]["query"] == ""
        assert search_request["body"]["indexIds"] == [INDEX_ID]

    run_api(app, scenario)


def test_successful_logins_do_not_consume_failed_attempt_limit() -> None:
    transport, _ = synthetic_transport()
    app = create_app(
        app_config(),
        bootstrap_secret=BOOTSTRAP_SECRET,
        upstream_transport=transport,
    )

    async def scenario(client: httpx.AsyncClient) -> None:
        for _ in range(6):
            response = await client.post(
                "/api/login",
                json={"secret": BOOTSTRAP_SECRET.decode()},
                headers={"Origin": APP_ORIGIN},
            )
            assert response.status_code == 200

    run_api(app, scenario)


def test_refresh_runs_only_the_explicit_operator_argv(tmp_path: Path) -> None:
    marker = tmp_path / "synthetic-refresh-marker.txt"
    transport, requests = synthetic_transport()
    config = AppConfig(
        server=ServerConfig(port=18765, allowed_origins=[APP_ORIGIN]),
        sist2=Sist2Config(
            base_url=SIST2_ORIGIN,
            allowed_origins=[SIST2_ORIGIN],
        ),
        refresh=RefreshConfig(
            command=[
                sys.executable,
                "-c",
                "from pathlib import Path; import sys; "
                "Path(sys.argv[1]).write_text('synthetic refresh', encoding='utf-8')",
                str(marker),
            ],
            working_directory=tmp_path,
            timeout_seconds=5,
        ),
    )
    app = create_app(
        config,
        bootstrap_secret=BOOTSTRAP_SECRET,
        upstream_transport=transport,
    )

    async def scenario(client: httpx.AsyncClient) -> None:
        csrf = await login(client)
        capabilities = await client.get("/api/capabilities")
        assert capabilities.json()["features"]["refresh"] is True
        response = await client.post(
            "/api/refresh",
            json={},
            headers={"Origin": APP_ORIGIN, "X-CSRF-Token": csrf},
        )
        assert response.status_code == 200
        assert response.json() == {"status": "completed"}
        assert marker.read_text(encoding="utf-8") == "synthetic refresh"

    run_api(app, scenario)
    assert requests.count({"method": "GET", "path": "/i", "body": None}) == 3


def test_reconcile_requires_verified_document_absence_with_read_only_mapping(
    tmp_path: Path,
) -> None:
    transport, _ = synthetic_transport(missing_document=True)
    journal_path = tmp_path / "state" / "operations.sqlite3"
    journal = TrashJournal(journal_path)
    intent = journal.create_intent(
        "synthetic-operation-session",
        [
            JournalItem(
                index_id=INDEX_ID,
                relative_path="notes/local-note.txt",
                identity={
                    "device": 1,
                    "inode": 2,
                    "size": 31,
                    "mtime_ns": 4,
                    "ctime_ns": 5,
                },
                item={"sid": DOCUMENT_SID, "ref": "synthetic-reference"},
            )
        ],
    )
    journal.begin_commit(intent, "synthetic-operation-session", "synthetic-key")
    journal.mark_processing(intent, 0)
    journal.record_outcome(intent, 0, "trashed")
    journal.finish(intent)

    app = create_app(
        trash_app_config(tmp_path / "files", allow_trash=False),
        bootstrap_secret=BOOTSTRAP_SECRET,
        upstream_transport=transport,
        journal_path=journal_path,
    )

    async def scenario(client: httpx.AsyncClient) -> None:
        csrf = await login(client)
        capabilities = await client.get("/api/capabilities")
        assert capabilities.json()["features"]["trash"] is False
        assert capabilities.json()["features"]["reconcile"] is True
        before_reconcile = await client.get("/api/index/status")
        assert before_reconcile.json() == {
            "pending_reconciliation": 1,
            "refresh_available": False,
        }
        response = await client.post(
            "/api/reconcile",
            json={},
            headers={"Origin": APP_ORIGIN, "X-CSRF-Token": csrf},
        )
        assert response.status_code == 200
        assert response.json() == {"checked": 1, "reconciled": 1, "pending": 0}
        after_reconcile = await client.get("/api/index/status")
        assert after_reconcile.json()["pending_reconciliation"] == 0

    run_api(app, scenario)


def test_search_normalizes_highlights_and_safe_preview(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    transport, requests = synthetic_transport()
    app = create_app(
        app_config(),
        bootstrap_secret=BOOTSTRAP_SECRET,
        upstream_transport=transport,
    )

    async def scenario(client: httpx.AsyncClient) -> None:
        csrf = await login(client)
        response = await client.post(
            "/api/search",
            json={
                "query": "local phrase",
                "filters": {"index_ids": [INDEX_ID], "tags": ["synthetic"]},
            },
            headers={"Origin": APP_ORIGIN, "X-CSRF-Token": csrf},
        )
        assert response.status_code == 200
        data = response.json()
        assert data["total"] == 1
        assert data["items"][0]["name"] == "local-note.txt"
        assert data["items"][0]["actions"]["trash"] is False
        assert data["items"][0]["snippet"] == [
            {"id": "segment-0", "text": "Synthetic ", "match": "false"},
            {"id": "segment-1", "text": "local", "match": "true"},
            {"id": "segment-2", "text": " note &amp; text.", "match": "false"},
        ]
        upstream_search = next(
            item for item in requests if item["path"] == "/fts/search"
        )
        assert upstream_search["body"]["query"] == '"local phrase"'
        assert upstream_search["body"]["indexIds"] == [INDEX_ID]
        assert upstream_search["body"]["tags"] == ["synthetic"]

        reference = data["items"][0]["ref"]
        preview = await client.get(f"/api/files/{reference}/preview")
        assert preview.status_code == 200
        assert preview.json() == {
            "kind": "text",
            "content": "Synthetic local note and text.\n",
        }
        download = await client.get(f"/api/files/{reference}/download")
        assert download.content == b"Synthetic local note and text.\n"
        assert "attachment" in download.headers["content-disposition"]
        ranged = await client.get(
            f"/api/files/{reference}/download", headers={"Range": "bytes=0-8"}
        )
        assert ranged.status_code == 206
        assert ranged.content == b"Synthetic"
        assert ranged.headers["content-range"] == "bytes 0-8/31"
        upstream_range = next(
            item
            for item in requests
            if item["path"] == f"/f/{DOCUMENT_SID}" and item.get("range")
        )
        assert upstream_range["range"] == "bytes=0-8"
        unsatisfiable = await client.get(
            f"/api/files/{reference}/download", headers={"Range": "bytes=31-"}
        )
        assert unsatisfiable.status_code == 416
        assert unsatisfiable.headers["content-range"] == "bytes */31"
        monkeypatch.setattr("search_arpa.api.search.MAX_DOWNLOAD_BYTES", 16)
        oversized = await client.get(f"/api/files/{reference}/download")
        assert oversized.status_code == 502
        invalid_ref = await client.get("/api/files/not-a-reference/preview")
        assert invalid_ref.status_code == 404

    run_api(app, scenario)


@pytest.mark.parametrize("mime_type", ["image/svg+xml", "text/html"])
def test_active_content_mime_is_not_available_for_preview(mime_type: str) -> None:
    transport, requests = synthetic_transport(mime_type=mime_type)
    app = create_app(
        app_config(),
        bootstrap_secret=BOOTSTRAP_SECRET,
        upstream_transport=transport,
    )

    async def scenario(client: httpx.AsyncClient) -> None:
        csrf = await login(client)
        search = await client.post(
            "/api/search",
            json={"query": "local", "filters": {"index_ids": [INDEX_ID]}},
            headers={"Origin": APP_ORIGIN, "X-CSRF-Token": csrf},
        )
        item = search.json()["items"][0]
        assert item["actions"]["preview"] is False
        preview = await client.get(f"/api/files/{item['ref']}/preview")
        assert preview.status_code == 415
        assert not any(request["path"] == f"/f/{DOCUMENT_SID}" for request in requests)

    run_api(app, scenario)


@pytest.mark.parametrize("thumbnail, preview_available", [(1, True), (0, False)])
def test_pdf_preview_uses_existing_thumbnail(
    thumbnail: int, preview_available: bool
) -> None:
    transport, requests = synthetic_transport(
        mime_type="application/pdf", thumbnail=thumbnail
    )
    app = create_app(
        app_config(),
        bootstrap_secret=BOOTSTRAP_SECRET,
        upstream_transport=transport,
    )

    async def scenario(client: httpx.AsyncClient) -> None:
        csrf = await login(client)
        search = await client.post(
            "/api/search",
            json={"query": "local", "filters": {"index_ids": [INDEX_ID]}},
            headers={"Origin": APP_ORIGIN, "X-CSRF-Token": csrf},
        )
        item = search.json()["items"][0]
        assert item["actions"]["preview"] is preview_available
        assert item["actions"]["download"] is True
        if preview_available:
            preview = await client.get(f"/api/files/{item['ref']}/preview")
            assert preview.json() == {
                "kind": "image",
                "thumbnail_url": f"/api/files/{item['ref']}/thumbnail",
            }
        else:
            assert not any(
                request["path"] == f"/t/{DOCUMENT_SID}" for request in requests
            )

    run_api(app, scenario)


def test_incompatible_release_is_not_searched() -> None:
    transport, requests = synthetic_transport(version="9.9.9")
    app = create_app(
        app_config(),
        bootstrap_secret=BOOTSTRAP_SECRET,
        upstream_transport=transport,
    )

    async def scenario(client: httpx.AsyncClient) -> None:
        csrf = await login(client)
        response = await client.post(
            "/api/search",
            json={"query": "local"},
            headers={"Origin": APP_ORIGIN, "X-CSRF-Token": csrf},
        )
        assert response.status_code == 503
        assert not any(item["path"] == "/fts/search" for item in requests)

    run_api(app, scenario)


async def prepare_synthetic_target(
    client: httpx.AsyncClient, target: Path
) -> tuple[str, dict[str, Any]]:
    csrf = await login(client)
    headers = auth_headers(csrf)
    search = await search_local(client, csrf)
    assert search.status_code == 200
    reference = search.json()["items"][0]["ref"]
    prepared = await client.post(
        "/api/trash/prepare", json={"refs": [reference]}, headers=headers
    )
    assert prepared.status_code == 200
    review = prepared.json()
    assert review["eligible_count"] == 1, review["items"][0]["reason"]
    assert review["items"][0]["eligible"] is True
    assert review["items"][0]["local_path"] == str(target)
    return csrf, review


async def commit_synthetic_review(
    client: httpx.AsyncClient,
    csrf: str,
    review: dict[str, Any],
    target: Path,
    xdg_data_home: Path,
) -> tuple[str, Path]:
    idempotency_key = str(uuid.uuid4())
    headers = auth_headers(csrf)
    response = await client.post(
        "/api/trash/commit",
        json={"intent_id": review["intent_id"], "idempotency_key": idempotency_key},
        headers=headers,
    )
    assert response.status_code == 200
    operation_id = response.json()["operation_id"]
    await wait_for_completed_operation(client, operation_id)
    assert not target.exists()
    trashed_file = assert_private_trash_contents(xdg_data_home, target)
    return idempotency_key, trashed_file


async def wait_for_completed_operation(
    client: httpx.AsyncClient,
    operation_id: str,
    *,
    expected_outcome: str = "trashed",
) -> dict[str, Any]:
    status = "committing"
    for _ in range(100):
        result = await client.get(f"/api/operations/{operation_id}")
        assert result.status_code == 200
        operation = cast(dict[str, Any], result.json())
        status = operation["status"]
        if status != "committing":
            break
        await asyncio.sleep(0.01)
    assert status == "completed"
    assert operation["items"][0]["outcome"] == expected_outcome
    return operation


def assert_private_trash_contents(xdg_data_home: Path, target: Path) -> Path:
    trash_root = xdg_data_home / "Trash"
    trashed_files = list((trash_root / "files").iterdir())
    info_files = list((trash_root / "info").glob("*.trashinfo"))
    assert len(trashed_files) == len(info_files) == 1
    assert trashed_files[0].read_text(encoding="utf-8") == SYNTHETIC_NOTE_TEXT
    info = info_files[0].read_text(encoding="utf-8")
    original = next(
        unquote(line.removeprefix("Path="))
        for line in info.splitlines()
        if line.startswith("Path=")
    )
    assert original == str(target)
    return trashed_files[0]


async def verify_idempotent_replay(
    client: httpx.AsyncClient,
    csrf: str,
    review: dict[str, Any],
    idempotency_key: str,
    xdg_data_home: Path,
) -> None:
    headers = auth_headers(csrf)
    retried = await client.post(
        "/api/trash/commit",
        json={"intent_id": review["intent_id"], "idempotency_key": idempotency_key},
        headers=headers,
    )
    assert retried.status_code == 200
    assert retried.json()["status"] == "completed"
    duplicate = await client.post(
        "/api/trash/commit",
        json={
            "intent_id": review["intent_id"],
            "idempotency_key": str(uuid.uuid4()),
        },
        headers=headers,
    )
    assert duplicate.status_code == 409
    assert_private_trash_contents(
        xdg_data_home,
        Path(review["items"][0]["local_path"]),
    )


@pytest.mark.parametrize(
    ("failure", "expected_status"),
    [
        ("forged", 404),
        ("forged-ref", 404),
        ("expired", 410),
        ("cross-session", 404),
    ],
)
def test_invalid_trash_intents_never_move_synthetic_files(
    local_filesystem_tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    failure: str,
    expected_status: int,
) -> None:
    tmp_path = local_filesystem_tmp_path
    (tmp_path / ".search-arpa-synthetic-fixture").write_text(
        "synthetic API rejection fixture\n", encoding="utf-8"
    )
    root = tmp_path / "mapped-root"
    note_directory = root / "notes"
    note_directory.mkdir(parents=True, mode=0o700)
    target = note_directory / "local-note.txt"
    expected_content = b"Synthetic local note and text.\n"
    target.write_bytes(expected_content)
    home = tmp_path / "home"
    xdg_data_home = tmp_path / "xdg-data"
    home.mkdir(mode=0o700)
    xdg_data_home.mkdir(mode=0o700)
    monkeypatch.setattr("search_arpa.main.TRASH_MUTATIONS_VERIFIED", True)

    transport, _ = synthetic_transport()
    journal_path = tmp_path / "state" / "operations.sqlite3"
    app = create_app(
        trash_app_config(root),
        bootstrap_secret=BOOTSTRAP_SECRET,
        upstream_transport=transport,
        journal_path=journal_path,
        trash_environment={"HOME": str(home), "XDG_DATA_HOME": str(xdg_data_home)},
    )

    async def scenario(client: httpx.AsyncClient) -> None:
        csrf, review = await prepare_synthetic_target(client, target)
        if failure == "forged-ref":
            reference = review["items"][0]["ref"]
            replacement = "A" if reference[10] != "A" else "B"
            forged_reference = f"{reference[:10]}{replacement}{reference[11:]}"
            response = await client.post(
                "/api/trash/prepare",
                json={"refs": [forged_reference]},
                headers={"Origin": APP_ORIGIN, "X-CSRF-Token": csrf},
            )
            assert response.status_code == expected_status
            assert target.read_bytes() == expected_content
            assert not (xdg_data_home / "Trash").exists()
            return

        intent_id = review["intent_id"]
        actor = client
        actor_csrf = csrf
        if failure == "forged":
            intent_id = "0" * 32
        elif failure == "cross-session":
            actor = httpx.AsyncClient(
                transport=httpx.ASGITransport(app=app), base_url=APP_ORIGIN
            )
            actor_csrf = await login(actor)

        headers = {"Origin": APP_ORIGIN, "X-CSRF-Token": actor_csrf}
        payload = {
            "intent_id": intent_id,
            "idempotency_key": str(uuid.uuid4()),
        }
        try:
            if failure == "expired":
                current_time = time.time()
                with monkeypatch.context() as clock:
                    clock.setattr(
                        "search_arpa.journal.time.time",
                        lambda: current_time + 121,
                    )
                    response = await actor.post(
                        "/api/trash/commit", json=payload, headers=headers
                    )
            else:
                response = await actor.post(
                    "/api/trash/commit", json=payload, headers=headers
                )
        finally:
            if actor is not client:
                await actor.aclose()

        assert response.status_code == expected_status
        assert target.read_bytes() == expected_content
        assert not (xdg_data_home / "Trash").exists()
        assert app.state.context.operation_tasks == {}

    run_api(app, scenario)


async def verify_suppression_and_restore(
    client: httpx.AsyncClient, csrf: str, trashed_file: Path, target: Path
) -> None:
    search = await search_local(client, csrf)
    assert search.status_code == 200
    stale = search.json()
    assert stale["items"] == []
    assert stale["total"] is None
    assert stale["total_relation"] == "unknown"
    assert stale["warnings"]
    trashed_file.rename(target)
    restored = await search_local(client, csrf)
    assert restored.status_code == 200
    assert len(restored.json()["items"]) == 1
    assert restored.json()["warnings"] == []


def test_two_stage_trash_moves_only_the_selected_synthetic_file(
    local_filesystem_tmp_path: Path,
) -> None:
    require_desktop_trash_backend()
    fixture = prepare_trash_fixture(local_filesystem_tmp_path)
    assert search_arpa_main.TRASH_MUTATIONS_VERIFIED is True
    app = fixture.start_app()

    async def scenario(client: httpx.AsyncClient) -> None:
        csrf, review = await prepare_synthetic_target(client, fixture.target)
        idempotency_key, trashed_file = await commit_synthetic_review(
            client, csrf, review, fixture.target, fixture.xdg_data_home
        )
        await verify_idempotent_replay(
            client, csrf, review, idempotency_key, fixture.xdg_data_home
        )
        await verify_suppression_and_restore(client, csrf, trashed_file, fixture.target)

    run_api(app, scenario)


def test_missing_desktop_trash_backend_keeps_synthetic_mutation_disabled(
    local_filesystem_tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    tmp_path = local_filesystem_tmp_path
    (tmp_path / ".search-arpa-synthetic-fixture").touch()
    root = tmp_path / "mapped-root"
    note_directory = root / "notes"
    note_directory.mkdir(parents=True, mode=0o700)
    target = note_directory / "local-note.txt"
    expected_content = b"Synthetic local note and text.\n"
    target.write_bytes(expected_content)
    xdg_data_home = tmp_path / "xdg-data"
    xdg_data_home.mkdir(mode=0o700)
    empty_bin = tmp_path / "empty-bin"
    empty_bin.mkdir(mode=0o700)
    monkeypatch.setattr("search_arpa.main.TRASH_MUTATIONS_VERIFIED", True)
    monkeypatch.setenv("PATH", str(empty_bin))

    transport, requests = synthetic_transport()
    app = create_app(
        trash_app_config(root),
        bootstrap_secret=BOOTSTRAP_SECRET,
        upstream_transport=transport,
        journal_path=tmp_path / "state" / "operations.sqlite3",
        trash_environment={"HOME": str(tmp_path), "XDG_DATA_HOME": str(xdg_data_home)},
    )

    async def scenario(client: httpx.AsyncClient) -> None:
        csrf = await login(client)
        headers = {"Origin": APP_ORIGIN, "X-CSRF-Token": csrf}
        capabilities = await client.get("/api/capabilities")
        assert capabilities.status_code == 200
        assert capabilities.json()["features"]["trash"] is False

        search = await client.post(
            "/api/search", json={"query": "local"}, headers=headers
        )
        assert search.status_code == 200
        reference = search.json()["items"][0]["ref"]
        assert search.json()["items"][0]["actions"]["trash"] is False
        prepared = await client.post(
            "/api/trash/prepare", json={"refs": [reference]}, headers=headers
        )
        assert prepared.status_code == 503
        assert prepared.json()["detail"] == "Trash is not configured"

    run_api(app, scenario)
    assert target.read_bytes() == expected_content
    assert not (xdg_data_home / "Trash").exists()
    assert not any(request["path"].startswith("/fts/d/") for request in requests)


def test_preparing_then_cancelling_trash_leaves_synthetic_file_untouched(
    local_filesystem_tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    if shutil.which("gio") is None:
        pytest.skip("GIO is not installed")
    if os.getuid() == 0:
        pytest.skip("Trash integration must run as an unprivileged user")

    tmp_path = local_filesystem_tmp_path
    (tmp_path / ".search-arpa-synthetic-fixture").touch()
    root = tmp_path / "mapped-root"
    note_directory = root / "notes"
    note_directory.mkdir(parents=True, mode=0o700)
    target = note_directory / "local-note.txt"
    expected_content = b"Synthetic local note and text.\n"
    target.write_bytes(expected_content)
    home = tmp_path / "home"
    xdg_data_home = tmp_path / "xdg-data"
    home.mkdir(mode=0o700)
    xdg_data_home.mkdir(mode=0o700)
    monkeypatch.setattr("search_arpa.main.TRASH_MUTATIONS_VERIFIED", True)

    journal_path = tmp_path / "state" / "operations.sqlite3"
    transport, _ = synthetic_transport()
    app = create_app(
        trash_app_config(root),
        bootstrap_secret=BOOTSTRAP_SECRET,
        upstream_transport=transport,
        journal_path=journal_path,
        trash_environment={"HOME": str(home), "XDG_DATA_HOME": str(xdg_data_home)},
    )

    async def scenario(client: httpx.AsyncClient) -> None:
        csrf = await login(client)
        search = await client.post(
            "/api/search",
            json={"query": "local"},
            headers={"Origin": APP_ORIGIN, "X-CSRF-Token": csrf},
        )
        assert search.status_code == 200
        reference = search.json()["items"][0]["ref"]
        prepared = await client.post(
            "/api/trash/prepare",
            json={"refs": [reference]},
            headers={"Origin": APP_ORIGIN, "X-CSRF-Token": csrf},
        )
        assert prepared.status_code == 200
        assert prepared.json()["eligible_count"] == 1
        assert prepared.json()["intent_id"]
        assert target.read_bytes() == expected_content
        assert not (xdg_data_home / "Trash").exists()
        journal = TrashJournal(journal_path)
        assert journal.stale_count() == 0

    run_api(app, scenario)


@pytest.mark.parametrize(
    "rewrite_url",
    ["https://synthetic.example/files/", "/rewritten/files/"],
)
def test_rewritten_index_cannot_map_to_a_local_trash_target(
    local_filesystem_tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    rewrite_url: str,
) -> None:
    tmp_path = local_filesystem_tmp_path
    (tmp_path / ".search-arpa-synthetic-fixture").touch()
    root = tmp_path / "mapped-root"
    note_directory = root / "notes"
    note_directory.mkdir(parents=True, mode=0o700)
    target = note_directory / "local-note.txt"
    expected_content = b"Synthetic local note and text.\n"
    target.write_bytes(expected_content)
    xdg_data_home = tmp_path / "xdg-data"
    xdg_data_home.mkdir(mode=0o700)
    monkeypatch.setattr("search_arpa.main.TRASH_MUTATIONS_VERIFIED", True)
    monkeypatch.setattr(
        "search_arpa.api.trash.shutil.which", lambda _name: "/usr/bin/gio"
    )

    transport, requests = synthetic_transport(rewrite_url=rewrite_url)
    app = create_app(
        trash_app_config(root),
        bootstrap_secret=BOOTSTRAP_SECRET,
        upstream_transport=transport,
        journal_path=tmp_path / "state" / "operations.sqlite3",
        trash_environment={"HOME": str(tmp_path), "XDG_DATA_HOME": str(xdg_data_home)},
    )

    async def scenario(client: httpx.AsyncClient) -> None:
        csrf = await login(client)
        headers = {"Origin": APP_ORIGIN, "X-CSRF-Token": csrf}
        capabilities = await client.get("/api/capabilities")
        assert capabilities.status_code == 200
        assert capabilities.json()["features"]["trash"] is False
        search = await client.post(
            "/api/search", json={"query": "local"}, headers=headers
        )
        assert search.status_code == 200
        reference = search.json()["items"][0]["ref"]
        prepared = await client.post(
            "/api/trash/prepare", json={"refs": [reference]}, headers=headers
        )

        assert prepared.status_code == 200
        review = prepared.json()
        assert review["eligible_count"] == 0
        assert review["intent_id"] is None
        assert review["items"][0]["eligible"] is False
        assert "verified writable path mapping" in review["items"][0]["reason"]

    run_api(app, scenario)
    assert target.read_bytes() == expected_content
    assert not (xdg_data_home / "Trash").exists()
    assert not any(request["path"].startswith("/fts/d/") for request in requests)


@pytest.mark.parametrize(
    "failure",
    [
        "missing",
        "read-only",
        "inaccessible",
        "directory",
        "fifo",
        "disappeared",
        "replaced",
        "symlinked",
    ],
)
def test_trash_failures_are_refused_without_touching_synthetic_outside_data(
    local_filesystem_tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    failure: str,
) -> None:
    if shutil.which("gio") is None:
        pytest.skip("GIO is not installed")
    if os.getuid() == 0:
        pytest.skip("Trash integration must run as an unprivileged user")

    tmp_path = local_filesystem_tmp_path
    (tmp_path / ".search-arpa-synthetic-fixture").touch()
    root = tmp_path / "mapped-root"
    note_directory = root / "notes"
    note_directory.mkdir(parents=True, mode=0o700)
    target = note_directory / "local-note.txt"
    expected_content = b"Synthetic local note and text.\n"
    replacement_content = b"Synthetic replacement remains here.\n"
    if failure == "directory":
        target.mkdir(mode=0o700)
    elif failure == "fifo":
        os.mkfifo(target, 0o600)
    elif failure != "missing":
        target.write_bytes(expected_content)
    outside = tmp_path / "outside-synthetic-sentinel.txt"
    outside_content = b"outside synthetic sentinel remains intact\n"
    outside.write_bytes(outside_content)
    if failure == "read-only":
        note_directory.chmod(0o500)
    elif failure == "inaccessible":
        note_directory.chmod(0o000)
    home = tmp_path / "home"
    xdg_data_home = tmp_path / "xdg-data"
    home.mkdir(mode=0o700)
    xdg_data_home.mkdir(mode=0o700)
    monkeypatch.setattr("search_arpa.main.TRASH_MUTATIONS_VERIFIED", True)

    transport, _ = synthetic_transport()
    app = create_app(
        trash_app_config(root),
        bootstrap_secret=BOOTSTRAP_SECRET,
        upstream_transport=transport,
        journal_path=tmp_path / "state" / "operations.sqlite3",
        trash_environment={"HOME": str(home), "XDG_DATA_HOME": str(xdg_data_home)},
    )

    async def scenario(client: httpx.AsyncClient) -> None:
        csrf = await login(client)
        search = await client.post(
            "/api/search",
            json={"query": "local"},
            headers={"Origin": APP_ORIGIN, "X-CSRF-Token": csrf},
        )
        reference = search.json()["items"][0]["ref"]
        review = await client.post(
            "/api/trash/prepare",
            json={"refs": [reference]},
            headers={"Origin": APP_ORIGIN, "X-CSRF-Token": csrf},
        )
        assert review.status_code == 200
        if failure not in {"disappeared", "replaced", "symlinked"}:
            item = review.json()["items"][0]
            assert review.json()["eligible_count"] == 0
            assert review.json()["intent_id"] is None
            assert item["eligible"] is False
            assert item["reason"]
            return

        review_data = review.json()
        assert review_data["eligible_count"] == 1
        if failure == "disappeared":
            target.unlink()
        elif failure == "replaced":
            replacement = note_directory / "replacement-staging.txt"
            replacement.write_bytes(replacement_content)
            os.replace(replacement, target)
        else:
            target.unlink()
            target.symlink_to(outside)
        committed = await client.post(
            "/api/trash/commit",
            json={
                "intent_id": review_data["intent_id"],
                "idempotency_key": str(uuid.uuid4()),
            },
            headers={"Origin": APP_ORIGIN, "X-CSRF-Token": csrf},
        )
        assert committed.status_code == 200
        operation = await wait_for_completed_operation(
            client, committed.json()["operation_id"], expected_outcome="refused"
        )
        assert operation["items"][0]["reason"]

    try:
        run_api(app, scenario)
        assert outside.read_bytes() == outside_content
        assert not (xdg_data_home / "Trash").exists()
        if failure == "read-only":
            assert target.read_bytes() == expected_content
        elif failure == "inaccessible":
            note_directory.chmod(0o700)
            assert target.read_bytes() == expected_content
        elif failure == "replaced":
            assert target.read_bytes() == replacement_content
        elif failure == "symlinked":
            assert target.is_symlink()
            assert target.resolve(strict=True) == outside
        elif failure in {"directory", "fifo"}:
            assert target.exists()
            assert not target.is_file()
        elif failure in {"missing", "disappeared"}:
            assert not target.exists()
    finally:
        note_directory.chmod(0o700)


def test_overlapping_synthetic_indexes_trash_one_file_and_suppress_both_hits(
    local_filesystem_tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    if shutil.which("gio") is None:
        pytest.skip("GIO is not installed")
    if os.getuid() == 0:
        pytest.skip("Trash integration must run as an unprivileged user")

    tmp_path = local_filesystem_tmp_path
    (tmp_path / ".search-arpa-synthetic-fixture").touch()
    root = tmp_path / "mapped-root"
    note_directory = root / "notes"
    note_directory.mkdir(parents=True, mode=0o700)
    target = note_directory / "local-note.txt"
    target.write_text("Synthetic local note and text.\n", encoding="utf-8")
    outside = tmp_path / "outside-synthetic-sentinel.txt"
    outside.write_text("synthetic outside sentinel\n", encoding="utf-8")
    home = tmp_path / "home"
    xdg_data_home = tmp_path / "xdg-data"
    home.mkdir(mode=0o700)
    xdg_data_home.mkdir(mode=0o700)
    monkeypatch.setattr("search_arpa.main.TRASH_MUTATIONS_VERIFIED", True)

    index_ids = (INDEX_ID, INDEX_ID + 1)
    hits = []
    for index_id in index_ids:
        decimal_id = (index_id << 32) | DOCUMENT_ID
        hits.append(
            {
                "_id": str(decimal_id),
                "_source": {
                    "index": index_id,
                    "name": "local-note",
                    "extension": "txt",
                    "path": "notes",
                    "mime": "text/plain",
                    "size": 31,
                    "thumbnail": 0,
                    "tag": [],
                },
                "sort": ["-1.25", str(decimal_id)],
            }
        )

    async def respond(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/i":
            return httpx.Response(
                200,
                json={
                    "version": "4.1.2",
                    "searchBackend": "sqlite",
                    "indices": [
                        {
                            "id": index_id,
                            "name": f"synthetic-{index_id}",
                            "root": "/fixture/corpus/",
                            "models": [],
                        }
                        for index_id in index_ids
                    ],
                },
            )
        if request.url.path == "/fts/search":
            return httpx.Response(
                200,
                json={
                    "hits": {"hits": hits},
                    "aggregations": {"total_count": {"value": len(hits)}},
                },
            )
        if request.url.path.startswith("/fts/d/"):
            return httpx.Response(
                200,
                json={"name": "local-note", "extension": "txt", "path": "notes"},
            )
        if request.url.path == "/fts/mimetypes":
            return httpx.Response(200, json=[])
        if request.url.path == "/fts/tags":
            return httpx.Response(200, json=[])
        return httpx.Response(404)

    mappings = [
        IndexPathMapping(
            index_id=index_id,
            upstream_root="/fixture/corpus/",
            host_root=root,
            allow_trash=True,
        )
        for index_id in index_ids
    ]
    config = AppConfig(
        server=ServerConfig(port=18765, allowed_origins=[APP_ORIGIN]),
        sist2=Sist2Config(
            base_url=SIST2_ORIGIN,
            allowed_origins=[SIST2_ORIGIN],
        ),
        filesystem=FilesystemConfig(index_mappings=mappings),
    )
    app = create_app(
        config,
        bootstrap_secret=BOOTSTRAP_SECRET,
        upstream_transport=httpx.MockTransport(respond),
        journal_path=tmp_path / "state" / "operations.sqlite3",
        trash_environment={"HOME": str(home), "XDG_DATA_HOME": str(xdg_data_home)},
    )

    async def scenario(client: httpx.AsyncClient) -> None:
        csrf = await login(client)
        headers = {"Origin": APP_ORIGIN, "X-CSRF-Token": csrf}
        search = await client.post(
            "/api/search", json={"query": "local"}, headers=headers
        )
        assert search.status_code == 200
        items = search.json()["items"]
        assert len(items) == 2

        prepared = await client.post(
            "/api/trash/prepare",
            json={"refs": [item["ref"] for item in items]},
            headers=headers,
        )
        review = prepared.json()
        assert prepared.status_code == 200
        assert review["eligible_count"] == 1
        assert [item["eligible"] for item in review["items"]] == [True, False]
        assert "already selected" in review["items"][1]["reason"]

        committed = await client.post(
            "/api/trash/commit",
            json={
                "intent_id": review["intent_id"],
                "idempotency_key": str(uuid.uuid4()),
            },
            headers=headers,
        )
        assert committed.status_code == 200
        operation = await wait_for_completed_operation(
            client, committed.json()["operation_id"]
        )
        assert len(operation["items"]) == 1
        assert not target.exists()
        assert_private_trash_contents(xdg_data_home, target)

        stale = await client.post(
            "/api/search", json={"query": "local"}, headers=headers
        )
        assert stale.status_code == 200
        assert stale.json()["items"] == []
        assert stale.json()["total"] is None
        assert stale.json()["warnings"]

    run_api(app, scenario)
    assert outside.read_text(encoding="utf-8") == "synthetic outside sentinel\n"


@pytest.mark.parametrize("after_gio", [False, True])
def test_restart_with_interrupted_synthetic_operation_never_retries_or_claims_success(
    local_filesystem_tmp_path: Path,
    after_gio: bool,
) -> None:
    if shutil.which("gio") is None:
        pytest.skip("GIO is not installed")
    if os.getuid() == 0:
        pytest.skip("Trash integration must run as an unprivileged user")

    tmp_path = local_filesystem_tmp_path
    (tmp_path / ".search-arpa-synthetic-fixture").touch()
    root = tmp_path / "mapped-root"
    root.mkdir(mode=0o700)
    target = root / "interrupted-note.txt"
    expected_content = b"Synthetic post-GIO crash window only\n"
    target.write_bytes(expected_content)
    home = tmp_path / "home"
    xdg_data_home = tmp_path / "xdg-data"
    home.mkdir(mode=0o700)
    xdg_data_home.mkdir(mode=0o700)
    trash_environment = {"HOME": str(home), "XDG_DATA_HOME": str(xdg_data_home)}
    mapping = IndexPathMapping(
        index_id=INDEX_ID,
        upstream_root="/fixture/corpus/",
        host_root=root,
        allow_trash=True,
    )
    selected = map_regular_file(
        mapping,
        relative_directory="",
        name="interrupted-note",
        extension="txt",
    )
    journal_path = tmp_path / "state" / "operations.sqlite3"
    journal = TrashJournal(journal_path)
    session_id = "synthetic-crash-window-session"
    identity = asdict(selected.identity)
    intent_id = journal.create_intent(
        session_id,
        [
            JournalItem(
                index_id=INDEX_ID,
                relative_path=selected.relative_path,
                identity=identity,
                item={
                    "sid": DOCUMENT_SID,
                    "ref": "synthetic-crash-window-reference",
                    "name": "interrupted-note.txt",
                    "display_path": "interrupted-note.txt",
                    "local_path": str(target),
                    "size_bytes": len(expected_content),
                },
            )
        ],
    )
    journal.begin_commit(intent_id, session_id, "synthetic-crash-idempotency-key")
    journal.mark_processing(intent_id, 0)

    trash_root = xdg_data_home / "Trash"
    if after_gio:
        # Model a process exit after GIO but before its journal outcome is saved.
        send_to_desktop_trash(selected, environment=trash_environment)
        assert not target.exists()
        trashed_files = list((trash_root / "files").iterdir())
        assert len(trashed_files) == 1
        assert trashed_files[0].read_bytes() == expected_content
    else:
        # Model a process exit after marking processing but before invoking GIO.
        assert target.read_bytes() == expected_content
        assert not trash_root.exists()

    for _ in range(2):
        app = create_app(
            trash_app_config(root),
            bootstrap_secret=BOOTSTRAP_SECRET,
            upstream_transport=synthetic_transport()[0],
            journal_path=journal_path,
            trash_environment=trash_environment,
        )

        async def scenario(
            _client: httpx.AsyncClient, current_app: FastAPI = app
        ) -> None:
            recovered = current_app.state.journal.get_batch(intent_id, session_id)
            assert recovered.status == "unknown"
            assert recovered.items[0]["outcome"] == "unknown"
            assert recovered.items[0]["reason"] == "interrupted operation"

        run_api(app, scenario)
        if after_gio:
            current_files = list((trash_root / "files").iterdir())
            assert current_files == trashed_files
            assert current_files[0].read_bytes() == expected_content
        else:
            assert target.read_bytes() == expected_content
            assert not trash_root.exists()


@pytest.mark.parametrize(
    ("crash_stage", "expected_exit_code"),
    [("before-gio", 82), ("after-gio", 83)],
)
def test_os_process_crash_at_gio_boundary_recovers_without_retry(
    local_filesystem_tmp_path: Path,
    crash_stage: str,
    expected_exit_code: int,
) -> None:
    if shutil.which("gio") is None:
        pytest.skip("GIO is not installed")
    if os.getuid() == 0:
        pytest.skip("Trash integration must run as an unprivileged user")

    tmp_path = local_filesystem_tmp_path
    (tmp_path / ".search-arpa-synthetic-fixture").write_text(
        "synthetic process crash fixture\n", encoding="utf-8"
    )
    root = tmp_path / "mapped-root"
    note_directory = root / "notes"
    note_directory.mkdir(parents=True, mode=0o700)
    target = note_directory / "local-note.txt"
    expected_content = b"Synthetic local note and text.\n"
    target.write_bytes(expected_content)
    home = tmp_path / "home"
    xdg_data_home = tmp_path / "xdg-data"
    home.mkdir(mode=0o700)
    xdg_data_home.mkdir(mode=0o700)
    journal_path = tmp_path / "state" / "operations.sqlite3"
    state_path = tmp_path / "operation-identity.json"

    process = multiprocessing.get_context("fork").Process(
        target=_trash_crash_worker,
        args=(root, home, xdg_data_home, journal_path, state_path, crash_stage),
    )
    process.start()
    process.join(timeout=20)
    if process.is_alive():
        worker_log = state_path.with_suffix(".log")
        progress = (
            worker_log.read_text(encoding="utf-8")
            if worker_log.exists()
            else "no worker log"
        )
        process.terminate()
        process.join(timeout=5)
        pytest.fail(
            f"synthetic crash worker did not reach the GIO boundary: {progress}"
        )
    if process.exitcode != expected_exit_code:
        worker_log = state_path.with_suffix(".log")
        progress = (
            worker_log.read_text(encoding="utf-8")
            if worker_log.exists()
            else "no worker log"
        )
        pytest.fail(
            f"synthetic crash worker exited {process.exitcode}, expected "
            f"{expected_exit_code}: {progress}"
        )
    operation = json.loads(state_path.read_text(encoding="utf-8"))

    trash_root = xdg_data_home / "Trash"
    if crash_stage == "after-gio":
        assert not target.exists()
        assert_private_trash_contents(xdg_data_home, target)
    else:
        assert target.read_bytes() == expected_content
        assert not trash_root.exists()

    transport, _ = synthetic_transport()
    restarted_app = create_app(
        trash_app_config(root),
        bootstrap_secret=BOOTSTRAP_SECRET,
        upstream_transport=transport,
        journal_path=journal_path,
        trash_environment={"HOME": str(home), "XDG_DATA_HOME": str(xdg_data_home)},
    )

    async def verify_recovery() -> None:
        async with restarted_app.router.lifespan_context(restarted_app):
            recovered = restarted_app.state.journal.get_batch(
                operation["intent_id"], operation["session_id"]
            )
            assert recovered.status == "unknown"
            assert recovered.items[0]["outcome"] == "unknown"
            assert recovered.items[0]["reason"] == "interrupted operation"
            assert restarted_app.state.context.operation_tasks == {}

    asyncio.run(verify_recovery())
    if crash_stage == "after-gio":
        assert_private_trash_contents(xdg_data_home, target)
    else:
        assert target.read_bytes() == expected_content
        assert not trash_root.exists()


def _trash_crash_worker(
    root: Path,
    home: Path,
    xdg_data_home: Path,
    journal_path: Path,
    state_path: Path,
    crash_stage: str,
) -> None:
    worker_log = state_path.with_suffix(".log")

    def record_stage(stage: str) -> None:
        with worker_log.open("a", encoding="utf-8") as stream:
            stream.write(f"{stage}\n")

    record_stage("worker-start")
    search_arpa_main.TRASH_MUTATIONS_VERIFIED = True
    original_trash = trash_api.send_to_desktop_trash_async
    original_session = SessionRoutes.session

    async def capture_session_id(request: Request) -> dict[str, Any]:
        session_data = await original_session(request)
        session_data["test_session_id"] = request.session.get("session_id")
        return session_data

    SessionRoutes.session = staticmethod(capture_session_id)

    async def crash_at_boundary(
        target_file: Any,
        *,
        environment: dict[str, str] | None = None,
        timeout_seconds: float = 15.0,
    ) -> None:
        record_stage("trash-hook")
        if crash_stage == "after-gio":
            await original_trash(
                target_file,
                environment=environment,
                timeout_seconds=timeout_seconds,
            )
            record_stage("gio-returned")
            os._exit(83)
        os._exit(82)

    trash_api.send_to_desktop_trash_async = crash_at_boundary
    transport, _ = synthetic_transport()
    app = create_app(
        trash_app_config(root),
        bootstrap_secret=BOOTSTRAP_SECRET,
        upstream_transport=transport,
        journal_path=journal_path,
        trash_environment={"HOME": str(home), "XDG_DATA_HOME": str(xdg_data_home)},
    )
    record_stage("app-created")

    async def commit_synthetic_target() -> None:
        async with (
            app.router.lifespan_context(app),
            httpx.AsyncClient(
                transport=httpx.ASGITransport(app=app), base_url=APP_ORIGIN
            ) as client,
        ):
            record_stage("lifespan-started")
            csrf = await login(client)
            record_stage("logged-in")
            headers = {"Origin": APP_ORIGIN, "X-CSRF-Token": csrf}
            search = await client.post(
                "/api/search", json={"query": "local"}, headers=headers
            )
            assert search.status_code == 200
            record_stage("searched")
            prepared = await client.post(
                "/api/trash/prepare",
                json={"refs": [search.json()["items"][0]["ref"]]},
                headers=headers,
            )
            assert prepared.status_code == 200
            record_stage("prepared")
            intent_id = prepared.json()["intent_id"]
            identity = await client.get("/api/session")
            assert identity.status_code == 200
            record_stage("session-captured")
            state_path.write_text(
                json.dumps(
                    {
                        "intent_id": intent_id,
                        "session_id": identity.json()["test_session_id"],
                    }
                ),
                encoding="utf-8",
            )
            state_path.chmod(0o600)
            committed = await client.post(
                "/api/trash/commit",
                json={
                    "intent_id": intent_id,
                    "idempotency_key": str(uuid.uuid4()),
                },
                headers=headers,
            )
            assert committed.status_code == 200
            record_stage(f"commit-response:{committed.json()}")
            for _ in range(50):
                operation = await client.get(
                    f"/api/operations/{committed.json()['operation_id']}"
                )
                record_stage(f"operation:{operation.json()}")
                if operation.json()["status"] != "committing":
                    break
                await asyncio.sleep(0.1)
            await asyncio.sleep(10)
            os._exit(99)

    asyncio.run(commit_synthetic_target())
