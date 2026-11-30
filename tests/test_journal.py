from __future__ import annotations

import os
from pathlib import Path

import pytest

from search_arpa.journal import (
    IntentConsumed,
    IntentExpired,
    IntentUnavailable,
    JournalItem,
    TrashJournal,
)


@pytest.fixture
def journal(tmp_path: Path) -> TrashJournal:
    return TrashJournal(tmp_path / "state" / "search.arpa" / "journal.sqlite3")


def _item(path: str = "coast-notes.txt") -> JournalItem:
    return JournalItem(
        index_id=1234,
        relative_path=path,
        identity={
            "device": 1,
            "inode": 2,
            "size": 3,
            "mtime_ns": 4,
            "ctime_ns": 5,
        },
        item={"name": path, "ref": "synthetic-reference"},
    )


def test_intents_are_session_scoped_and_single_use(journal: TrashJournal) -> None:
    intent = journal.create_intent("session-a", [_item()], now=100)
    with pytest.raises(IntentUnavailable):
        journal.get_batch(intent, "session-b")

    started = journal.begin_commit(
        intent, "session-a", "synthetic-idempotency", now=101
    )
    assert started.status == "committing"
    assert started.items[0]["outcome"] == "pending"

    repeated = journal.begin_commit(
        intent, "session-a", "synthetic-idempotency", now=102
    )
    assert repeated.status == "committing"
    with pytest.raises(IntentConsumed):
        journal.begin_commit(intent, "session-a", "different-key", now=103)


def test_expired_intent_cannot_be_committed(journal: TrashJournal) -> None:
    intent = journal.create_intent("session-a", [_item()], ttl_seconds=5, now=100)

    with pytest.raises(IntentExpired):
        journal.begin_commit(intent, "session-a", "key", now=106)

    assert journal.get_batch(intent, "session-a").status == "completed"


def test_recovery_marks_in_flight_item_unknown_without_retry(
    journal: TrashJournal,
) -> None:
    intent = journal.create_intent(
        "session-a", [_item("first.txt"), _item("second.txt")], now=100
    )
    journal.begin_commit(intent, "session-a", "key", now=101)
    journal.mark_processing(intent, 0)

    restarted = TrashJournal(journal.path)
    assert restarted.recover_incomplete() == 1
    recovered = restarted.get_batch(intent, "session-a")
    assert recovered.status == "unknown"
    assert [item["outcome"] for item in recovered.items] == ["unknown", "failed"]
    assert restarted.stale_paths() == [
        (
            1234,
            "first.txt",
            {
                "device": 1,
                "inode": 2,
                "size": 3,
                "mtime_ns": 4,
                "ctime_ns": 5,
            },
        )
    ]


def test_journal_files_are_owner_only(journal: TrashJournal) -> None:
    assert journal.path.stat().st_mode & 0o777 == 0o600
    assert journal.path.parent.stat().st_mode & 0o777 == 0o700
    assert journal.path.stat().st_uid == os.getuid()


def test_reconciliation_clears_only_confirmed_stale_records(
    journal: TrashJournal,
) -> None:
    item = _item()
    item = JournalItem(
        index_id=item.index_id,
        relative_path=item.relative_path,
        identity=item.identity,
        item={**item.item, "sid": "000004d2.00000007"},
    )
    intent = journal.create_intent("session-a", [item], now=100)
    journal.begin_commit(intent, "session-a", "key", now=101)
    journal.mark_processing(intent, 0)
    journal.record_outcome(intent, 0, "trashed")
    journal.finish(intent)

    records = journal.stale_records()
    assert len(records) == 1
    assert journal.stale_count() == 1
    journal.mark_reconciled(intent, 0)
    assert journal.stale_paths() == []
    assert journal.stale_count() == 0
