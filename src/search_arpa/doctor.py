"""Read-only checks for a configured local search.arpa installation."""

from __future__ import annotations

import os
import shutil
import stat
from dataclasses import dataclass
from pathlib import Path
from typing import Literal

import httpx

from search_arpa.config import AppConfig
from search_arpa.providers.sist2 import Sist2Provider, UpstreamError, is_compatible
from search_arpa.safety import TRASH_MUTATIONS_VERIFIED


@dataclass(frozen=True)
class DoctorCheck:
    name: str
    status: Literal["ok", "warning", "error"]
    detail: str


async def diagnose(
    config: AppConfig,
    *,
    transport: httpx.AsyncBaseTransport | None = None,
) -> list[DoctorCheck]:
    provider = Sist2Provider(config.sist2, transport=transport)
    checks = _initial_checks(config)
    try:
        info = await provider.info()
    except UpstreamError as error:
        return checks + _unavailable_upstream_checks(str(error))
    finally:
        await provider.close()

    compatible = is_compatible(info, config.sist2)
    indices = _indices(info)
    checks.extend(_service_checks(info, compatible, indices))
    valid_mappings = _mapping_checks(config, indices, checks)
    checks.append(_visual_check(info))
    checks.append(_trash_check(compatible, valid_mappings))
    return checks


def _initial_checks(config: AppConfig) -> list[DoctorCheck]:
    checks = [DoctorCheck("configuration", "ok", "configuration parsed")]
    configured = bool(config.refresh.command)
    unprivileged = os.getuid() != 0
    refresh_ready = configured and unprivileged
    detail = "fixed operator command configured"
    if not configured:
        detail = "manual refresh command not configured"
    elif not unprivileged:
        detail = "disabled for root; run search.arpa as an unprivileged user"
    checks.append(DoctorCheck("refresh", "ok" if refresh_ready else "warning", detail))
    return checks


def _unavailable_upstream_checks(reason: str) -> list[DoctorCheck]:
    return [
        DoctorCheck("sist2", "error", reason),
        DoctorCheck(
            "visual search", "warning", "disabled; upstream metadata unavailable"
        ),
        DoctorCheck("Trash", "warning", "not checked; upstream metadata unavailable"),
    ]


def _indices(info: dict[str, object]) -> list[object]:
    value = info.get("indices")
    return value if isinstance(value, list) else []


def _service_checks(
    info: dict[str, object], compatible: bool, indices: list[object]
) -> list[DoctorCheck]:
    version = info.get("version", "unknown")
    backend = info.get("searchBackend", "unknown")
    return [
        DoctorCheck(
            "sist2",
            "ok" if compatible else "error",
            f"version={version} backend={backend}",
        ),
        DoctorCheck(
            "indices",
            "ok" if indices else "warning",
            f"{len(indices)} index(es) reported",
        ),
    ]


def _mapping_checks(
    config: AppConfig, indices: list[object], checks: list[DoctorCheck]
) -> int:
    index_by_id = {
        item["id"]: item
        for item in indices
        if isinstance(item, dict) and isinstance(item.get("id"), int)
    }
    valid_trash_mappings = 0
    for mapping in config.filesystem.index_mappings:
        index = index_by_id.get(mapping.index_id)
        valid = _mapping_matches(index, mapping.upstream_root)
        valid = valid and _trusted_directory(mapping.host_root)
        if valid and mapping.allow_trash:
            valid_trash_mappings += 1
        checks.append(_mapping_result(mapping.index_id, valid))
    return valid_trash_mappings


def _mapping_matches(index: object, expected_root: str) -> bool:
    if not isinstance(index, dict):
        return False
    root = index.get("root")
    return isinstance(root, str) and root.rstrip("/") + "/" == expected_root


def _mapping_result(index_id: int, valid: bool) -> DoctorCheck:
    return DoctorCheck(
        f"mapping {index_id}",
        "ok" if valid else "error",
        "upstream root and trusted host directory match"
        if valid
        else "index root or host directory does not match safely",
    )


def _visual_check(info: dict[str, object]) -> DoctorCheck:
    models = info.get("models")
    model_count = len(models) if isinstance(models, list) else 0
    return DoctorCheck(
        "visual search",
        "warning",
        f"disabled; {model_count} upstream model(s), but local inference "
        "is not verified",
    )


def _trash_check(compatible: bool, valid_mappings: int) -> DoctorCheck:
    trash_ready = _trash_requirements_met(compatible, valid_mappings)
    detail = "local GIO available for a verified mapping"
    if not trash_ready:
        detail = (
            "disabled pending the full M3 acceptance gate; also requires a "
            "compatible index, trusted mapping, an unprivileged user, and GIO"
        )
    return DoctorCheck("Trash", "ok" if trash_ready else "warning", detail)


def _trash_requirements_met(compatible: bool, valid_mappings: int) -> bool:
    if not TRASH_MUTATIONS_VERIFIED or not compatible:
        return False
    if os.getuid() == 0 or shutil.which("gio") is None:
        return False
    return valid_mappings > 0


def _trusted_directory(path: Path) -> bool:
    try:
        metadata = path.lstat()
        if path.resolve(strict=True) != path:
            return False
    except OSError:
        return False
    return (
        stat.S_ISDIR(metadata.st_mode)
        and metadata.st_uid == os.getuid()
        and not metadata.st_mode & (stat.S_IWGRP | stat.S_IWOTH)
    )
