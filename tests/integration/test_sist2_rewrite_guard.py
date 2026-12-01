"""Real rewritten-media refusal against an isolated pinned sist2 fixture."""

from __future__ import annotations

import asyncio
import json
import os
import re
import subprocess
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from threading import Thread
from typing import Any
from urllib.parse import urlsplit

import httpx
import pytest

from search_arpa.config import (
    AppConfig,
    FilesystemConfig,
    IndexPathMapping,
    ServerConfig,
    Sist2Config,
)
from search_arpa.main import create_app

PINNED_IMAGE = (
    "sist2app/sist2@sha256:"
    "c855c5f72b5c6d260b096ed0385e97e3abf076fcf1c4e900df0cae35b6b3ef99"
)
APP_ORIGIN = "http://127.0.0.1:18766"
EXPECTED_REWRITE_URL = "http://127.0.0.1:14155/redirected/"
BOOTSTRAP_SECRET = b"synthetic-only-rewrite-integration-secret"
TARGET_CONTENT = b"SYNTHETIC rewritten media fixture. token rewrite-media-628.\n"


def _expected_version() -> str:
    value = os.environ.get("SEARCH_ARPA_SIST2_FIXTURE_VERSION", "4.1.2")
    if re.fullmatch(r"\d+\.\d+\.\d+", value) is None:
        pytest.fail("fixture version must use the MAJOR.MINOR.PATCH form")
    return value


def _configured_fixture() -> tuple[str, str, Path]:
    fixture_url = os.environ.get("SEARCH_ARPA_REWRITE_FIXTURE_URL")
    container_name = os.environ.get("SEARCH_ARPA_REWRITE_FIXTURE_CONTAINER")
    fixture_root_value = os.environ.get("SEARCH_ARPA_REWRITE_FIXTURE_ROOT")
    if not fixture_url or not container_name or not fixture_root_value:
        pytest.skip("real rewritten-media fixture variables are not configured")

    parsed_url = urlsplit(fixture_url)
    if (
        parsed_url.scheme != "http"
        or parsed_url.hostname != "127.0.0.1"
        or parsed_url.port != 14154
        or parsed_url.path
        or parsed_url.query
        or parsed_url.fragment
        or parsed_url.username
        or parsed_url.password
    ):
        pytest.fail("rewrite fixture URL must be the dedicated 127.0.0.1:14154 origin")

    fixture_root = Path(fixture_root_value).resolve(strict=True)
    if not (fixture_root / ".search-arpa-fixture-marker").is_file():
        pytest.fail("rewrite fixture is missing its synthetic marker")
    target = fixture_root / "corpus" / "synthetic-note.txt"
    if (
        target.is_symlink()
        or not target.is_file()
        or target.read_bytes() != TARGET_CONTENT
    ):
        pytest.fail("rewrite fixture target does not match the synthetic file")
    return fixture_url.rstrip("/"), container_name, fixture_root


def _verify_container(container_name: str, fixture_root: Path) -> None:
    inspected = subprocess.run(
        ["docker", "inspect", container_name],
        check=True,
        capture_output=True,
        text=True,
    )
    data = json.loads(inspected.stdout)[0]
    if data["Image"] != PINNED_IMAGE.split("@", maxsplit=1)[1]:
        pytest.fail("rewrite fixture is not running the pinned sist2 image")
    if data["State"]["Status"] != "running":
        pytest.fail("rewrite fixture container is not running")
    mounts = data["Mounts"]
    if len(mounts) != 1:
        pytest.fail("rewrite fixture must have only its synthetic bind mount")
    mount = mounts[0]
    if (
        Path(mount["Source"]).resolve(strict=True) != fixture_root
        or mount["Destination"] != "/fixture"
        or mount["RW"] is not True
    ):
        pytest.fail("rewrite fixture mount does not match the isolated fixture root")
    if data["NetworkSettings"]["Ports"]["4090/tcp"] != [
        {"HostIp": "127.0.0.1", "HostPort": "14154"}
    ]:
        pytest.fail("rewrite fixture is not bound to the dedicated loopback port")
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
        pytest.fail("rewrite fixture HOME/XDG directories are not isolated")


