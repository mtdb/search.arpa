"""Two-stage desktop Trash and operation-status routes."""

from __future__ import annotations

import asyncio
import shutil
import time
from dataclasses import asdict
from typing import Any

from fastapi import FastAPI, HTTPException, Request

from search_arpa.api.context import ApiContext
from search_arpa.journal import (
    IntentConsumed,
    IntentExpired,
    IntentUnavailable,
    JournalError,
    JournalItem,
    TrashJournal,
)
from search_arpa.providers.sist2 import UpstreamError
from search_arpa.schemas import TrashCommitRequest, TrashPrepareRequest
from search_arpa.trash import (
    DesktopTrashError,
    FileIdentity,
    UnsafeTargetError,
    map_regular_file,
    same_identity,
    send_to_desktop_trash_async,
)


class TrashRoutes:
    def __init__(self, context: ApiContext) -> None:
        self.context = context

    def register(self, app: FastAPI) -> None:
        app.add_api_route("/api/trash/prepare", self.prepare, methods=["POST"])
        app.add_api_route("/api/trash/commit", self.commit, methods=["POST"])
        app.add_api_route(
            "/api/operations/{operation_id}", self.operation_status, methods=["GET"]
        )

    async def prepare(
        self, request: Request, data: TrashPrepareRequest
    ) -> dict[str, Any]:
        self.context.check_origin(request)
        session_id = self.context.require_session(request)
        info = await self.context.compatible_info()
        self._require_trash_enabled()
        review, journal_items = await self._build_review(data.refs, session_id, info)
        return self._prepare_response(session_id, review, journal_items)

    def _require_trash_enabled(self) -> None:
        if not self.context.trash_mutations_verified:
            raise HTTPException(status_code=503, detail="Trash is not configured")
        if self.context.journal is None or shutil.which("gio") is None:
            raise HTTPException(status_code=503, detail="Trash is not configured")

    async def _build_review(
        self, refs: list[str], session_id: str, info: dict[str, Any]
    ) -> tuple[list[dict[str, Any]], list[JournalItem]]:
        review: list[dict[str, Any]] = []
        journal_items: list[JournalItem] = []
        seen_files: set[tuple[int, int]] = set()
        for ref in refs:
            row, journal_item, identity_key = await self._review_one(
                ref, session_id, info, seen_files
            )
            review.append(row)
            if journal_item is not None and identity_key is not None:
                seen_files.add(identity_key)
                journal_items.append(journal_item)
        return review, journal_items

    async def _review_one(
        self,
        ref: str,
        session_id: str,
        info: dict[str, Any],
        seen_files: set[tuple[int, int]],
    ) -> tuple[dict[str, Any], JournalItem | None, tuple[int, int] | None]:
        sid, index_id, member, name, extension, path, _, size = (
            self.context.validated_ref(ref, session_id)
        )
        filename = _filename(name, extension)
        display_path = _display_path(path, filename)
        row = _review_row(ref, index_id, filename, display_path, size)
        if member:
            row["reason"] = "archive members cannot be sent to Trash"
            return row, None, None
        mapping = self.context.mapped_index(info, index_id)
        if mapping is None:
            row["reason"] = "this index has no verified writable path mapping"
            return row, None, None
        try:
            await self.context.validate_document(sid, name, extension, path)
            target = map_regular_file(
                mapping,
                relative_directory=path,
                name=name,
                extension=extension,
            )
        except HTTPException as error:
            row["reason"] = str(error.detail)
            return row, None, None
        except UnsafeTargetError as error:
            row["reason"] = str(error)
            return row, None, None
        if size is None or target.identity.size != size:
            row["reason"] = "file size differs from the indexed record"
            return row, None, None
        file_key = (target.identity.device, target.identity.inode)
        if file_key in seen_files:
            row["reason"] = "this filesystem entry is already selected"
            return row, None, None
        row.update(
            eligible=True,
            local_path=str(target.path),
            size_bytes=target.identity.size,
        )
        return (
            row,
            self._journal_item(ref, index_id, sid, filename, display_path, target),
            file_key,
        )

    @staticmethod
    def _journal_item(
        ref: str,
        index_id: int,
        sid: str,
        filename: str,
        display_path: str,
        target: Any,
    ) -> JournalItem:
        identity = asdict(target.identity)
        return JournalItem(
            index_id=index_id,
            relative_path=target.relative_path,
            identity=identity,
            item={
                "sid": sid,
                "ref": ref,
                "index_id": index_id,
                "relative_path": target.relative_path,
                "identity": identity,
                "name": filename,
                "display_path": display_path,
                "local_path": str(target.path),
                "size_bytes": target.identity.size,
            },
        )

    def _prepare_response(
        self,
        session_id: str,
        review: list[dict[str, Any]],
        journal_items: list[JournalItem],
    ) -> dict[str, Any]:
        journal = self.context.journal
        intent_id = None
        expires_at = None
        if journal_items and journal is not None:
            intent_id = journal.create_intent(session_id, journal_items)
            expires_at = int(time.time()) + 120
        return {
            "intent_id": intent_id,
            "expires_at": expires_at,
            "eligible_count": len(journal_items),
            "eligible_bytes": sum(item.item["size_bytes"] for item in journal_items),
            "items": review,
        }

    async def commit(
        self, request: Request, data: TrashCommitRequest
    ) -> dict[str, Any]:
        self.context.check_origin(request)
        session_id = self.context.require_session(request)
        await self.context.compatible_info()
        self._require_trash_enabled()
        journal = self._journal()
        batch = _begin_commit(journal, data, session_id)
        if batch.status == "committing":
            self._start_operation(data.intent_id, session_id)
        return _batch_response(batch)

    def _start_operation(self, intent_id: str, session_id: str) -> None:
        tasks = self.context.operation_tasks
        if intent_id in tasks:
            return
        task = asyncio.create_task(self._execute_operation(intent_id, session_id))
        tasks[intent_id] = task
        task.add_done_callback(lambda done: self._clear_task(intent_id, done))

    def _clear_task(self, intent_id: str, task: asyncio.Task[None]) -> None:
        self.context.operation_tasks.pop(intent_id, None)
        if not task.cancelled():
            task.exception()

    async def _execute_operation(self, intent_id: str, session_id: str) -> None:
        journal = self.context.journal
        if journal is None:
            return
        async with self.context.operation_lock:
            batch = journal.get_batch(intent_id, session_id)
            info = await self.context.compatible_info()
            for ordinal, item in enumerate(batch.items):
                if item.get("outcome") == "pending":
                    await self._process_item(intent_id, ordinal, item, session_id, info)
            journal.finish(intent_id)

    async def _process_item(
        self,
        intent_id: str,
        ordinal: int,
        item: dict[str, Any],
        session_id: str,
        info: dict[str, Any],
    ) -> None:
        journal = self._journal()
        try:
            await self._trash_one(intent_id, ordinal, item, session_id, info)
        except HTTPException as error:
            journal.record_outcome(intent_id, ordinal, "refused", str(error.detail))
        except UnsafeTargetError as error:
            journal.record_outcome(intent_id, ordinal, "refused", str(error))
        except DesktopTrashError as error:
            outcome = "unknown" if error.uncertain else "failed"
            journal.record_outcome(intent_id, ordinal, outcome, str(error))
        except UpstreamError:
            journal.record_outcome(
                intent_id,
                ordinal,
                "failed",
                "the upstream record could not be revalidated",
            )

    async def _trash_one(
        self,
        intent_id: str,
        ordinal: int,
        item: dict[str, Any],
        session_id: str,
        info: dict[str, Any],
    ) -> None:
        journal = self._journal()
        ref = str(item["ref"])
        sid, index_id, member, name, extension, path, _, size = (
            self.context.validated_ref(ref, session_id)
        )
        if member:
            journal.record_outcome(
                intent_id, ordinal, "refused", "archive members cannot be sent to Trash"
            )
            return
        mapping = self.context.mapped_index(info, index_id)
        if mapping is None:
            journal.record_outcome(
                intent_id, ordinal, "refused", "the configured path mapping changed"
            )
            return
        await self.context.validate_document(sid, name, extension, path)
        target = map_regular_file(
            mapping, relative_directory=path, name=name, extension=extension
        )
        self._check_identity(item, target.identity, size)
        journal.mark_processing(intent_id, ordinal)
        await send_to_desktop_trash_async(
            target, environment=self.context.trash_environment
        )
        journal.record_outcome(intent_id, ordinal, "trashed")

    @staticmethod
    def _check_identity(
        item: dict[str, Any], actual: FileIdentity, indexed_size: int | None
    ) -> None:
        expected = FileIdentity(**item["identity"])
        if not same_identity(expected, actual) or indexed_size != expected.size:
            raise HTTPException(
                status_code=409, detail="the selected file changed; review it again"
            )

    async def operation_status(
        self, operation_id: str, request: Request
    ) -> dict[str, Any]:
        session_id = self.context.require_session(request, csrf=False)
        journal = self.context.journal
        if journal is None or len(operation_id) != 32:
            raise HTTPException(status_code=404, detail="operation not found")
        try:
            batch = journal.get_batch(operation_id, session_id)
        except IntentUnavailable as error:
            raise HTTPException(
                status_code=404, detail="operation not found"
            ) from error
        return _batch_response(batch)

    def _journal(self) -> TrashJournal:
        journal = self.context.journal
        if journal is None:
            raise HTTPException(status_code=503, detail="Trash is not configured")
        return journal


