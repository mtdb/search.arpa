"""Durable, single-writer journal for filesystem operation intents."""

from __future__ import annotations

import hashlib
import json
import os
import sqlite3
import time
import uuid
from contextlib import closing
from dataclasses import dataclass
from pathlib import Path
from typing import Any


class JournalError(RuntimeError):
    """A journal operation could not safely be completed."""


class IntentExpired(JournalError):
    """The user must review a new intent because this one expired."""


class IntentUnavailable(JournalError):
    """The intent does not belong to this session or no longer exists."""


class IntentConsumed(JournalError):
    """The intent was already consumed by a previous commit attempt."""


@dataclass(frozen=True)
class JournalItem:
    index_id: int
    relative_path: str
    identity: dict[str, int]
    item: dict[str, Any]


@dataclass(frozen=True)
class JournalBatch:
    id: str
    status: str
    expires_at: int
    idempotency_key: str | None
    items: list[dict[str, Any]]


class TrashJournal:
    """SQLite journal stored with owner-only permissions in app state."""

    def __init__(self, path: Path) -> None:
        self.path = path
        self._secure_parent()
        if path.is_symlink():
            raise JournalError("journal database must not be a symlink")
        if path.exists():
            metadata = path.stat()
            if metadata.st_uid != os.getuid() or metadata.st_mode & 0o077:
                raise JournalError("journal database permissions must be owner-only")
        with closing(self._connect()) as connection:
            connection.execute("PRAGMA journal_mode=DELETE")
            connection.execute("PRAGMA foreign_keys=ON")
            connection.executescript(
                """
                CREATE TABLE IF NOT EXISTS batches (
                    id TEXT PRIMARY KEY,
                    session_hash TEXT NOT NULL,
                    status TEXT NOT NULL CHECK (
                        status IN ('prepared', 'committing', 'completed', 'unknown')
                    ),
                    expires_at INTEGER NOT NULL,
                    idempotency_key TEXT,
                    created_at INTEGER NOT NULL,
                    UNIQUE (session_hash, idempotency_key)
                );
                CREATE TABLE IF NOT EXISTS items (
                    batch_id TEXT NOT NULL REFERENCES batches(id) ON DELETE CASCADE,
                    ordinal INTEGER NOT NULL,
                    index_id INTEGER NOT NULL,
                    relative_path TEXT NOT NULL,
                    identity_json TEXT NOT NULL,
                    item_json TEXT NOT NULL,
                    outcome TEXT NOT NULL CHECK (
                        outcome IN (
                            'pending', 'processing', 'trashed', 'refused',
                            'failed', 'missing', 'unknown'
                        )
                    ),
                    reason TEXT,
                    reconciled INTEGER NOT NULL DEFAULT 0 CHECK (
                        reconciled IN (0, 1)
                    ),
                    PRIMARY KEY (batch_id, ordinal)
                );
                CREATE INDEX IF NOT EXISTS items_identity
                    ON items(index_id, relative_path);
                """
            )
            columns = {row[1] for row in connection.execute("PRAGMA table_info(items)")}
            if "reconciled" not in columns:
                connection.execute(
                    "ALTER TABLE items ADD COLUMN reconciled INTEGER NOT NULL "
                    "DEFAULT 0 CHECK (reconciled IN (0, 1))"
                )
            connection.commit()
        path.chmod(0o600)

    def create_intent(
        self,
        session_id: str,
        items: list[JournalItem],
        *,
        ttl_seconds: int = 120,
        now: int | None = None,
    ) -> str:
        if not items or len(items) > 200:
            raise JournalError("an intent must contain between 1 and 200 items")
        intent_id = uuid.uuid4().hex
        session_hash = self._session_hash(session_id)
        created_at = int(time.time()) if now is None else now
        expires_at = created_at + ttl_seconds
        with closing(self._connect()) as connection:
            connection.execute("BEGIN IMMEDIATE")
            connection.execute(
                "INSERT INTO batches VALUES (?, ?, 'prepared', ?, NULL, ?)",
                (intent_id, session_hash, expires_at, created_at),
            )
            connection.executemany(
                """
                INSERT INTO items (
                    batch_id, ordinal, index_id, relative_path, identity_json,
                    item_json, outcome, reason
                ) VALUES (?, ?, ?, ?, ?, ?, 'pending', NULL)
                """,
                [
                    (
                        intent_id,
                        ordinal,
                        item.index_id,
                        item.relative_path,
                        json.dumps(
                            item.identity, sort_keys=True, separators=(",", ":")
                        ),
                        json.dumps(item.item, sort_keys=True, separators=(",", ":")),
                    )
                    for ordinal, item in enumerate(items)
                ],
            )
            connection.commit()
        return intent_id

    def begin_commit(
        self,
        intent_id: str,
        session_id: str,
        idempotency_key: str,
        *,
        now: int | None = None,
    ) -> JournalBatch:
        current_time = int(time.time()) if now is None else now
        session_hash = self._session_hash(session_id)
        with closing(self._connect()) as connection:
            connection.execute("BEGIN IMMEDIATE")
            row = connection.execute(
                "SELECT status, expires_at, idempotency_key FROM batches "
                "WHERE id = ? AND session_hash = ?",
                (intent_id, session_hash),
            ).fetchone()
            if row is None:
                connection.rollback()
                raise IntentUnavailable("operation intent is unavailable")
            status, expires_at, existing_key = row
            if existing_key is not None:
                if existing_key != idempotency_key:
                    connection.rollback()
                    raise IntentConsumed("operation intent was already used")
                connection.commit()
                return self.get_batch(intent_id, session_id)
            if status != "prepared":
                connection.rollback()
                raise IntentConsumed("operation intent was already used")
            if expires_at < current_time:
                connection.execute(
                    "UPDATE batches SET status = 'completed' WHERE id = ?",
                    (intent_id,),
                )
                connection.commit()
                raise IntentExpired("operation intent expired; review the files again")
            connection.execute(
                "UPDATE batches SET status = 'committing', idempotency_key = ? "
                "WHERE id = ?",
                (idempotency_key, intent_id),
            )
            connection.commit()
        return self.get_batch(intent_id, session_id)

    def mark_processing(self, intent_id: str, ordinal: int) -> None:
        with closing(self._connect()) as connection:
            connection.execute("BEGIN IMMEDIATE")
            cursor = connection.execute(
                "UPDATE items SET outcome = 'processing' "
                "WHERE batch_id = ? AND ordinal = ? AND outcome = 'pending'",
                (intent_id, ordinal),
            )
            if cursor.rowcount != 1:
                connection.rollback()
                raise JournalError("operation item is not pending")
            connection.commit()

    def record_outcome(
        self,
        intent_id: str,
        ordinal: int,
        outcome: str,
        reason: str | None = None,
    ) -> None:
        if outcome not in {"trashed", "refused", "failed", "missing", "unknown"}:
            raise JournalError("invalid operation outcome")
        prior_outcomes = (
            "('processing')"
            if outcome in {"trashed", "unknown"}
            else "('pending', 'processing')"
        )
        with closing(self._connect()) as connection:
            connection.execute("BEGIN IMMEDIATE")
            cursor = connection.execute(
                "UPDATE items SET outcome = ?, reason = ? "
                f"WHERE batch_id = ? AND ordinal = ? AND outcome IN {prior_outcomes}",
                (outcome, reason, intent_id, ordinal),
            )
            if cursor.rowcount != 1:
                connection.rollback()
                raise JournalError("operation item is not in progress")
            connection.commit()

    def finish(self, intent_id: str) -> str:
        with closing(self._connect()) as connection:
            connection.execute("BEGIN IMMEDIATE")
            items = connection.execute(
                "SELECT outcome FROM items WHERE batch_id = ?", (intent_id,)
            ).fetchall()
            if not items or any(row[0] in {"pending", "processing"} for row in items):
                connection.rollback()
                raise JournalError("operation still has unfinished items")
            status = (
                "unknown" if any(row[0] == "unknown" for row in items) else "completed"
            )
            connection.execute(
                "UPDATE batches SET status = ? WHERE id = ? AND status = 'committing'",
                (status, intent_id),
            )
            connection.commit()
        return status

    def recover_incomplete(self) -> int:
        """Never retry a call that may have crossed the filesystem boundary."""
        with closing(self._connect()) as connection:
            connection.execute("BEGIN IMMEDIATE")
            changed = connection.execute(
                "UPDATE items SET outcome = 'unknown', "
                "reason = 'interrupted operation' "
                "WHERE outcome = 'processing'"
            ).rowcount
            connection.execute(
                "UPDATE items SET outcome = 'failed', "
                "reason = 'not attempted before interruption' "
                "WHERE outcome = 'pending' AND batch_id IN "
                "(SELECT id FROM batches WHERE status = 'committing')"
            )
            connection.execute(
                "UPDATE batches SET status = CASE "
                "WHEN EXISTS (SELECT 1 FROM items WHERE items.batch_id = batches.id "
                "AND items.outcome = 'unknown') THEN 'unknown' ELSE 'completed' END "
                "WHERE status = 'committing'"
            )
            connection.commit()
        return int(changed)

    def get_batch(self, intent_id: str, session_id: str) -> JournalBatch:
        session_hash = self._session_hash(session_id)
        with closing(self._connect()) as connection:
            batch = connection.execute(
                "SELECT id, status, expires_at, idempotency_key FROM batches "
                "WHERE id = ? AND session_hash = ?",
                (intent_id, session_hash),
            ).fetchone()
            if batch is None:
                raise IntentUnavailable("operation intent is unavailable")
            rows = connection.execute(
                "SELECT item_json, outcome, reason FROM items "
                "WHERE batch_id = ? ORDER BY ordinal",
                (intent_id,),
            ).fetchall()
        items = []
        for item_json, outcome, reason in rows:
            item = json.loads(item_json)
            item["outcome"] = outcome
            item["reason"] = reason
            items.append(item)
        return JournalBatch(
            id=batch[0],
            status=batch[1],
            expires_at=batch[2],
            idempotency_key=batch[3],
            items=items,
        )

    def stale_paths(self) -> list[tuple[int, str, FileIdentityValue]]:
        with closing(self._connect()) as connection:
            rows = connection.execute(
                "SELECT index_id, relative_path, identity_json FROM items "
                "WHERE outcome IN ('trashed', 'unknown') AND reconciled = 0"
            ).fetchall()
        return [
            (index_id, relative_path, json.loads(identity_json))
            for index_id, relative_path, identity_json in rows
        ]

    def stale_records(self, *, limit: int = 200) -> list[dict[str, Any]]:
        if not 1 <= limit <= 200:
            raise JournalError("reconciliation limit must be between 1 and 200")
        with closing(self._connect()) as connection:
            rows = connection.execute(
                "SELECT batch_id, ordinal, index_id, relative_path, item_json "
                "FROM items WHERE outcome IN ('trashed', 'unknown') "
                "AND reconciled = 0 ORDER BY rowid LIMIT ?",
                (limit,),
            ).fetchall()
        return [
            {
                "batch_id": batch_id,
                "ordinal": ordinal,
                "index_id": index_id,
                "relative_path": relative_path,
                **json.loads(item_json),
            }
            for batch_id, ordinal, index_id, relative_path, item_json in rows
        ]

    def stale_count(self) -> int:
        with closing(self._connect()) as connection:
            count = connection.execute(
                "SELECT COUNT(*) FROM items WHERE outcome IN ('trashed', 'unknown') "
                "AND reconciled = 0"
            ).fetchone()[0]
        return int(count)

    def mark_reconciled(self, batch_id: str, ordinal: int) -> None:
        with closing(self._connect()) as connection:
            connection.execute("BEGIN IMMEDIATE")
            cursor = connection.execute(
                "UPDATE items SET reconciled = 1 WHERE batch_id = ? AND ordinal = ? "
                "AND outcome IN ('trashed', 'unknown') AND reconciled = 0",
                (batch_id, ordinal),
            )
            if cursor.rowcount != 1:
                connection.rollback()
                raise JournalError("stale journal item was already reconciled")
            connection.commit()

    def _connect(self) -> sqlite3.Connection:
        connection = sqlite3.connect(self.path, timeout=5.0)
        connection.row_factory = None
        connection.execute("PRAGMA foreign_keys=ON")
        connection.execute("PRAGMA busy_timeout=5000")
        return connection

    def _secure_parent(self) -> None:
        parent = self.path.parent
        parent.mkdir(mode=0o700, parents=True, exist_ok=True)
        if parent.is_symlink() or not parent.is_dir():
            raise JournalError("journal directory must be a real directory")
        metadata = parent.stat()
        if metadata.st_uid != os.getuid():
            raise JournalError("journal directory must be owned by the app user")
        if metadata.st_mode & 0o077:
            parent.chmod(0o700)
        if parent.stat().st_mode & 0o077:
            raise JournalError("journal directory permissions must be 0700")

    @staticmethod
    def _session_hash(session_id: str) -> str:
        return hashlib.sha256(session_id.encode("utf-8")).hexdigest()


FileIdentityValue = dict[str, int]