def test_real_rewritten_media_is_not_followed_or_mapped(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    fixture_url, container_name, fixture_root = _configured_fixture()
    _verify_container(container_name, fixture_root)

    with httpx.Client(timeout=5, follow_redirects=False) as upstream:
        info_response = upstream.get(f"{fixture_url}/i")
    assert info_response.status_code == 200
    info = info_response.json()
    assert info["version"] == _expected_version()
    assert info["searchBackend"] == "sqlite"
    assert len(info["indices"]) == 1
    index = info["indices"][0]
    assert index["root"] == "/fixture/corpus/"
    assert index["rewriteUrl"] == EXPECTED_REWRITE_URL

    location_requests: list[str] = []

    class RewriteLocationHandler(BaseHTTPRequestHandler):
        def do_GET(self) -> None:
            location_requests.append(self.path)
            self.send_response(200)
            self.end_headers()
            self.wfile.write(b"synthetic redirect listener")

        def log_message(self, _format: str, *_args: Any) -> None:
            return

    app_home = tmp_path / "home"
    app_state = tmp_path / "state"
    app_xdg_data = tmp_path / "xdg-data"
    for directory in (app_home, app_state, app_xdg_data):
        directory.mkdir(mode=0o700)
    (tmp_path / ".search-arpa-rewrite-app-fixture").touch()

    app_config = AppConfig(
        server=ServerConfig(port=18766, allowed_origins=[APP_ORIGIN]),
        sist2=Sist2Config(
            base_url=fixture_url,
            allowed_origins=[fixture_url],
            backend="sqlite",
            supported_versions=[_expected_version()],
        ),
        filesystem=FilesystemConfig(
            index_mappings=[
                IndexPathMapping(
                    index_id=int(index["id"]),
                    upstream_root="/fixture/corpus/",
                    host_root=fixture_root / "corpus",
                    allow_trash=True,
                )
            ]
        ),
    )
    monkeypatch.setattr("search_arpa.main.TRASH_MUTATIONS_VERIFIED", True)
    app = create_app(
        app_config,
        bootstrap_secret=BOOTSTRAP_SECRET,
        journal_path=app_state / "operations.sqlite3",
        trash_environment={
            "HOME": str(app_home),
            "XDG_DATA_HOME": str(app_xdg_data),
        },
    )

    redirect_server = ThreadingHTTPServer(("127.0.0.1", 14155), RewriteLocationHandler)
    redirect_thread = Thread(target=redirect_server.serve_forever, daemon=True)
    redirect_thread.start()

    try:

        async def scenario() -> None:
            origin = {"Origin": APP_ORIGIN}
            async with (
                app.router.lifespan_context(app),
                httpx.AsyncClient(
                    transport=httpx.ASGITransport(app=app),
                    base_url=APP_ORIGIN,
                ) as client,
            ):
                login = await client.post(
                    "/api/login",
                    json={"secret": BOOTSTRAP_SECRET.decode("utf-8")},
                    headers=origin,
                )
                assert login.status_code == 200
                csrf = (await client.get("/api/session")).json()["csrf_token"]
                mutation_headers = {**origin, "X-CSRF-Token": csrf}

                capabilities = await client.get("/api/capabilities")
                assert capabilities.status_code == 200
                assert capabilities.json()["compatible"] is True
                assert capabilities.json()["features"]["trash"] is False

                search = await client.post(
                    "/api/search",
                    json={"query": "synthetic"},
                    headers=mutation_headers,
                )
                assert search.status_code == 200
                results = search.json()["items"]
                assert len(results) == 1
                assert results[0]["name"] == "synthetic-note.txt"

                preview = await client.get(f"/api/files/{results[0]['ref']}/preview")
                assert preview.status_code == 502
                assert preview.json()["code"] == "upstream_unavailable"

        asyncio.run(scenario())
        assert location_requests == []
        assert (fixture_root / "corpus" / "synthetic-note.txt").read_bytes() == (
            TARGET_CONTENT
        )
        assert not (app_xdg_data / "Trash").exists()
    finally:
        redirect_server.shutdown()
        redirect_thread.join(timeout=5)
        redirect_server.server_close()
