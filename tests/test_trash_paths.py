from __future__ import annotations

import os
import shutil
import stat
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.parse import unquote

import pytest

from search_arpa.config import IndexPathMapping
from search_arpa.trash import (
    FileIdentity,
    UnsafeTargetError,
    map_regular_file,
    same_identity,
    send_to_desktop_trash,
)


@pytest.fixture
def mapped_root(tmp_path: Path) -> tuple[IndexPathMapping, Path]:
    root = tmp_path / "synthetic-root"
    root.mkdir(mode=0o700)
    mapping = IndexPathMapping(
        index_id=1234,
        upstream_root="/synthetic/corpus/",
        host_root=root,
        allow_trash=True,
    )
    return mapping, root


def test_maps_owned_regular_file_and_captures_identity(
    mapped_root: tuple[IndexPathMapping, Path],
) -> None:
    mapping, root = mapped_root
    nested = root / "notes"
    nested.mkdir(mode=0o700)
    target = nested / "coast.txt"
    target.write_text("synthetic only\n", encoding="utf-8")

    result = map_regular_file(
        mapping,
        relative_directory="notes/",
        name="coast",
        extension="txt",
    )

    assert result.path == target
    assert result.relative_path == "notes/coast.txt"
    assert result.identity == FileIdentity.from_stat(target.stat())
    assert same_identity(result.identity, FileIdentity.from_stat(target.stat()))


@pytest.mark.parametrize(
    ("directory", "name", "extension"),
    [
        ("../outside", "file", "txt"),
        ("/absolute", "file", "txt"),
        ("nested\\child", "file", "txt"),
        ("", "..", "txt"),
        ("", "file/name", "txt"),
        ("", "file", "../txt"),
    ],
)
def test_rejects_ambiguous_or_traversing_indexed_paths(
    mapped_root: tuple[IndexPathMapping, Path],
    directory: str,
    name: str,
    extension: str,
) -> None:
    mapping, _ = mapped_root

    with pytest.raises(UnsafeTargetError):
        map_regular_file(
            mapping,
            relative_directory=directory,
            name=name,
            extension=extension,
        )


def test_rejects_symlinked_file_and_directory(
    mapped_root: tuple[IndexPathMapping, Path],
    tmp_path: Path,
) -> None:
    mapping, root = mapped_root
    outside = tmp_path / "outside.txt"
    outside.write_text("synthetic outside", encoding="utf-8")
    (root / "link.txt").symlink_to(outside)
    (root / "linked-dir").symlink_to(tmp_path, target_is_directory=True)

    for directory, name in (("", "link"), ("linked-dir", "outside")):
        with pytest.raises(UnsafeTargetError):
            map_regular_file(
                mapping,
                relative_directory=directory,
                name=name,
                extension="txt",
            )


def test_rejects_hard_links(
    mapped_root: tuple[IndexPathMapping, Path],
) -> None:
    mapping, root = mapped_root
    target = root / "one.txt"
    target.write_text("synthetic only", encoding="utf-8")
    os.link(target, root / "two.txt")

    with pytest.raises(UnsafeTargetError, match="hard-linked"):
        map_regular_file(
            mapping,
            relative_directory="",
            name="one",
            extension="txt",
        )


@pytest.mark.parametrize(
    ("writable", "message"),
    [
        ("parent", "a parent folder is writable by group or other users"),
        ("file", "the file is writable by group or other users"),
    ],
)
def test_rejects_group_writable_paths_with_readable_reason(
    mapped_root: tuple[IndexPathMapping, Path], writable: str, message: str
) -> None:
    mapping, root = mapped_root
    parent = root / "shared"
    folder = parent / "games"
    folder.mkdir(parents=True, mode=0o700)
    parent.chmod(0o700)
    target = folder / "synthetic.iso"
    target.write_text("synthetic only", encoding="utf-8")
    target.chmod(0o600)
    {"parent": parent, "folder": folder, "file": target}[writable].chmod(
        0o770 if writable != "file" else 0o660
    )

    with pytest.raises(UnsafeTargetError) as error:
        map_regular_file(
            mapping,
            relative_directory="shared/games",
            name="synthetic",
            extension="iso",
        )
    assert str(error.value) == message


