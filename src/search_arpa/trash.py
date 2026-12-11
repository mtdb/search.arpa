"""Fail-closed filesystem mapping and identity checks for Trash operations."""

from __future__ import annotations

import asyncio
import os
import shutil
import stat
import subprocess
from collections.abc import Mapping
from dataclasses import dataclass
from pathlib import Path

from search_arpa.config import IndexPathMapping


class UnsafeTargetError(ValueError):
    """The indexed path cannot be safely mapped to an eligible regular file."""


class DesktopTrashError(RuntimeError):
    """The desktop Trash backend could not confirm a move."""

    def __init__(self, message: str, *, uncertain: bool = False) -> None:
        super().__init__(message)
        self.uncertain = uncertain


@dataclass(frozen=True)
class FileIdentity:
    device: int
    inode: int
    size: int
    mtime_ns: int
    ctime_ns: int

    @classmethod
    def from_stat(cls, metadata: os.stat_result) -> FileIdentity:
        return cls(
            device=metadata.st_dev,
            inode=metadata.st_ino,
            size=metadata.st_size,
            mtime_ns=metadata.st_mtime_ns,
            ctime_ns=metadata.st_ctime_ns,
        )


@dataclass(frozen=True)
class MappedFile:
    root: Path
    path: Path
    relative_path: str
    identity: FileIdentity


def map_regular_file(
    mapping: IndexPathMapping,
    *,
    relative_directory: str,
    name: str,
    extension: str,
) -> MappedFile:
    """Resolve a sist2 relative path without following symlinks.

    The application intentionally requires an owned, non-group/world-writable
    mapped tree and single-link regular files. It does not attempt to defend
    against hostile concurrent writers under the documented single-user model.
    """
    if os.getuid() == 0:
        raise UnsafeTargetError("Trash is unavailable when the app runs as root")
    root = mapping.host_root
    components = _relative_components(relative_directory, name, extension)
    relative_path = "/".join(components)
    target = root.joinpath(*components)
    identity = _inspect_mapped_path(root, target, relative_path)
    return MappedFile(
        root=root,
        path=target,
        relative_path=relative_path,
        identity=identity,
    )


def same_identity(expected: FileIdentity, actual: FileIdentity) -> bool:
    return expected == actual


def mapped_candidate_path(
    mapping: IndexPathMapping,
    *,
    relative_directory: str,
    name: str,
    extension: str,
) -> tuple[Path, str]:
    """Build a safe candidate path without requiring the file to still exist."""
    root = mapping.host_root
    components = _relative_components(relative_directory, name, extension)
    try:
        root_metadata = root.lstat()
        if root.resolve(strict=True) != root:
            raise UnsafeTargetError("mapped root must not contain symlink components")
    except OSError as error:
        raise UnsafeTargetError("mapped directory is unavailable") from error
    if not stat.S_ISDIR(root_metadata.st_mode) or stat.S_ISLNK(root_metadata.st_mode):
        raise UnsafeTargetError("mapped root must be a real directory")
    current = root
    for component in components[:-1]:
        current = current / component
        try:
            metadata = current.lstat()
        except FileNotFoundError:
            break
        except OSError as error:
            raise UnsafeTargetError("mapped path is inaccessible") from error
        if not stat.S_ISDIR(metadata.st_mode) or stat.S_ISLNK(metadata.st_mode):
            raise UnsafeTargetError("indexed path contains a non-directory component")
        if metadata.st_dev != root_metadata.st_dev:
            raise UnsafeTargetError("indexed path crosses a filesystem boundary")
    relative_path = "/".join(components)
    return root.joinpath(*components), relative_path


