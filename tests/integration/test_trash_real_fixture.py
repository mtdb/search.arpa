"""One-shot real app and real sist2 Trash integration on synthetic files only."""

from __future__ import annotations

import json
import os
import re
import subprocess
import time
import uuid
from http.cookiejar import CookieJar
from pathlib import Path
from typing import Any, cast
from urllib.parse import unquote, urlsplit
from urllib.request import HTTPCookieProcessor, Request, build_opener, urlopen

import pytest

PINNED_IMAGE = (
    "sist2app/sist2@sha256:"
    "c855c5f72b5c6d260b096ed0385e97e3abf076fcf1c4e900df0cae35b6b3ef99"
)
FIXTURE_CONTAINER = os.environ.get(
    "SEARCH_ARPA_SIST2_FIXTURE_CONTAINER", "search-arpa-m0-sist2"
)
FIXTURE_PORT = int(os.environ.get("SEARCH_ARPA_TRASH_SIST2_PORT", "14091"))
FIXTURE_ROOT = Path(
    os.environ.get("SEARCH_ARPA_TRASH_FIXTURE_ROOT", "/tmp/search-arpa-m0-yX0irJ")
)
APP_ROOT = Path(os.environ.get("SEARCH_ARPA_TRASH_APP_ROOT", "/tmp/search-arpa-m3-app"))
APP_URL = os.environ.get("SEARCH_ARPA_TRASH_APP_URL", "http://127.0.0.1:18768")
TARGET_RELATIVE = Path("corpus/trash-target-fixture-913.txt")
TARGET_CONTENT = b"SYNTHETIC FIXTURE: trash integration token trash-fixture-913.\n"
RECREATED_CONTENT = (
    b"SYNTHETIC FIXTURE: recreated after Trash token trash-fixture-913.\n"
)


def _expected_version() -> str:
    value = os.environ.get("SEARCH_ARPA_SIST2_FIXTURE_VERSION", "4.1.2")
    if re.fullmatch(r"\d+\.\d+\.\d+", value) is None:
        pytest.fail("fixture version must use the MAJOR.MINOR.PATCH form")
    return value


def _app_opener() -> Any:
    return build_opener(HTTPCookieProcessor(CookieJar()))


def _json_request(
    opener: Any,
    path: str,
    *,
    payload: dict[str, Any] | None = None,
    csrf: str | None = None,
) -> dict[str, Any]:
    data = None if payload is None else json.dumps(payload).encode("utf-8")
    headers = {"Origin": APP_URL}
    if data is not None:
        headers["Content-Type"] = "application/json"
    if csrf is not None:
        headers["X-CSRF-Token"] = csrf
    request = Request(f"{APP_URL}{path}", data=data, headers=headers)
    with opener.open(request, timeout=10) as response:
        return cast(dict[str, Any], json.loads(response.read()))


def _assert_isolated_fixture() -> tuple[Path, Path]:
    fixture_root = FIXTURE_ROOT.resolve(strict=True)
    app_root = APP_ROOT.resolve(strict=True)
    target = _verify_target(fixture_root)
    _verify_fixture_container(fixture_root)
    app_data = _verify_app_root(app_root)
    _verify_app_endpoint()
    return target, app_data


def _verify_target(fixture_root: Path) -> Path:
    if not (fixture_root / ".search-arpa-synthetic-fixture").is_file():
        pytest.fail("real Trash test requires the M0 synthetic fixture marker")
    target = fixture_root / TARGET_RELATIVE
    if target.is_symlink() or not target.is_file():
        pytest.fail("the indexed Trash target must be a real synthetic regular file")
    if target.read_bytes() != TARGET_CONTENT:
        pytest.fail("the Trash target does not contain the expected synthetic data")
    return target


def _verify_fixture_container(fixture_root: Path) -> None:
    inspected = subprocess.run(
        ["docker", "inspect", FIXTURE_CONTAINER],
        check=True,
        capture_output=True,
        text=True,
    )
    data = json.loads(inspected.stdout)[0]
    if data["Image"] != PINNED_IMAGE.split("@", maxsplit=1)[1]:
        pytest.fail("the real Trash test is not using the pinned sist2 image")
    if data["State"]["Status"] != "running":
        pytest.fail("the disposable sist2 fixture is not running")
    mount = _single_fixture_mount(data["Mounts"], fixture_root)
    if mount["Destination"] != "/fixture" or mount["RW"] is not True:
        pytest.fail("the disposable sist2 bind mount failed isolation checks")
    ports = data["NetworkSettings"]["Ports"]["4090/tcp"]
    if ports != [{"HostIp": "127.0.0.1", "HostPort": str(FIXTURE_PORT)}]:
        pytest.fail("the disposable sist2 port is not bound only to loopback")