@pytest.mark.parametrize("component", ["directory", "file"])
def test_rejects_paths_crossing_a_filesystem_boundary(
    mapped_root: tuple[IndexPathMapping, Path],
    monkeypatch: pytest.MonkeyPatch,
    component: str,
) -> None:
    mapping, root = mapped_root
    nested = root / "nested"
    nested.mkdir(mode=0o700)
    target = nested / "note.txt"
    target.write_text("synthetic boundary target\n", encoding="utf-8")
    root_device = root.stat().st_dev
    boundary = nested if component == "directory" else target
    mode = stat.S_IFDIR | 0o700 if component == "directory" else stat.S_IFREG | 0o600
    real_lstat = Path.lstat

    def lstat(path: Path) -> os.stat_result:
        if path == boundary:
            return os.stat_result(
                (mode, 0, root_device + 1, 1, os.getuid(), os.getgid(), 0, 0, 0, 0)
            )
        return real_lstat(path)

    monkeypatch.setattr(Path, "lstat", lstat)

    with pytest.raises(UnsafeTargetError, match="filesystem boundary"):
        map_regular_file(
            mapping,
            relative_directory="nested" if component == "file" else "nested/child",
            name="note",
            extension="txt",
        )


def test_rejects_files_changed_since_selection(
    mapped_root: tuple[IndexPathMapping, Path],
) -> None:
    mapping, root = mapped_root
    target = root / "coast.txt"
    target.write_text("synthetic before", encoding="utf-8")
    selected = map_regular_file(
        mapping,
        relative_directory="",
        name="coast",
        extension="txt",
    )
    target.write_text("synthetic changed after selection", encoding="utf-8")
    current = map_regular_file(
        mapping,
        relative_directory="",
        name="coast",
        extension="txt",
    )

    assert not same_identity(selected.identity, current.identity)


def test_sends_only_synthetic_file_to_isolated_gio_trash() -> None:
    if os.getuid() == 0:
        pytest.skip("the desktop Trash integration must run as an unprivileged user")
    if shutil.which("gio") is None:
        pytest.skip("GIO is not installed")

    with TemporaryDirectory(prefix=".search-arpa-gio-test-", dir=Path.cwd()) as root:
        tmp_path = Path(root)
        (tmp_path / ".search-arpa-synthetic-fixture").touch()
        mapped_root = tmp_path / "mapped-root"
        mapped_root.mkdir(mode=0o700)
        xdg_data_home = tmp_path / "xdg-data"
        home = tmp_path / "home"
        xdg_data_home.mkdir(mode=0o700)
        home.mkdir(mode=0o700)
        target_path = mapped_root / "-synthetic-only.txt"
        target_path.write_text("synthetic Trash fixture\n", encoding="utf-8")
        mapping = IndexPathMapping(
            index_id=1234,
            upstream_root="/synthetic/corpus/",
            host_root=mapped_root,
            allow_trash=True,
        )
        target = map_regular_file(
            mapping,
            relative_directory="",
            name="-synthetic-only",
            extension="txt",
        )

        send_to_desktop_trash(
            target,
            environment={
                "HOME": str(home),
                "XDG_DATA_HOME": str(xdg_data_home),
            },
        )

        trash_root = xdg_data_home / "Trash"
        trashed_files = list((trash_root / "files").iterdir())
        info_files = list((trash_root / "info").glob("*.trashinfo"))
        assert not target_path.exists()
        assert len(trashed_files) == 1
        assert (
            trashed_files[0].read_text(encoding="utf-8") == "synthetic Trash fixture\n"
        )
        assert len(info_files) == 1
        info = info_files[0].read_text(encoding="utf-8")
        original_path = next(
            line.removeprefix("Path=")
            for line in info.splitlines()
            if line.startswith("Path=")
        )
        assert unquote(original_path) == str(target_path)
