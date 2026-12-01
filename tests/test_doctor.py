from __future__ import annotations

import asyncio
from pathlib import Path

import httpx

from search_arpa.config import (
    AppConfig,
    FilesystemConfig,
    IndexPathMapping,
    Sist2Config,
)
from search_arpa.doctor import diagnose


def app_config(host_root: str, *, allow_trash: bool = True) -> AppConfig:
    return AppConfig(
        sist2=Sist2Config(
            base_url="http://127.0.0.1:14091",
            allowed_origins=["http://127.0.0.1:14091"],
            backend="sqlite",
        ),
        filesystem=FilesystemConfig(
            index_mappings=[
                IndexPathMapping(
                    index_id=1234,
                    upstream_root="/fixture/corpus/",
                    host_root=host_root,
                    allow_trash=allow_trash,
                )
            ]
        ),
    )


def test_doctor_checks_only_upstream_metadata_and_local_configuration(
    tmp_path: Path,
) -> None:
    root = tmp_path
    requests: list[str] = []

    def respond(request: httpx.Request) -> httpx.Response:
        requests.append(request.url.path)
        return httpx.Response(
            200,
            json={
                "version": "4.1.2",
                "searchBackend": "sqlite",
                "indices": [{"id": 1234, "root": "/fixture/corpus/"}],
                "models": [],
            },
        )

    checks = asyncio.run(
        diagnose(
            app_config(str(root)),
            transport=httpx.MockTransport(respond),
        )
    )

    assert {check.name: check.status for check in checks}["sist2"] == "ok"
    assert {check.name: check.status for check in checks}["mapping 1234"] == "ok"
    assert {check.name: check.status for check in checks}["visual search"] == "warning"
    assert {check.name: check.status for check in checks}["Trash"] == "ok"
    assert {check.name: check.detail for check in checks}["Trash"] == (
        "local GIO available for a verified mapping"
    )
    assert requests == ["/i"]


def test_doctor_reports_incompatible_upstream_without_mutating_it() -> None:
    requests: list[str] = []

    def respond(request: httpx.Request) -> httpx.Response:
        requests.append(request.url.path)
        return httpx.Response(
            200,
            json={"version": "9.9.9", "searchBackend": "elasticsearch", "indices": []},
        )

    checks = asyncio.run(
        diagnose(
            app_config("/not-read-or-mutated"),
            transport=httpx.MockTransport(respond),
        )
    )

    assert {check.name: check.status for check in checks}["sist2"] == "error"
    assert {check.name: check.status for check in checks}["Trash"] == "warning"
    assert requests == ["/i"]


def test_doctor_keeps_trash_warning_for_read_only_mapping(tmp_path: Path) -> None:
    transport = httpx.MockTransport(
        lambda _: httpx.Response(
            200,
            json={
                "version": "4.1.2",
                "searchBackend": "sqlite",
                "indices": [{"id": 1234, "root": "/fixture/corpus/"}],
                "models": [],
            },
        )
    )
    checks = asyncio.run(
        diagnose(
            app_config(str(tmp_path), allow_trash=False),
            transport=transport,
        )
    )

    assert {check.name: check.status for check in checks}["mapping 1234"] == "ok"
    assert {check.name: check.status for check in checks}["Trash"] == "warning"
