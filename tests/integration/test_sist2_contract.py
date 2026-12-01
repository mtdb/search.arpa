"""Real HTTP contract checks for the pinned, synthetic sist2 fixture.

These tests intentionally refuse non-local endpoints and verify the Docker
container, mount, image and published port before issuing HTTP requests.
"""

from __future__ import annotations

import json
import os
import re
import shutil
import subprocess
import time
import zipfile
from collections.abc import Iterator
from pathlib import Path
from tempfile import TemporaryDirectory
from typing import Any
from urllib.error import HTTPError
from urllib.parse import unquote, urlsplit
from urllib.request import Request, urlopen

import pytest
from fastapi.testclient import TestClient

from search_arpa.config import (
    AppConfig,
    FilesystemConfig,
    IndexPathMapping,
    ServerConfig,
    Sist2Config,
)
from search_arpa.main import create_app

DEFAULT_IMAGE_DIGEST = (
    "sha256:c855c5f72b5c6d260b096ed0385e97e3abf076fcf1c4e900df0cae35b6b3ef99"
)
DEFAULT_VERSION = "4.1.2"
FIXTURE_INDEX_NAME = "synthetic-main"
FIXTURE_ROOT = "/fixture/corpus/"
EXPECTED_TEXT = (
    "SYNTHETIC FIXTURE: hidden beach photo described in words, "
    "token coast-fixture-241.\n"
)


def _expected_image_digest() -> str:
    value = os.environ.get(
        "SEARCH_ARPA_SIST2_FIXTURE_IMAGE_DIGEST", DEFAULT_IMAGE_DIGEST
    )
    if re.fullmatch(r"sha256:[0-9a-f]{64}", value) is None:
        pytest.fail("fixture image digest must be an immutable sha256 digest")
    return value


def _expected_version() -> str:
    value = os.environ.get("SEARCH_ARPA_SIST2_FIXTURE_VERSION", DEFAULT_VERSION)
    if re.fullmatch(r"\d+\.\d+\.\d+", value) is None:
        pytest.fail("fixture version must use the MAJOR.MINOR.PATCH form")
    return value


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
    if data["Image"] != _expected_image_digest():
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
    container_environment = dict(
        entry.split("=", maxsplit=1) for entry in data["Config"]["Env"] if "=" in entry
    )
    expected_directories = {
        "HOME": "/fixture/home",
        "XDG_CONFIG_HOME": "/fixture/xdg-config",
        "XDG_CACHE_HOME": "/fixture/xdg-cache",
        "XDG_STATE_HOME": "/fixture/xdg-state",
    }
    if any(
        container_environment.get(key) != value
        for key, value in expected_directories.items()
    ):
        pytest.fail("fixture HOME and XDG directories are not isolated")


def _request(
    path: str,
    payload: dict[str, Any] | None = None,
    *,
    extra_headers: dict[str, str] | None = None,
) -> tuple[bytes, Any]:
    base_url = _fixture_url()
    _verify_container()
    data = None if payload is None else json.dumps(payload).encode("utf-8")
    request = Request(
        f"{base_url}{path}",
        data=data,
        headers={"Content-Type": "application/json", **(extra_headers or {})},
    )
    with urlopen(request, timeout=5) as response:
        body = response.read()
        return body, response.headers


def _index_info() -> int:
    body, _ = _request("/i")
    data = json.loads(body)
    assert data["version"] == _expected_version()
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
            "query": "described",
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
        "SYNTHETIC FIXTURE: hidden beach photo <mark>described</mark> in words, "
        "token coast-fixture-241."
    )
    assert data["aggregations"]["total_count"]["value"] == 1