def _single_fixture_mount(
    mounts: list[dict[str, Any]], fixture_root: Path
) -> dict[str, Any]:
    if len(mounts) != 1:
        pytest.fail("the disposable sist2 container must have one bind mount")
    mount = mounts[0]
    source = Path(mount["Source"]).resolve(strict=True)
    if source != fixture_root:
        pytest.fail("the disposable sist2 bind mount failed isolation checks")
    return mount


def _verify_app_root(app_root: Path) -> Path:
    if not (app_root / ".search-arpa-trash-fixture").is_file():
        pytest.fail("real Trash test requires the isolated app marker")
    app_state = (app_root / "state").resolve(strict=True)
    app_data = (app_root / "data").resolve(strict=True)
    secret_file = app_state / "search.arpa" / "bootstrap-secret"
    _verify_private_app_state(secret_file, app_data, app_root)
    return app_data


def _verify_private_app_state(
    secret_file: Path, app_data: Path, app_root: Path
) -> None:
    if not secret_file.is_file():
        pytest.fail("isolated app bootstrap secret is missing")
    if secret_file.stat().st_mode & 0o077:
        pytest.fail("isolated app bootstrap secret is not owner-only")
    if not app_data.is_relative_to(app_root):
        pytest.fail("app XDG data is outside the isolated app root")


def _verify_app_endpoint() -> None:
    parsed = urlsplit(APP_URL)
    if parsed.scheme != "http" or parsed.hostname != "127.0.0.1":
        pytest.fail("the app test endpoint must use HTTP on loopback")
    if parsed.port != int(os.environ.get("SEARCH_ARPA_TRASH_APP_PORT", "18768")):
        pytest.fail("the app test endpoint must use the dedicated port")
    if parsed.path:
        pytest.fail("the app test endpoint must be the dedicated loopback port")


def test_real_sist2_result_uses_two_stage_system_trash() -> None:
    if os.environ.get("SEARCH_ARPA_TRASH_REAL_FIXTURE") != "1":
        pytest.skip("set SEARCH_ARPA_TRASH_REAL_FIXTURE=1 for the isolated real test")
    target, app_data = _assert_isolated_fixture()
    secret = (APP_ROOT / "state" / "search.arpa" / "bootstrap-secret").read_text(
        encoding="utf-8"
    )
    opener = _app_opener()
    csrf = _authenticate_app(opener, secret)
    result = _find_trash_target(opener, csrf)
    review = _prepare_trash(opener, csrf, result, target)
    _commit_trash(opener, csrf, review, target)
    _verify_private_trash(target, app_data)
    _verify_suppression_and_reconciliation(opener, csrf)
    _refresh_synthetic_index()
    _verify_reconciliation_after_refresh(opener, csrf)
    _recreate_synthetic_target(target)
    _refresh_synthetic_index(rebuild=True)
    _verify_recreated_target_is_still_missing_from_index(opener, csrf)
    _refresh_synthetic_index(rebuild=True)
    _verify_recreated_target_is_searchable(opener, csrf, target, app_data)


def _authenticate_app(opener: Any, secret: str) -> str:
    session = _json_request(opener, "/api/session")
    assert session["authenticated"] is False
    login = _json_request(opener, "/api/login", payload={"secret": secret})
    assert login["authenticated"] is True
    csrf = _json_request(opener, "/api/session")["csrf_token"]
    assert isinstance(csrf, str)
    return csrf


def _find_trash_target(opener: Any, csrf: str) -> dict[str, Any]:
    capabilities = _json_request(opener, "/api/capabilities")
    assert capabilities["compatible"] is True
    assert capabilities["version"] == _expected_version()
    assert capabilities["backend"] == "sqlite"
    assert capabilities["features"]["trash"] is True
    search = _json_request(opener, "/api/search", payload={"query": "913"}, csrf=csrf)
    assert len(search["items"]) == 1
    result = cast(dict[str, Any], search["items"][0])
    assert result["name"] == TARGET_RELATIVE.name
    assert result["actions"]["trash"] is True
    assert result["trash_reason"] is None
    return result


def _prepare_trash(
    opener: Any, csrf: str, result: dict[str, Any], target: Path
) -> dict[str, Any]:
    review = _json_request(
        opener,
        "/api/trash/prepare",
        payload={"refs": [result["ref"]]},
        csrf=csrf,
    )
    assert review["eligible_count"] == 1
    assert review["eligible_bytes"] == len(TARGET_CONTENT)
    assert review["items"][0]["eligible"] is True
    assert review["items"][0]["local_path"] == str(target)
    return review