def send_to_desktop_trash(
    target: MappedFile,
    *,
    environment: Mapping[str, str] | None = None,
    timeout_seconds: float = 15.0,
) -> None:
    """Ask GIO to move one unchanged file to the user's desktop Trash.

    This is a path-based operation. It narrows the race by checking the
    captured identity immediately before invoking GIO, but cannot make a
    concurrent hostile rename atomic. Callers must keep operations serialized
    and use only trusted, non-symlinked mapped trees.
    """
    _check_selected_target(target)

    gio = shutil.which("gio")
    if gio is None:
        raise DesktopTrashError("the desktop Trash backend is unavailable")
    gio_environment = os.environ | dict(environment or {}) | {"GIO_USE_VFS": "local"}
    try:
        result = subprocess.run(
            [gio, "trash", os.fspath(target.path)],
            check=False,
            capture_output=True,
            timeout=timeout_seconds,
            env=gio_environment,
        )
    except (OSError, subprocess.TimeoutExpired) as error:
        raise DesktopTrashError(
            "the desktop Trash operation did not complete",
            uncertain=isinstance(error, subprocess.TimeoutExpired),
        ) from error
    if result.returncode != 0:
        if not target.path.exists() and not target.path.is_symlink():
            raise DesktopTrashError(
                "the desktop Trash operation outcome is uncertain", uncertain=True
            )
        raise DesktopTrashError("the desktop Trash operation failed")
    if target.path.exists() or target.path.is_symlink():
        raise DesktopTrashError(
            "the desktop Trash operation outcome is uncertain", uncertain=True
        )


async def send_to_desktop_trash_async(
    target: MappedFile,
    *,
    environment: Mapping[str, str] | None = None,
    timeout_seconds: float = 15.0,
) -> None:
    """Async GIO call that does not depend on a worker-thread pool."""
    _check_selected_target(target)
    gio = shutil.which("gio")
    if gio is None:
        raise DesktopTrashError("the desktop Trash backend is unavailable")
    gio_environment = os.environ | dict(environment or {}) | {"GIO_USE_VFS": "local"}
    try:
        process = await asyncio.create_subprocess_exec(
            gio,
            "trash",
            os.fspath(target.path),
            stdin=asyncio.subprocess.DEVNULL,
            stdout=asyncio.subprocess.DEVNULL,
            stderr=asyncio.subprocess.DEVNULL,
            env=gio_environment,
        )
    except OSError as error:
        raise DesktopTrashError("the desktop Trash backend could not start") from error
    try:
        await asyncio.wait_for(process.wait(), timeout=timeout_seconds)
    except TimeoutError as error:
        process.kill()
        await process.wait()
        raise DesktopTrashError(
            "the desktop Trash operation did not complete", uncertain=True
        ) from error
    if process.returncode != 0:
        if not target.path.exists() and not target.path.is_symlink():
            raise DesktopTrashError(
                "the desktop Trash operation outcome is uncertain", uncertain=True
            )
        raise DesktopTrashError("the desktop Trash operation failed")
    if target.path.exists() or target.path.is_symlink():
        raise DesktopTrashError(
            "the desktop Trash operation outcome is uncertain", uncertain=True
        )


def _check_selected_target(target: MappedFile) -> None:
    if os.getuid() == 0:
        raise DesktopTrashError("Trash is unavailable when the app runs as root")
    try:
        actual = _inspect_mapped_path(target.root, target.path, target.relative_path)
    except UnsafeTargetError as error:
        raise DesktopTrashError("the selected file is no longer available") from error
    if not same_identity(target.identity, actual):
        raise DesktopTrashError("the selected file changed; review it again")


def _relative_components(directory: str, name: str, extension: str) -> list[str]:
    _validate_path_strings(directory, name, extension)
    _validate_filename_parts(name, extension)
    directory_parts = _directory_components(directory)
    filename = _filename(name, extension)
    return [*directory_parts, filename]


def _validate_path_strings(directory: str, name: str, extension: str) -> None:
    if any("\x00" in value or "\\" in value for value in (directory, name, extension)):
        raise UnsafeTargetError("indexed path has ambiguous separators")


def _validate_filename_parts(name: str, extension: str) -> None:
    if not name or name in {".", ".."} or "/" in name:
        raise UnsafeTargetError("indexed filename is ambiguous")
    if extension in {".", ".."} or "/" in extension:
        raise UnsafeTargetError("indexed extension is ambiguous")


def _directory_components(directory: str) -> list[str]:
    if directory.startswith("/"):
        raise UnsafeTargetError("indexed directory must be relative")
    directory_parts = directory.rstrip("/").split("/") if directory else []
    if any(not part or part in {".", ".."} for part in directory_parts):
        raise UnsafeTargetError("indexed directory contains an unsafe component")

    return directory_parts


def _filename(name: str, extension: str) -> str:
    filename = name if not extension else f"{name}.{extension}"
    if filename in {".", ".."} or "/" in filename:
        raise UnsafeTargetError("indexed filename is ambiguous")
    return filename