def test_document_lookup_and_original_use_composite_sid(
    fixture_index_id: int,
) -> None:
    search_body, _ = _request(
        "/fts/search",
        {
            "pageSize": 10,
            "sort": "score",
            "query": "described",
            "searchInPath": True,
        },
    )
    hit = json.loads(search_body)["hits"]["hits"][0]
    decimal_id = int(hit["_id"])
    assert decimal_id >> 32 == fixture_index_id
    sid = f"{decimal_id >> 32:08x}.{decimal_id & 0xFFFFFFFF:08x}"

    document_body, _ = _request(f"/fts/d/{sid}")
    document = json.loads(document_body)
    # 4.1.2 returns exactly these three fields. 4.2.1 additionally returns the
    # extracted ``content`` for text files and ``videoc``/``width``/``height``
    # for images. Those additions are tolerated because the adapter only reads
    # this required subset.
    required = {"extension": "txt", "name": "coast-notes", "path": ""}
    assert required.items() <= document.items()

    original_body, headers = _request(f"/f/{sid}")
    assert original_body.decode("utf-8") == EXPECTED_TEXT
    assert headers.get_content_type() == "text/plain"
    assert headers.get("Accept-Ranges") == "bytes"
    range_body, range_headers = _request(
        f"/f/{sid}", extra_headers={"Range": "bytes=0-8"}
    )
    assert range_body == EXPECTED_TEXT.encode()[:9]
    assert range_headers.get("Content-Range") == f"bytes 0-8/{len(EXPECTED_TEXT)}"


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


def test_real_app_filters_and_search_after_preserve_fixture_results(
    fixture_index_id: int,
) -> None:
    _verify_container()
    app_origin = "http://127.0.0.1:14093"
    fixture_url = _fixture_url()
    secret = b"synthetic-app-contract-secret-only"
    app = create_app(
        AppConfig(
            server=ServerConfig(port=14093, allowed_origins=[app_origin]),
            sist2=Sist2Config(
                base_url=fixture_url,
                allowed_origins=[fixture_url],
                backend="sqlite",
                supported_versions=[_expected_version()],
            ),
        ),
        bootstrap_secret=secret,
    )

    with TestClient(app, base_url=app_origin) as client:
        login = client.post(
            "/api/login",
            json={"secret": secret.decode()},
            headers={"Origin": app_origin},
        )
        assert login.status_code == 200
        csrf = client.get("/api/session").json()["csrf_token"]
        headers = {"Origin": app_origin, "X-CSRF-Token": csrf}

        nested = client.post(
            "/api/search",
            json={
                "query": "coast",
                "page_size": 10,
                "filters": {
                    "index_ids": [fixture_index_id],
                    "paths": ["nested"],
                },
            },
            headers=headers,
        )
        assert nested.status_code == 200
        assert [item["name"] for item in nested.json()["items"]] == [
            "coast-folder-fixture-010.txt"
        ]

        described = client.post(
            "/api/search",
            json={
                "query": "described",
                "page_size": 10,
                "filters": {"index_ids": [fixture_index_id]},
            },
            headers=headers,
        )
        assert described.status_code == 200
        item = described.json()["items"][0]
        file_info = client.get(f"/api/files/{item['ref']}")
        assert file_info.status_code == 200
        assert file_info.json()["name"] == "coast-notes.txt"
        assert file_info.json()["display_path"] == "coast-notes.txt"
        assert file_info.json()["size_bytes"] == len(EXPECTED_TEXT.encode())

        preview = client.get(f"/api/files/{item['ref']}/preview")
        assert preview.status_code == 200
        assert preview.json() == {"kind": "text", "content": EXPECTED_TEXT}
        download = client.get(f"/api/files/{item['ref']}/download")
        assert download.status_code == 200
        assert download.content == EXPECTED_TEXT.encode()
        assert "attachment" in download.headers["content-disposition"]
        ranged = client.get(
            f"/api/files/{item['ref']}/download", headers={"Range": "bytes=0-8"}
        )
        assert ranged.status_code == 206
        assert ranged.content == EXPECTED_TEXT.encode()[:9]
        assert ranged.headers["content-range"] == (
            f"bytes 0-8/{len(EXPECTED_TEXT.encode())}"
        )
        unsatisfiable = client.get(
            f"/api/files/{item['ref']}/download",
            headers={"Range": f"bytes={len(EXPECTED_TEXT.encode())}-"},
        )
        assert unsatisfiable.status_code == 416
        assert unsatisfiable.headers["content-range"] == (
            f"bytes */{len(EXPECTED_TEXT.encode())}"
        )

        sized = client.post(
            "/api/search",
            json={
                "query": "alpine",
                "page_size": 10,
                "filters": {"index_ids": [fixture_index_id], "size_min": 67},
            },
            headers=headers,
        )
        assert sized.status_code == 200
        assert [item["name"] for item in sized.json()["items"]] == [
            "mountain-notes.txt"
        ]

        dated = client.post(
            "/api/search",
            json={
                "query": "coast",
                "page_size": 10,
                "filters": {
                    "index_ids": [fixture_index_id],
                    "date_min": 1_735_689_600,
                    "date_max": 1_735_689_600,
                },
            },
            headers=headers,
        )
        assert dated.status_code == 200
        assert [item["name"] for item in dated.json()["items"]] == ["coast-notes.txt"]

        for query, expected_names in (
            ("café", ["query-notes.txt"]),
            ('quoted "phrase"', ["query-notes.txt"]),
            ('unterminated"', []),
        ):
            response = client.post(
                "/api/search",
                json={
                    "query": query,
                    "page_size": 10,
                    "filters": {"index_ids": [fixture_index_id]},
                },
                headers=headers,
            )
            assert response.status_code == 200
            assert [item["name"] for item in response.json()["items"]] == (
                expected_names
            )

        page_request: dict[str, Any] = {
            "query": "tie-fixture-777",
            "page_size": 1,
            "sort": "size",
            "filters": {"index_ids": [fixture_index_id]},
        }
        names: list[str] = []
        page_count = 0
        while page_count < 5:
            page = client.post("/api/search", json=page_request, headers=headers)
            assert page.status_code == 200
            response = page.json()
            items = response["items"]
            if page_count == 0:
                assert response["total"] == 3
            if not items:
                break
            names.extend(item["name"] for item in items)
            page_request["cursor"] = response["next_cursor"]
            page_count += 1
            if response["next_cursor"] is None:
                break

        assert page_count == 3
        assert sorted(names) == [
            "tie-a-fixture-777.txt",
            "tie-b-fixture-777.txt",
            "tie-c-fixture-777.txt",
        ]

        expected_orders = {
            "name": ["sort-alpha.txt", "sort-bravo.txt", "sort-charlie.txt"],
            "modified": ["sort-bravo.txt", "sort-charlie.txt", "sort-alpha.txt"],
            "size": ["sort-bravo.txt", "sort-charlie.txt", "sort-alpha.txt"],
        }
        for sort, expected_names in expected_orders.items():
            sort_request: dict[str, Any] = {
                "query": "sort needle 417",
                "page_size": 2,
                "sort": sort,
                "filters": {"index_ids": [fixture_index_id]},
            }
            sorted_items: list[dict[str, Any]] = []
            for _ in range(3):
                response = client.post(
                    "/api/search", json=sort_request, headers=headers
                )
                assert response.status_code == 200
                page_data = response.json()
                sorted_items.extend(page_data["items"])
                sort_request["cursor"] = page_data["next_cursor"]
                if page_data["next_cursor"] is None:
                    break
            assert [item["name"] for item in sorted_items] == expected_names
            assert len({item["ref"] for item in sorted_items}) == 3
            if sort == "modified":
                assert [item["modified_at"] for item in sorted_items] == [
                    "2026-01-01T00:00:00Z",
                    "2025-03-01T00:00:00Z",
                    "2025-01-01T00:00:00Z",
                ]


