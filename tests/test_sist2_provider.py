from __future__ import annotations

import pytest

from search_arpa.providers.sist2 import make_sid


@pytest.mark.parametrize(
    ("path", "parent", "archive_member"),
    [
        ("", False, False),
        ("nested/notes", False, False),
        ("synthetic-archive.zip#", False, True),
        ("synthetic-archive.zip#nested/inner.zip#", False, True),
        ("", True, True),
    ],
)
def test_archive_member_detection_uses_parent_and_archive_path_marker(
    path: str,
    parent: bool,
    archive_member: bool,
) -> None:
    index_id = 1234
    decimal_id = (index_id << 32) | 7
    source: dict[str, object] = {
        "index": index_id,
        "path": path,
    }
    if parent:
        source["parent"] = "synthetic-parent-id"

    sid, found_index_id, found_archive_member = make_sid(
        {"_id": str(decimal_id), "_source": source}
    )

    assert sid == "000004d2.00000007"
    assert found_index_id == index_id
    assert found_archive_member is archive_member