def _inspect_mapped_path(root: Path, target: Path, relative_path: str) -> FileIdentity:
    components = _checked_components(root, target, relative_path)
    root_metadata = _inspect_root(root)
    current = _inspect_parent_directories(root, components, root_metadata)
    return _inspect_regular_target(root_metadata, current, target)


def _checked_components(root: Path, target: Path, relative_path: str) -> list[str]:
    if root.is_absolute() is False:
        raise UnsafeTargetError("mapped root must be absolute")
    components = relative_path.split("/")
    if not components:
        raise UnsafeTargetError("indexed path is ambiguous")
    if any(not part or part in {".", ".."} or "\\" in part for part in components):
        raise UnsafeTargetError("indexed path is ambiguous")
    if target != root.joinpath(*components):
        raise UnsafeTargetError("indexed path is ambiguous")
    return components


def _inspect_root(root: Path) -> os.stat_result:
    try:
        root_metadata = root.lstat()
        if root.resolve(strict=True) != root:
            raise UnsafeTargetError("mapped root must not contain symlink components")
    except OSError as error:
        raise UnsafeTargetError("mapped directory is unavailable") from error
    if not stat.S_ISDIR(root_metadata.st_mode) or stat.S_ISLNK(root_metadata.st_mode):
        raise UnsafeTargetError("mapped root must be a real directory")
    _require_trusted_directory(root_metadata, os.getuid(), root=True)
    return root_metadata


def _inspect_parent_directories(
    root: Path,
    components: list[str],
    root_metadata: os.stat_result,
) -> Path:
    current = root
    for component in components[:-1]:
        current = current / component
        try:
            metadata = current.lstat()
        except OSError as error:
            raise UnsafeTargetError(
                "indexed path is missing or inaccessible"
            ) from error
        if not stat.S_ISDIR(metadata.st_mode) or stat.S_ISLNK(metadata.st_mode):
            raise UnsafeTargetError("indexed path contains a non-directory component")
        if metadata.st_dev != root_metadata.st_dev:
            raise UnsafeTargetError("indexed path crosses a filesystem boundary")
        _require_trusted_directory(metadata, os.getuid(), root=False)
    return current


def _inspect_regular_target(
    root_metadata: os.stat_result,
    parent: Path,
    target: Path,
) -> FileIdentity:
    try:
        target_metadata = target.lstat()
    except OSError as error:
        raise UnsafeTargetError("indexed file is missing or inaccessible") from error
    if stat.S_ISLNK(target_metadata.st_mode):
        raise UnsafeTargetError("symbolic links cannot be sent to Trash")
    if not stat.S_ISREG(target_metadata.st_mode):
        raise UnsafeTargetError("only regular files can be sent to Trash")
    if target_metadata.st_nlink != 1:
        raise UnsafeTargetError("hard-linked files cannot be sent to Trash")
    _require_target_owner(target_metadata)
    if target_metadata.st_dev != root_metadata.st_dev:
        raise UnsafeTargetError("indexed file crosses a filesystem boundary")
    _require_writable_parent(parent)
    _require_private_file(target_metadata)
    return FileIdentity.from_stat(target_metadata)


def _require_target_owner(target_metadata: os.stat_result) -> None:
    if target_metadata.st_uid != os.getuid():
        raise UnsafeTargetError("the file is not owned by the app user")


def _require_writable_parent(parent: Path) -> None:
    if not os.access(parent, os.W_OK | os.X_OK):
        raise UnsafeTargetError("containing directory is not writable")
    parent_metadata = parent.lstat()
    if parent_metadata.st_mode & (stat.S_IWGRP | stat.S_IWOTH):
        raise UnsafeTargetError("its folder is writable by group or other users")


def _require_private_file(target_metadata: os.stat_result) -> None:
    if target_metadata.st_mode & (stat.S_IWGRP | stat.S_IWOTH):
        raise UnsafeTargetError("the file is writable by group or other users")


def _require_trusted_directory(
    metadata: os.stat_result, owner: int, *, root: bool
) -> None:
    if metadata.st_uid != owner:
        message = (
            "the index root folder is not owned by the app user"
            if root
            else "a parent folder is not owned by the app user"
        )
        raise UnsafeTargetError(message)
    if metadata.st_mode & (stat.S_IWGRP | stat.S_IWOTH):
        message = (
            "the index root folder is writable by group or other users"
            if root
            else "a parent folder is writable by group or other users"
        )
        raise UnsafeTargetError(message)