def test_real_app_search_handles_punctuation_and_accents(
    fixture_index_id: int,
) -> None:
    _verify_container()
    app_origin = "http://127.0.0.1:14093"
    fixture_url = _fixture_url()
    secret = b"synthetic-query-contract-secret-only"
    app = create_app(
        AppConfig(
            server=ServerConfig(port=14093, allowed_origins=[app_origin]),
            sist2=Sist2Config(
                base_url=fixture_url,
                allowed_origins=[fixture_url],
                backend="sqlite",
                supported_versions=[_expected_version()],
            ),
        ),
        bootstrap_secret=secret,
    )

    with TestClient(app, base_url=app_origin) as client:
        login = client.post(
            "/api/login",
            json={"secret": secret.decode()},
            headers={"Origin": app_origin},
        )
        assert login.status_code == 200
        csrf = client.get("/api/session").json()["csrf_token"]
        headers = {"Origin": app_origin, "X-CSRF-Token": csrf}

        cases = (
            ("café", ["query-notes.txt"]),
            ("résumé", ["query-notes.txt"]),
            ('quoted "phrase"', ["query-notes.txt"]),
            ("quotes,", ["query-notes.txt"]),
            ("query-special-731", ["query-notes.txt"]),
            ('unterminated"', []),
        )
        for query, expected_names in cases:
            response = client.post(
                "/api/search",
                json={
                    "query": query,
                    "page_size": 10,
                    "filters": {"index_ids": [fixture_index_id]},
                },
                headers=headers,
            )
            assert response.status_code == 200, query
            assert [item["name"] for item in response.json()["items"]] == (
                expected_names
            ), query


