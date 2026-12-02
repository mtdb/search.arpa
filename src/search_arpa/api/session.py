"""Authentication, capability, and index-maintenance API routes."""

from __future__ import annotations

import asyncio
import contextlib
import os
import secrets
import signal
import subprocess
import time
from collections import defaultdict
from typing import Any

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse

from search_arpa.api.context import ApiContext, valid_sist2_sid
from search_arpa.providers.sist2 import is_compatible
from search_arpa.schemas import LoginRequest, SearchFilters


class SessionRoutes:
    def __init__(self, context: ApiContext) -> None:
        self.context = context

    def register(self, app: FastAPI) -> None:
        app.add_api_route("/api/health", self.health, methods=["GET"])
        app.add_api_route("/api/session", self.session, methods=["GET"])
        app.add_api_route("/api/login", self.login, methods=["POST"])
        app.add_api_route("/api/logout", self.logout, methods=["POST"])
        app.add_api_route("/api/capabilities", self.capabilities, methods=["GET"])
        app.add_api_route("/api/clip/model", self.clip_model, methods=["GET"])
        app.add_api_route("/api/clip/tokenizer", self.clip_tokenizer, methods=["GET"])
        app.add_api_route("/api/index/status", self.index_status, methods=["GET"])
        app.add_api_route("/api/reconcile", self.reconcile, methods=["POST"])
        app.add_api_route("/api/refresh", self.refresh, methods=["POST"])
        app.add_api_route("/api/facets", self.facets, methods=["POST"])

    @staticmethod
    async def health() -> dict[str, str]:
        return {"status": "ok"}

    @staticmethod
    async def session(request: Request) -> dict[str, Any]:
        authenticated = request.session.get("authenticated") is True
        return {
            "authenticated": authenticated,
            "csrf_token": request.session.get("csrf") if authenticated else None,
        }

    async def login(self, request: Request, data: LoginRequest) -> dict[str, bool]:
        self.context.check_origin(request)
        client_host = request.client.host if request.client else "unknown"
        recent = self.context.attempts[client_host]
        self._prune_attempts(recent, time.monotonic())
        if len(recent) >= 5:
            raise HTTPException(status_code=429, detail="too many sign-in attempts")
        self._check_secret(data.secret, recent)
        request.session.clear()
        request.session.update(
            authenticated=True,
            session_id=secrets.token_urlsafe(24),
            csrf=secrets.token_urlsafe(32),
        )
        return {"authenticated": True}

    @staticmethod
    def _prune_attempts(recent: Any, now: float) -> None:
        while recent and recent[0] < now - 60:
            recent.popleft()

    def _check_secret(self, supplied: str, recent: Any) -> None:
        if secrets.compare_digest(supplied.encode(), self.context.secret):
            return
        recent.append(time.monotonic())
        raise HTTPException(status_code=401, detail="incorrect sign-in secret")

    async def logout(self, request: Request) -> dict[str, bool]:
        self.context.check_origin(request)
        self.context.require_session(request)
        request.session.clear()
        return {"authenticated": False}

    async def capabilities(self, request: Request) -> dict[str, Any]:
        self.context.require_session(request, csrf=False)
        info = await self.context.provider.info()
        compatible = is_compatible(info, self.context.config.sist2)
        indices = _index_list(info)
        models = _model_list(indices)
        return {
            "upstream_reachable": True,
            "compatible": compatible,
            "version": info.get("version"),
            "backend": info.get("searchBackend"),
            "indices": [
                {"id": item.get("id"), "name": item.get("name")}
                for item in indices
                if isinstance(item, dict)
            ],
            "models": models,
            "features": {
                "lexical_search": compatible,
                "thumbnail_preview": compatible,
                "text_preview": compatible,
                "visual_search": self._clip_available(models),
                "trash": self._trash_available(info, indices),
                "reconcile": self.context.journal is not None,
                "refresh": self._refresh_available(),
                "reason": None
                if compatible
                else (
                    "only the tested sist2 versions "
                    f"{', '.join(self.context.config.sist2.supported_versions)} "
                    "with SQLite are enabled"
                ),
            },
        }

    def _clip_available(self, models: list[dict[str, Any]]) -> bool:
        config = self.context.config.clip
        return (
            any(item.get("id") == 1 and item.get("size") == 512 for item in models)
            and config.model_path is not None
            and config.tokenizer_path is not None
            and config.model_path.is_file()
            and config.tokenizer_path.is_file()
        )

    async def clip_model(self, request: Request) -> FileResponse:
        self.context.require_session(request, csrf=False)
        path = self.context.config.clip.model_path
        if path is None or not path.is_file():
            raise HTTPException(
                status_code=404, detail="local CLIP model is unavailable"
            )
        return FileResponse(path, media_type="application/octet-stream")

    async def clip_tokenizer(self, request: Request) -> FileResponse:
        self.context.require_session(request, csrf=False)
        path = self.context.config.clip.tokenizer_path
        if path is None or not path.is_file():
            raise HTTPException(
                status_code=404, detail="local CLIP tokenizer is unavailable"
            )
        return FileResponse(path, media_type="application/json")

    def _trash_available(self, info: dict[str, Any], indices: list[Any]) -> bool:
        if not self.context.trash_mutations_verified or os.getuid() == 0:
            return False
        import shutil

        if shutil.which("gio") is None:
            return False
        return any(self._index_has_mapping(info, item) for item in indices)

    def _index_has_mapping(self, info: dict[str, Any], item: Any) -> bool:
        if not isinstance(item, dict) or not isinstance(item.get("id"), int):
            return False
        return self.context.mapped_index(info, item["id"]) is not None

    def _refresh_available(self) -> bool:
        return bool(self.context.config.refresh.command) and os.getuid() != 0

    async def index_status(self, request: Request) -> dict[str, int | bool]:
        self.context.require_session(request, csrf=False)
        journal = self.context.journal
        return {
            "pending_reconciliation": journal.stale_count() if journal else 0,
            "refresh_available": self._refresh_available(),
        }

    async def reconcile(self, request: Request) -> dict[str, int]:
        self.context.check_origin(request)
        self.context.require_session(request)
        await self.context.compatible_info()
        journal = self.context.journal
        if journal is None:
            return {"checked": 0, "reconciled": 0, "pending": 0}
        return await self._reconcile_records(journal.stale_records(limit=200), journal)

    async def _reconcile_records(
        self, records: list[dict[str, Any]], journal: Any
    ) -> dict[str, int]:
        by_sid = _group_records_by_sid(records)
        checked = 0
        reconciled = 0
        for sid, matching in by_sid.items():
            exists = await self.context.provider.document_exists(sid)
            checked += 1
            if exists:
                continue
            reconciled += self._mark_records_reconciled(matching, journal)
        return {
            "checked": checked,
            "reconciled": reconciled,
            "pending": journal.stale_count(),
        }

    @staticmethod
    def _mark_records_reconciled(records: list[dict[str, Any]], journal: Any) -> int:
        for record in records:
            journal.mark_reconciled(str(record["batch_id"]), int(record["ordinal"]))
        return len(records)

    async def refresh(self, request: Request) -> dict[str, str]:
        self.context.check_origin(request)
        self.context.require_session(request)
        command = self.context.config.refresh.command
        if not command:
            raise HTTPException(status_code=503, detail="refresh is not configured")
        if os.getuid() == 0:
            raise HTTPException(
                status_code=503,
                detail="refresh requires the unprivileged app user",
            )
        await self.context.compatible_info()
        async with self.context.refresh_lock:
            await self._run_refresh_command(command)
            await self._verify_refresh_result()
        return {"status": "completed"}

    async def _run_refresh_command(self, command: list[str]) -> None:
        try:
            process = subprocess.Popen(
                command,
                cwd=self.context.config.refresh.working_directory,
                stdin=subprocess.DEVNULL,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
                start_new_session=True,
            )
        except OSError as error:
            raise HTTPException(
                status_code=503,
                detail="the configured refresh command could not start",
            ) from error
        await self._wait_refresh(process)

    async def _wait_refresh(self, process: subprocess.Popen[bytes]) -> None:
        deadline = time.monotonic() + self.context.config.refresh.timeout_seconds
        try:
            while process.poll() is None:
                if time.monotonic() >= deadline:
                    _kill_process_group(process.pid)
                    process.wait()
                    raise HTTPException(
                        status_code=504,
                        detail="the configured refresh command timed out",
                    )
                await asyncio.sleep(0.1)
        except asyncio.CancelledError:
            _kill_process_group(process.pid)
            process.wait()
            raise
        if process.returncode != 0:
            raise HTTPException(
                status_code=502,
                detail="the configured refresh command failed",
            )

    async def _verify_refresh_result(self) -> None:
        info = await self.context.provider.info()
        if not is_compatible(info, self.context.config.sist2):
            raise HTTPException(
                status_code=503,
                detail="sist2 is unavailable or incompatible after refresh",
            )

    async def facets(self, request: Request, _: SearchFilters) -> dict[str, Any]:
        self.context.check_origin(request)
        self.context.require_session(request)
        await self.context.compatible_info()
        mime_types, tags = await asyncio.gather(
            self.context.provider.mime_types(), self.context.provider.tags()
        )
        return {
            "mime_types": _facet_rows(mime_types, "mime"),
            "tags": _facet_rows(tags, "tag"),
        }