def _begin_commit(
    journal: TrashJournal, data: TrashCommitRequest, session_id: str
) -> Any:
    try:
        return journal.begin_commit(data.intent_id, session_id, data.idempotency_key)
    except IntentExpired as error:
        raise HTTPException(status_code=410, detail=str(error)) from error
    except IntentUnavailable as error:
        raise HTTPException(status_code=404, detail=str(error)) from error
    except IntentConsumed as error:
        raise HTTPException(status_code=409, detail=str(error)) from error
    except JournalError as error:
        raise HTTPException(
            status_code=409, detail="operation could not start"
        ) from error


def _batch_response(batch: Any) -> dict[str, Any]:
    return {
        "operation_id": batch.id,
        "status": batch.status,
        "expires_at": batch.expires_at,
        "items": [_operation_item(item) for item in batch.items],
    }


def _operation_item(item: dict[str, Any]) -> dict[str, Any]:
    return {
        "ref": item.get("ref"),
        "name": item.get("name"),
        "display_path": item.get("display_path"),
        "local_path": item.get("local_path"),
        "size_bytes": item.get("size_bytes"),
        "outcome": item.get("outcome"),
        "reason": item.get("reason"),
    }


def _review_row(
    ref: str, index_id: int, filename: str, display_path: str, size: int | None
) -> dict[str, Any]:
    return {
        "ref": ref,
        "index_id": str(index_id),
        "name": filename,
        "display_path": display_path,
        "size_bytes": size,
        "eligible": False,
        "reason": None,
    }


def _filename(name: str, extension: str) -> str:
    return f"{name}.{extension}" if extension else name


def _display_path(directory: str, filename: str) -> str:
    return f"{directory.rstrip('/')}/{filename}" if directory else filename