def test_real_app_download_forwards_verified_byte_ranges(
    fixture_index_id: int,
) -> None:
    _verify_container()
    app_origin = "http://127.0.0.1:14093"
    fixture_url = _fixture_url()
    secret = b"synthetic-range-contract-secret-only"
    app = create_app(
        AppConfig(
            server=ServerConfig(port=14093, allowed_origins=[app_origin]),
            sist2=Sist2Config(
                base_url=fixture_url,
                allowed_origins=[fixture_url],
                backend="sqlite",
                supported_versions=[_expected_version()],
            ),
        ),
        bootstrap_secret=secret,
    )

    with TestClient(app, base_url=app_origin) as client:
        login = client.post(
            "/api/login",
            json={"secret": secret.decode()},
            headers={"Origin": app_origin},
        )
        assert login.status_code == 200
        csrf = client.get("/api/session").json()["csrf_token"]
        headers = {"Origin": app_origin, "X-CSRF-Token": csrf}
        search = client.post(
            "/api/search",
            json={
                "query": "verification",
                "page_size": 10,
                "filters": {"index_ids": [fixture_index_id]},
            },
            headers=headers,
        )
        assert search.status_code == 200
        item = search.json()["items"][0]
        assert item["name"] == "range-note.txt"

        ranged = client.get(
            f"/api/files/{item['ref']}/download", headers={"Range": "bytes=0-8"}
        )
        assert ranged.status_code == 206
        assert ranged.content == b"SYNTHETIC"
        assert ranged.headers["content-range"] == "bytes 0-8/61"
        assert ranged.headers["accept-ranges"] == "bytes"

        suffix = client.get(
            f"/api/files/{item['ref']}/download", headers={"Range": "bytes=-3"}
        )
        assert suffix.status_code == 206
        assert suffix.content == b"9.\n"
        assert suffix.headers["content-range"] == "bytes 58-60/61"

        invalid = client.get(
            f"/api/files/{item['ref']}/download",
            headers={"Range": "bytes=0-1,4-5"},
        )
        assert invalid.status_code == 416
        assert invalid.headers["content-range"] == "bytes */61"