def _commit_trash(opener: Any, csrf: str, review: dict[str, Any], target: Path) -> None:
    committed = _json_request(
        opener,
        "/api/trash/commit",
        payload={
            "intent_id": review["intent_id"],
            "idempotency_key": str(uuid.uuid4()),
        },
        csrf=csrf,
    )
    operation_id = committed["operation_id"]
    operation = committed
    deadline = time.monotonic() + 30
    while operation["status"] == "committing" and time.monotonic() < deadline:
        time.sleep(0.2)
        operation = _json_request(opener, f"/api/operations/{operation_id}")
    assert operation["status"] == "completed"
    assert operation["items"][0]["outcome"] == "trashed"
    assert not target.exists()


def _verify_private_trash(target: Path, app_data: Path) -> None:
    trash_root = app_data / "Trash"
    info_files = list(
        (trash_root / "info").glob("trash-target-fixture-913.txt*.trashinfo")
    )
    assert len(info_files) == 1
    info = info_files[0].read_text(encoding="utf-8")
    original_path = next(
        unquote(line.removeprefix("Path="))
        for line in info.splitlines()
        if line.startswith("Path=")
    )
    assert original_path == str(target)
    trashed = trash_root / "files" / info_files[0].name.removesuffix(".trashinfo")
    assert trashed.read_bytes() == TARGET_CONTENT


def _verify_suppression_and_reconciliation(opener: Any, csrf: str) -> None:
    stale = _json_request(opener, "/api/search", payload={"query": "913"}, csrf=csrf)
    assert stale["items"] == []
    assert stale["total"] is None
    assert stale["warnings"]
    before = _json_request(opener, "/api/reconcile", payload={}, csrf=csrf)
    assert before == {"checked": 1, "reconciled": 0, "pending": 1}


def _refresh_synthetic_index(*, rebuild: bool = False) -> None:
    subprocess.run(
        [
            "docker",
            "exec",
            FIXTURE_CONTAINER,
            "/root/sist2",
            "scan",
            "--threads",
            "1",
            "--thumbnail-count",
            "1",
            "--name",
            "synthetic-main",
            "--incremental",
            "--output",
            "/fixture/indexes/main.sist2",
            "/fixture/corpus",
        ],
        check=True,
        capture_output=True,
        text=True,
    )
    sqlite_index_command = [
        "docker",
        "exec",
        FIXTURE_CONTAINER,
        "/root/sist2",
        "sqlite-index",
    ]
    if rebuild:
        sqlite_index_command.append("--rebuild")
    sqlite_index_command.extend(
        [
            "--search-index",
            "/fixture/indexes/search.sist2",
            "/fixture/indexes/main.sist2",
        ]
    )
    subprocess.run(
        sqlite_index_command,
        check=True,
        capture_output=True,
        text=True,
    )
    subprocess.run(["docker", "restart", FIXTURE_CONTAINER], check=True)
    _wait_for_fixture_restart()


def _wait_for_fixture_restart() -> None:
    for attempt in range(30):
        try:
            with urlopen(f"http://127.0.0.1:{FIXTURE_PORT}/i", timeout=2) as response:
                info = json.loads(response.read())
            assert info["version"] == _expected_version()
            return
        except OSError:
            if attempt == 29:
                raise
            time.sleep(1)
    pytest.fail("disposable sist2 fixture did not restart")


def _verify_reconciliation_after_refresh(opener: Any, csrf: str) -> None:
    result = _json_request(opener, "/api/reconcile", payload={}, csrf=csrf)
    assert result == {"checked": 1, "reconciled": 1, "pending": 0}


def _recreate_synthetic_target(target: Path) -> None:
    if target.exists() or target.is_symlink():
        pytest.fail("the synthetic target unexpectedly exists before recreation")
    target.write_bytes(RECREATED_CONTENT)
    os.utime(target, None)
    if target.read_bytes() != RECREATED_CONTENT:
        pytest.fail("the recreated synthetic target has unexpected content")


def _verify_recreated_target_is_still_missing_from_index(
    opener: Any, csrf: str
) -> None:
    search = _json_request(opener, "/api/search", payload={"query": "913"}, csrf=csrf)
    assert search["total"] == 0
    assert search["items"] == []
    status = _json_request(opener, "/api/index/status")
    assert status["pending_reconciliation"] == 0


def _verify_recreated_target_is_searchable(
    opener: Any, csrf: str, target: Path, app_data: Path
) -> None:
    assert target.read_bytes() == RECREATED_CONTENT
    search = _json_request(opener, "/api/search", payload={"query": "913"}, csrf=csrf)
    assert search["total"] == 1
    assert len(search["items"]) == 1
    item = cast(dict[str, Any], search["items"][0])
    assert item["name"] == TARGET_RELATIVE.name
    assert item["actions"]["trash"] is True
    assert item["trash_reason"] is None
    status = _json_request(opener, "/api/index/status")
    assert status["pending_reconciliation"] == 0
    _verify_private_trash(target, app_data)
