from __future__ import annotations

import asyncio
from collections.abc import Callable

import httpx
import pytest
from pydantic import ValidationError

from search_arpa.config import Sist2Config
from search_arpa.providers.sist2 import (
    Sist2Provider,
    UpstreamError,
    is_compatible,
    make_sid,
    normalize_result,
    unescape_filesystem_value,
)


@pytest.mark.parametrize("version", ["4.1.2", "4.2.1"])
def test_default_supported_versions_are_compatible(version: str) -> None:
    config = _config()
    info = {"version": version, "searchBackend": "sqlite", "indices": []}

    assert is_compatible(info, config)


def test_unlisted_upstream_version_is_incompatible() -> None:
    info = {"version": "4.3.0", "searchBackend": "sqlite", "indices": []}

    assert not is_compatible(info, _config())


def test_non_sqlite_backend_is_incompatible() -> None:
    info = {"version": "4.2.1", "searchBackend": "elasticsearch", "indices": []}

    assert not is_compatible(info, _config())


@pytest.mark.parametrize(
    "versions",
    [[], ["4.1.2", "4.1.2"], ["4.1"], ["v4.1.2"], ["4.1.2-beta"]],
)
def test_supported_versions_configuration_is_validated(
    versions: list[str],
) -> None:
    origin = "http://127.0.0.1:4090"
    with pytest.raises(ValidationError):
        Sist2Config(
            base_url=origin,
            allowed_origins=[origin],
            supported_versions=versions,
        )


@pytest.mark.parametrize(
    ("path", "parent", "archive_member"),
    [
        ("", False, False),
        ("nested/notes", False, False),
        ("synthetic-archive.zip#", False, True),
        ("synthetic-archive.zip#nested/inner.zip#", False, True),
        ("", True, True),
    ],
)
def test_archive_member_detection_uses_parent_and_archive_path_marker(
    path: str,
    parent: bool,
    archive_member: bool,
) -> None:
    index_id = 1234
    decimal_id = (index_id << 32) | 7
    source: dict[str, object] = {
        "index": index_id,
        "path": path,
    }
    if parent:
        source["parent"] = "synthetic-parent-id"

    sid, found_index_id, found_archive_member = make_sid(
        {"_id": str(decimal_id), "_source": source}
    )

    assert sid == "000004d2.00000007"
    assert found_index_id == index_id
    assert found_archive_member is archive_member


def test_modified_date_uses_verified_unix_mtime_sort_value_only() -> None:
    decimal_id = (1234 << 32) | 7
    hit = {
        "_id": str(decimal_id),
        "_source": {
            "index": 1234,
            "name": "synthetic-note",
            "extension": "txt",
            "path": "",
            "mime": "text/plain",
            "size": 54,
        },
        "sort": ["1767225600", str(decimal_id)],
    }

    sorted_result = normalize_result(
        hit, "synthetic-session", b"s" * 32, sort_field="mtime"
    )
    lexical_result = normalize_result(hit, "synthetic-session", b"s" * 32)

    assert sorted_result.modified_at == "2026-01-01T00:00:00Z"
    assert lexical_result.modified_at is None


@pytest.mark.parametrize(
    ("escaped_name", "name"),
    [
        ("niño", "niño"),
        ("caf]C3]a9", "café"),
        ("report]]20]20final]x]", "report]20 final]x]"),
    ],
)
def test_sist2_escapes_decode_consistently_for_display_and_filesystem(
    escaped_name: str, name: str
) -> None:
    hit = {"_id": "1", "_source": {"index": 0, "name": escaped_name}}

    assert normalize_result(hit, "synthetic-session", b"s" * 32).name == name
    assert unescape_filesystem_value(escaped_name) == name


def test_invalid_escaped_utf8_is_replaced_for_display_and_rejected_for_paths() -> None:
    hit = {"_id": "1", "_source": {"index": 0, "name": "report]ff"}}

    assert normalize_result(hit, "synthetic-session", b"s" * 32).name == "report�"
    with pytest.raises(UpstreamError, match="ambiguous filesystem path"):
        unescape_filesystem_value("report]ff")