def test_real_overlapping_indices_deduplicate_trash_and_suppress_both_records(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    if os.environ.get("SEARCH_ARPA_OVERLAP_FIXTURE") != "1":
        pytest.skip("set SEARCH_ARPA_OVERLAP_FIXTURE=1 for the isolated overlap test")
    if os.getuid() == 0:
        pytest.skip("Trash integration must run as an unprivileged user")
    if shutil.which("gio") is None:
        pytest.skip("GIO is not installed")

    fixture_url = _fixture_url()
    _verify_container()
    fixture_root = Path(os.environ["SEARCH_ARPA_SIST2_FIXTURE_ROOT"]).resolve(
        strict=True
    )
    target = fixture_root / "corpus" / "overlap-note.txt"
    sentinel = fixture_root / "outside-synthetic-sentinel.txt"
    expected_content = b"SYNTHETIC OVERLAP FIXTURE: token overlap-fixture-219.\n"
    sentinel_content = b"synthetic outside sentinel stays unchanged\n"
    if not (fixture_root / ".search-arpa-synthetic-fixture").is_file():
        pytest.fail("overlap test requires the marked synthetic fixture root")
    if (
        target.read_bytes() != expected_content
        or sentinel.read_bytes() != sentinel_content
    ):
        pytest.fail("overlap fixture files do not match the expected synthetic data")

    info_body, _ = _request("/i")
    info = json.loads(info_body)
    indices = {
        index["name"]: index
        for index in info["indices"]
        if index.get("name") in {"synthetic-overlap-a", "synthetic-overlap-b"}
    }
    if set(indices) != {"synthetic-overlap-a", "synthetic-overlap-b"}:
        pytest.fail("fixture must contain the two synthetic overlapping indices")
    index_ids = sorted(int(index["id"]) for index in indices.values())
    for index in indices.values():
        if index.get("root") != FIXTURE_ROOT or index.get("models") != []:
            pytest.fail("overlap index has unexpected root or model metadata")

    app_origin = "http://127.0.0.1:14099"
    secret = b"synthetic-overlap-app-secret-only"
    monkeypatch.setattr("search_arpa.main.TRASH_MUTATIONS_VERIFIED", True)
    with TemporaryDirectory(
        prefix=".search-arpa-overlap-app-", dir=fixture_root
    ) as temporary_app_root:
        app_root = Path(temporary_app_root)
        app_home = app_root / "home"
        app_data = app_root / "data"
        app_home.mkdir(mode=0o700)
        app_data.mkdir(mode=0o700)
        config = AppConfig(
            server=ServerConfig(port=14099, allowed_origins=[app_origin]),
            sist2=Sist2Config(
                base_url=fixture_url,
                allowed_origins=[fixture_url],
                backend="sqlite",
                supported_versions=[_expected_version()],
            ),
            filesystem=FilesystemConfig(
                index_mappings=[
                    IndexPathMapping(
                        index_id=index_id,
                        upstream_root=FIXTURE_ROOT,
                        host_root=fixture_root / "corpus",
                        allow_trash=True,
                    )
                    for index_id in index_ids
                ]
            ),
        )
        app = create_app(
            config,
            bootstrap_secret=secret,
            journal_path=app_root / "state" / "operations.sqlite3",
            trash_environment={
                "HOME": str(app_home),
                "XDG_DATA_HOME": str(app_data),
            },
        )

        with TestClient(app, base_url=app_origin) as client:
            login = client.post(
                "/api/login",
                json={"secret": secret.decode()},
                headers={"Origin": app_origin},
            )
            assert login.status_code == 200
            csrf = client.get("/api/session").json()["csrf_token"]
            headers = {"Origin": app_origin, "X-CSRF-Token": csrf}
            search = client.post(
                "/api/search",
                json={
                    "query": "overlap",
                    "page_size": 10,
                    "filters": {"index_ids": index_ids},
                },
                headers=headers,
            )
            assert search.status_code == 200
            items = search.json()["items"]
            assert len(items) == 2
            assert {item["name"] for item in items} == {"overlap-note.txt"}

            prepared = client.post(
                "/api/trash/prepare",
                json={"refs": [item["ref"] for item in items]},
                headers=headers,
            )
            review = prepared.json()
            assert prepared.status_code == 200
            assert review["eligible_count"] == 1
            assert [item["eligible"] for item in review["items"]] == [True, False]
            assert "already selected" in review["items"][1]["reason"]

            committed = client.post(
                "/api/trash/commit",
                json={
                    "intent_id": review["intent_id"],
                    "idempotency_key": "00000000-0000-4000-8000-000000000001",
                },
                headers=headers,
            )
            assert committed.status_code == 200
            operation = committed.json()
            deadline = time.monotonic() + 20
            while operation["status"] == "committing" and time.monotonic() < deadline:
                time.sleep(0.05)
                operation_response = client.get(
                    f"/api/operations/{operation['operation_id']}"
                )
                assert operation_response.status_code == 200
                operation = operation_response.json()
            assert operation["status"] == "completed"
            assert len(operation["items"]) == 1
            assert operation["items"][0]["outcome"] == "trashed"
            assert not target.exists()

            trash_root = app_data / "Trash"
            trashed_files = list((trash_root / "files").iterdir())
            info_files = list((trash_root / "info").glob("*.trashinfo"))
            assert len(trashed_files) == len(info_files) == 1
            assert trashed_files[0].read_bytes() == expected_content
            trash_info = info_files[0].read_text(encoding="utf-8")
            original_path = next(
                unquote(line.removeprefix("Path="))
                for line in trash_info.splitlines()
                if line.startswith("Path=")
            )
            assert original_path == str(target)

            stale = client.post(
                "/api/search",
                json={
                    "query": "overlap",
                    "page_size": 10,
                    "filters": {"index_ids": index_ids},
                },
                headers=headers,
            )
            assert stale.status_code == 200
            assert stale.json()["items"] == []
            assert stale.json()["total"] is None
            assert stale.json()["warnings"]

    assert sentinel.read_bytes() == sentinel_content


def test_real_archive_member_is_never_previewed_downloaded_or_trashed(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    if os.environ.get("SEARCH_ARPA_ARCHIVE_FIXTURE") != "1":
        pytest.skip("set SEARCH_ARPA_ARCHIVE_FIXTURE=1 for the isolated archive test")
    if shutil.which("gio") is None:
        pytest.skip("GIO is not installed")

    fixture_url = _fixture_url()
    _verify_container()
    fixture_root = Path(os.environ["SEARCH_ARPA_SIST2_FIXTURE_ROOT"]).resolve(
        strict=True
    )
    if not (fixture_root / ".search-arpa-synthetic-fixture").is_file():
        pytest.fail("archive test requires the marked synthetic fixture root")
    archive_path = fixture_root / "corpus" / "synthetic-archive.zip"
    archive_before = archive_path.read_bytes()
    archive_text = b"SYNTHETIC ARCHIVE FIXTURE: archivechildtoken555.\n"
    with zipfile.ZipFile(archive_path) as archive:
        if archive.namelist() != ["archive-note.txt"]:
            pytest.fail("archive fixture must contain only its synthetic note")
        if archive.read("archive-note.txt") != archive_text:
            pytest.fail("archive member does not match expected synthetic data")

    info_body, _ = _request("/i")
    info = json.loads(info_body)
    index = next(
        (item for item in info["indices"] if item.get("name") == "synthetic-archive"),
        None,
    )
    if index is None or index.get("root") != FIXTURE_ROOT:
        pytest.fail(
            "fixture must expose the synthetic-archive index at /fixture/corpus/"
        )
    index_id = int(index["id"])

    app_origin = "http://127.0.0.1:14099"
    secret = b"synthetic-archive-app-secret-only"
    monkeypatch.setattr("search_arpa.main.TRASH_MUTATIONS_VERIFIED", True)
    with TemporaryDirectory(
        prefix=".search-arpa-archive-app-", dir=fixture_root
    ) as raw:
        app_root = Path(raw)
        app_home = app_root / "home"
        app_data = app_root / "data"
        app_home.mkdir(mode=0o700)
        app_data.mkdir(mode=0o700)
        app = create_app(
            AppConfig(
                server=ServerConfig(port=14099, allowed_origins=[app_origin]),
                sist2=Sist2Config(
                    base_url=fixture_url,
                    allowed_origins=[fixture_url],
                    backend="sqlite",
                    supported_versions=[_expected_version()],
                ),
                filesystem=FilesystemConfig(
                    index_mappings=[
                        IndexPathMapping(
                            index_id=index_id,
                            upstream_root=FIXTURE_ROOT,
                            host_root=fixture_root / "corpus",
                            allow_trash=True,
                        )
                    ]
                ),
            ),
            bootstrap_secret=secret,
            journal_path=app_root / "state" / "operations.sqlite3",
            trash_environment={
                "HOME": str(app_home),
                "XDG_DATA_HOME": str(app_data),
            },
        )

        with TestClient(app, base_url=app_origin) as client:
            login = client.post(
                "/api/login",
                json={"secret": secret.decode()},
                headers={"Origin": app_origin},
            )
            assert login.status_code == 200
            csrf = client.get("/api/session").json()["csrf_token"]
            headers = {"Origin": app_origin, "X-CSRF-Token": csrf}
            search = client.post(
                "/api/search",
                json={
                    "query": "archivechildtoken555",
                    "page_size": 10,
                    "filters": {"index_ids": [index_id]},
                },
                headers=headers,
            )
            assert search.status_code == 200
            items = search.json()["items"]
            assert len(items) == 1
            item = items[0]
            assert item["archive_member"] is True
            assert item["actions"] == {
                "preview": False,
                "download": False,
                "trash": False,
            }

            for suffix in ("preview", "download", "thumbnail"):
                response = client.get(f"/api/files/{item['ref']}/{suffix}")
                assert response.status_code == 415

            prepared = client.post(
                "/api/trash/prepare",
                json={"refs": [item["ref"]]},
                headers=headers,
            )
            assert prepared.status_code == 200
            review = prepared.json()
            assert review["eligible_count"] == 0
            assert review["intent_id"] is None
            assert review["items"][0]["eligible"] is False
            assert "archive members" in review["items"][0]["reason"]

            assert not (app_data / "Trash").exists()
            assert archive_path.read_bytes() == archive_before
