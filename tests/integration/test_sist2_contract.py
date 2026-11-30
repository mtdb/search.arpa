"""Real HTTP contract checks for the pinned, synthetic sist2 fixture.

These tests intentionally refuse non-local endpoints and verify the Docker
container, mount, image and published port before issuing HTTP requests.
"""

from __future__ import annotations

import json
import os
import subprocess
from collections.abc import Iterator
from pathlib import Path
from typing import Any
from urllib.error import HTTPError
from urllib.parse import urlsplit
from urllib.request import Request, urlopen

import pytest

IMAGE = (
    "sist2app/sist2@sha256:"
    "c855c5f72b5c6d260b096ed0385e97e3abf076fcf1c4e900df0cae35b6b3ef99"
)
FIXTURE_INDEX_NAME = "synthetic-main"
FIXTURE_ROOT = "/fixture/corpus/"
EXPECTED_TEXT = (
    "SYNTHETIC FIXTURE: hidden beach photo described in words, "
    "token coast-fixture-241.\n"
)


def _fixture_url() -> str:
    value = os.environ.get("SEARCH_ARPA_SIST2_FIXTURE_URL")
    if value is None:
        pytest.skip("real sist2 fixture URL is not configured")
    parsed = urlsplit(value)
    if parsed.scheme != "http":
        pytest.fail("fixture URL must use HTTP")
    if parsed.hostname != "127.0.0.1":
        pytest.fail("fixture URL must use the dedicated loopback host")
    if parsed.port is None or not 1 <= parsed.port <= 65535:
        pytest.fail("fixture URL must include a valid dedicated port")
    if parsed.path or parsed.query:
        pytest.fail("fixture URL must contain only the origin")
    if parsed.username or parsed.password:
        pytest.fail("fixture URL must not contain credentials")
    return value.rstrip("/")


def _verify_container() -> None:
    container = os.environ.get("SEARCH_ARPA_SIST2_FIXTURE_CONTAINER")
    fixture_root = os.environ.get("SEARCH_ARPA_SIST2_FIXTURE_ROOT")
    if not container or not fixture_root:
        pytest.fail(
            "set fixture container and root so Docker isolation can be verified"
        )

    root = Path(fixture_root).resolve(strict=True)
    if not (root / ".search-arpa-synthetic-fixture").is_file():
        pytest.fail("fixture root is missing its synthetic-fixture marker")

    inspected = subprocess.run(
        ["docker", "inspect", container],
        check=True,
        capture_output=True,
        text=True,
    )
    data = json.loads(inspected.stdout)[0]
    if data["Image"] != IMAGE.split("@", maxsplit=1)[1]:
        pytest.fail("fixture container is not running the pinned sist2 digest")
    if data["State"]["Status"] != "running":
        pytest.fail("fixture container is not running")

    mounts = data["Mounts"]
    if len(mounts) != 1:
        pytest.fail("fixture container must have exactly one bind mount")
    mount = mounts[0]
    if (
        Path(mount["Source"]).resolve(strict=True) != root
        or mount["Destination"] != "/fixture"
        or mount["RW"] is not True
    ):
        pytest.fail("fixture container mount does not match the isolated fixture")

    bindings = data["NetworkSettings"]["Ports"]["4090/tcp"]
    expected_binding = {
        "HostIp": "127.0.0.1",
        "HostPort": str(urlsplit(_fixture_url()).port),
    }
    if bindings != [expected_binding]:
        pytest.fail("fixture container is not isolated on the expected loopback port")


def _request(path: str, payload: dict[str, Any] | None = None) -> tuple[bytes, Any]:
    base_url = _fixture_url()
    _verify_container()
    data = None if payload is None else json.dumps(payload).encode("utf-8")
    request = Request(
        f"{base_url}{path}",
        data=data,
        headers={"Content-Type": "application/json"},
    )
    with urlopen(request, timeout=5) as response:
        body = response.read()
        return body, response.headers


def _index_info() -> int:
    body, _ = _request("/i")
    data = json.loads(body)
    assert data["version"] == "4.1.2"
    assert data["searchBackend"] == "sqlite"
    indices = [
        index for index in data["indices"] if index["name"] == FIXTURE_INDEX_NAME
    ]
    assert len(indices) == 1
    assert indices[0]["root"] == FIXTURE_ROOT
    assert indices[0]["models"] == []
    return int(indices[0]["id"])