def _index_list(info: dict[str, Any]) -> list[Any]:
    indices = info.get("indices")
    return indices if isinstance(indices, list) else []


def _model_list(indices: list[Any]) -> list[dict[str, Any]]:
    """Expose safe model metadata from the pinned upstream `/i` contract.

    sist2's browser client discovers models from each index's `models` array;
    it de-duplicates by integer `id` and uses `name`, `url`, and optional
    `size`. Keep URLs server-side and report only whether a text encoder URL is
    registered. Registration alone is not enough to enable inference.
    """
    models: list[dict[str, Any]] = []
    seen_ids: set[int] = set()
    for index in indices:
        for candidate in _index_models(index):
            model = _model_record(candidate)
            if model is None:
                continue
            model_id = model["id"]
            if model_id in seen_ids:
                continue
            seen_ids.add(model_id)
            models.append(model)
    return models


def _index_models(index: Any) -> list[Any]:
    if not isinstance(index, dict):
        return []
    models = index.get("models")
    return models if isinstance(models, list) else []


def _model_record(candidate: Any) -> dict[str, Any] | None:
    if not isinstance(candidate, dict):
        return None
    model_id = candidate.get("id")
    if not isinstance(model_id, int) or isinstance(model_id, bool) or model_id < 0:
        return None
    name = candidate.get("name")
    if not isinstance(name, str) or not name.strip():
        return None
    model_url = candidate.get("url")
    size = candidate.get("size")
    return {
        "id": model_id,
        "name": name,
        "text_encoder_registered": isinstance(model_url, str)
        and bool(model_url.strip()),
        "size": _positive_integer(size),
    }


def _positive_integer(value: Any) -> int | None:
    if not isinstance(value, int) or isinstance(value, bool) or value <= 0:
        return None
    return value


def _group_records_by_sid(
    records: list[dict[str, Any]],
) -> dict[str, list[dict[str, Any]]]:
    by_sid: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for record in records:
        sid = record.get("sid")
        if isinstance(sid, str) and valid_sist2_sid(sid):
            by_sid[sid].append(record)
    return by_sid


def _facet_rows(items: list[dict[str, Any]], key: str) -> list[dict[str, Any]]:
    return [
        {
            "mime_type" if key == "mime" else "tag": item.get(key),
            "count": item.get("count"),
        }
        for item in items
        if isinstance(item.get(key), str) and isinstance(item.get("count"), int)
    ]


def _kill_process_group(pid: int) -> None:
    with contextlib.suppress(ProcessLookupError):
        os.killpg(pid, signal.SIGKILL)