@pytest.mark.parametrize(
    ("failure", "expected_message"),
    [
        ("server-error", "sist2 returned an invalid or unavailable response"),
        ("redirect", "sist2 returned an unsupported redirect"),
        ("timeout", "sist2 did not respond before the request timed out"),
        ("connection-error", "sist2 returned an invalid or unavailable response"),
        ("invalid-json", "sist2 returned an invalid or unavailable response"),
        ("invalid-schema", "sist2 returned an incompatible response"),
    ],
)
def test_info_failures_are_sanitized_and_bounded(
    failure: str, expected_message: str
) -> None:
    requested_paths: list[str] = []

    def respond(request: httpx.Request) -> httpx.Response:
        requested_paths.append(request.url.path)
        if failure == "server-error":
            return httpx.Response(500, content=b"synthetic upstream secret body")
        if failure == "redirect":
            return httpx.Response(302, headers={"Location": "http://127.0.0.1:9/i"})
        if failure == "timeout":
            raise httpx.ReadTimeout("synthetic timeout detail", request=request)
        if failure == "connection-error":
            raise httpx.ConnectError("synthetic connection detail", request=request)
        if failure == "invalid-json":
            return httpx.Response(200, content=b"{invalid synthetic json")
        return httpx.Response(200, json=["unexpected synthetic schema"])

    provider = _provider(respond)

    async def read_info() -> None:
        try:
            with pytest.raises(UpstreamError) as error:
                await provider.info()
            assert str(error.value) == expected_message
            assert "synthetic upstream secret body" not in str(error.value)
            assert "synthetic timeout detail" not in str(error.value)
            assert "synthetic connection detail" not in str(error.value)
            assert requested_paths == ["/i"]
        finally:
            await provider.close()

    asyncio.run(read_info())


@pytest.mark.parametrize(
    ("response", "expected_message"),
    [
        (["not-an-object"], "sist2 returned an incompatible response"),
        ({"not": "a-list"}, "sist2 returned an incompatible response"),
    ],
)
def test_tag_facets_reject_incompatible_schemas(
    response: object, expected_message: str
) -> None:
    requested_paths: list[str] = []

    def respond(request: httpx.Request) -> httpx.Response:
        requested_paths.append(request.url.path)
        return httpx.Response(200, json=response)

    provider = _provider(respond)

    async def read_tags() -> None:
        try:
            with pytest.raises(UpstreamError) as error:
                await provider.tags()
            assert str(error.value) == expected_message
            assert requested_paths == ["/fts/tags"]
        finally:
            await provider.close()

    asyncio.run(read_tags())


@pytest.mark.parametrize(
    ("status_code", "expected_exists", "expected_message"),
    [
        (404, False, None),
        (500, None, "sist2 returned an invalid or unavailable response"),
        (302, None, "sist2 returned an unsupported redirect"),
    ],
)
def test_document_exists_only_treats_verified_404_as_missing(
    status_code: int,
    expected_exists: bool | None,
    expected_message: str | None,
) -> None:
    requested_paths: list[str] = []

    def respond(request: httpx.Request) -> httpx.Response:
        requested_paths.append(request.url.path)
        return httpx.Response(
            status_code,
            headers={"Location": "http://127.0.0.1:9/other"}
            if status_code == 302
            else None,
            json={"message": "synthetic upstream error"}
            if status_code == 500
            else None,
        )

    provider = _provider(respond)

    async def check_document() -> None:
        try:
            if expected_message is None:
                assert await provider.document_exists("00000001.00000002") is (
                    expected_exists
                )
            else:
                with pytest.raises(UpstreamError) as error:
                    await provider.document_exists("00000001.00000002")
                assert str(error.value) == expected_message
            assert requested_paths == ["/fts/d/00000001.00000002"]
        finally:
            await provider.close()

    asyncio.run(check_document())


def _config(origin: str = "http://127.0.0.1:4090") -> Sist2Config:
    return Sist2Config(base_url=origin, allowed_origins=[origin])


def _provider(
    respond: Callable[[httpx.Request], httpx.Response],
) -> Sist2Provider:
    origin = "http://127.0.0.1:4090"
    return Sist2Provider(
        Sist2Config(base_url=origin, allowed_origins=[origin]),
        transport=httpx.MockTransport(respond),
    )