@pytest.fixture(scope="module")
def fixture_index_id() -> Iterator[int]:
    yield _index_info()


def test_search_contract_returns_synthetic_metadata_and_highlight(
    fixture_index_id: int,
) -> None:
    body, _ = _request(
        "/fts/search",
        {
            "pageSize": 10,
            "sort": "score",
            "fetchAggregations": True,
            "query": "coast",
            "searchInPath": True,
            "highlight": True,
            "highlightContextSize": 20,
            "indexIds": [fixture_index_id],
        },
    )
    data = json.loads(body)
    hits = data["hits"]["hits"]
    assert len(hits) == 1
    hit = hits[0]
    assert hit["_source"]["name"] == "coast-notes"
    assert hit["_source"]["extension"] == "txt"
    assert hit["_source"]["index"] == fixture_index_id
    assert hit["highlight"]["content"] == (
        "hidden beach photo described in words, token <mark>coast</mark>-fixture-241."
    )
    assert data["aggregations"]["total_count"]["value"] == 1


def test_document_lookup_and_original_use_composite_sid(
    fixture_index_id: int,
) -> None:
    search_body, _ = _request(
        "/fts/search",
        {"pageSize": 10, "sort": "score", "query": "coast", "searchInPath": True},
    )
    hit = json.loads(search_body)["hits"]["hits"][0]
    decimal_id = int(hit["_id"])
    assert decimal_id >> 32 == fixture_index_id
    sid = f"{decimal_id >> 32:08x}.{decimal_id & 0xFFFFFFFF:08x}"

    document_body, _ = _request(f"/fts/d/{sid}")
    document = json.loads(document_body)
    assert document == {"extension": "txt", "name": "coast-notes", "path": ""}

    original_body, headers = _request(f"/f/{sid}")
    assert original_body.decode("utf-8") == EXPECTED_TEXT
    assert headers.get_content_type() == "text/plain"
    assert headers.get("Accept-Ranges") == "bytes"


def test_generated_image_thumbnail_contract(fixture_index_id: int) -> None:
    search_body, _ = _request(
        "/fts/search",
        {
            "pageSize": 10,
            "sort": "score",
            "query": "synthetic",
            "mimeTypes": ["image/jpeg"],
            "indexIds": [fixture_index_id],
            "searchInPath": True,
        },
    )
    hits = json.loads(search_body)["hits"]["hits"]
    assert len(hits) == 1
    hit = hits[0]
    assert hit["_source"]["name"] == "synthetic-image"
    assert hit["_source"]["thumbnail"] == 1
    decimal_id = int(hit["_id"])
    sid = f"{decimal_id >> 32:08x}.{decimal_id & 0xFFFFFFFF:08x}"

    thumbnail_body, headers = _request(f"/t/{sid}")
    assert thumbnail_body.startswith(b"RIFF")
    assert headers.get_content_type() == "image/jpeg"


def test_synthetic_trash_target_is_indexed_as_a_regular_file(
    fixture_index_id: int,
) -> None:
    body, _ = _request(
        "/fts/search",
        {
            "pageSize": 10,
            "sort": "score",
            "query": "913",
            "indexIds": [fixture_index_id],
            "searchInPath": True,
        },
    )
    hits = json.loads(body)["hits"]["hits"]
    assert len(hits) == 1
    source = hits[0]["_source"]
    assert source["name"] == "trash-target-fixture-913"
    assert source["extension"] == "txt"
    assert source["path"] == ""
    assert source["size"] == len(
        b"SYNTHETIC FIXTURE: trash integration token trash-fixture-913.\n"
    )
    assert source["index"] == fixture_index_id


def test_ocr_text_from_synthetic_image_is_searchable(
    fixture_index_id: int,
) -> None:
    body, _ = _request(
        "/fts/search",
        {
            "pageSize": 10,
            "sort": "score",
            "query": "orange",
            "indexIds": [fixture_index_id],
            "searchInPath": False,
        },
    )
    hits = json.loads(body)["hits"]["hits"]
    assert len(hits) == 1
    source = hits[0]["_source"]
    assert source["name"] == "synthetic-ocr-note"
    assert source["extension"] == "png"
    assert source["index"] == fixture_index_id


def test_sqlite_status_route_is_not_a_health_check() -> None:
    _fixture_url()
    _verify_container()
    request = Request(f"{_fixture_url()}/status")
    with pytest.raises(HTTPError) as error:
        urlopen(request, timeout=5)
    assert error.value.code == 500
