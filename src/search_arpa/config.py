"""Validated local configuration and XDG paths."""

from __future__ import annotations

import os
import re
import tomllib
from pathlib import Path, PurePosixPath
from typing import Literal
from urllib.parse import urlsplit

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

_SIST2_VERSION_PATTERN = re.compile(r"^\d+\.\d+\.\d+$")


def config_dir() -> Path:
    return (
        Path(os.environ.get("XDG_CONFIG_HOME", Path.home() / ".config")) / "search.arpa"
    )


def state_dir() -> Path:
    return (
        Path(os.environ.get("XDG_STATE_HOME", Path.home() / ".local/state"))
        / "search.arpa"
    )


def _validate_exact_origin(origin: str, message: str) -> None:
    parsed = urlsplit(origin)
    if parsed.scheme not in {"http", "https"}:
        raise ValueError(message)
    if not parsed.hostname:
        raise ValueError(message)
    if parsed.path or parsed.query or parsed.fragment:
        raise ValueError(message)
    if parsed.username or parsed.password:
        raise ValueError(message)


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)


class ServerConfig(StrictModel):
    host: Literal["127.0.0.1"] = "127.0.0.1"
    port: int = Field(default=8765, ge=1024, le=65535)
    allowed_origins: list[str] = Field(
        default_factory=lambda: ["http://127.0.0.1:8765"]
    )

    @field_validator("allowed_origins")
    @classmethod
    def validate_origins(cls, origins: list[str]) -> list[str]:
        if not origins:
            raise ValueError("at least one exact application origin is required")
        for origin in origins:
            _validate_exact_origin(
                origin, "origins must be exact http(s) origins without paths"
            )
        return origins


class Sist2Config(StrictModel):
    base_url: str = "http://127.0.0.1:4090"
    allowed_origins: list[str] = Field(
        default_factory=lambda: ["http://127.0.0.1:4090"]
    )
    backend: Literal["sqlite", "auto"] = "auto"
    supported_versions: list[str] = Field(default_factory=lambda: ["4.1.2", "4.2.1"])
    timeout_seconds: float = Field(default=5.0, gt=0.0, le=30.0)

    @field_validator("supported_versions")
    @classmethod
    def validate_supported_versions(cls, versions: list[str]) -> list[str]:
        if not versions:
            raise ValueError("at least one tested sist2 version is required")
        for version in versions:
            if _SIST2_VERSION_PATTERN.fullmatch(version) is None:
                raise ValueError(
                    "tested sist2 versions must use the MAJOR.MINOR.PATCH form"
                )
        if len(set(versions)) != len(versions):
            raise ValueError("tested sist2 versions must be unique")
        return versions

    @field_validator("allowed_origins")
    @classmethod
    def validate_origins(cls, origins: list[str]) -> list[str]:
        if not origins:
            raise ValueError("at least one allowed upstream origin is required")
        for origin in origins:
            _validate_exact_origin(
                origin, "upstream origins must not include a path or credentials"
            )
        return origins

    @model_validator(mode="after")
    def require_allowlisted_origin(self) -> Sist2Config:
        parsed = urlsplit(self.base_url)
        origin = f"{parsed.scheme}://{parsed.netloc}"
        if parsed.scheme not in {"http", "https"}:
            raise ValueError("sist2 base_url must use an explicitly allowed origin")
        if origin not in self.allowed_origins:
            raise ValueError("sist2 base_url must use an explicitly allowed origin")
        if parsed.username or parsed.password:
            raise ValueError(
                "sist2 base_url cannot contain credentials, query, or fragment"
            )
        if parsed.query or parsed.fragment:
            raise ValueError(
                "sist2 base_url cannot contain credentials, query, or fragment"
            )
        return self


class IndexPathMapping(StrictModel):
    index_id: int = Field(ge=0, le=0xFFFFFFFF)
    upstream_root: str
    host_root: Path
    allow_trash: bool = False

    @field_validator("upstream_root")
    @classmethod
    def validate_upstream_root(cls, value: str) -> str:
        if not value.startswith("/"):
            raise ValueError("upstream_root must be a normalized absolute POSIX path")
        if "\\" in value or "\x00" in value:
            raise ValueError("upstream_root must be a normalized absolute POSIX path")
        if any(part in {".", ".."} for part in value.split("/")):
            raise ValueError("upstream_root must be a normalized absolute POSIX path")
        normalized = str(PurePosixPath(value))
        return normalized.rstrip("/") + "/"

    @field_validator("host_root")
    @classmethod
    def validate_host_root(cls, value: Path) -> Path:
        if not value.is_absolute():
            raise ValueError("host_root must be an absolute filesystem path")
        return value


class FilesystemConfig(StrictModel):
    index_mappings: list[IndexPathMapping] = Field(default_factory=list)

    @model_validator(mode="after")
    def unique_index_mappings(self) -> FilesystemConfig:
        ids = [mapping.index_id for mapping in self.index_mappings]
        if len(ids) != len(set(ids)):
            raise ValueError("filesystem index mappings must have unique index IDs")
        return self


class RefreshConfig(StrictModel):
    """One operator-selected local refresh wrapper, never browser-supplied."""

    command: list[str] = Field(default_factory=list)
    working_directory: Path | None = None
    timeout_seconds: int = Field(default=1800, ge=1, le=3600)

    @field_validator("command")
    @classmethod
    def validate_command(cls, command: list[str]) -> list[str]:
        if command and not Path(command[0]).is_absolute():
            raise ValueError(
                "refresh command needs an absolute executable and non-empty arguments"
            )
        if command and any(not part or "\x00" in part for part in command):
            raise ValueError(
                "refresh command needs an absolute executable and non-empty arguments"
            )
        return command

    @field_validator("working_directory")
    @classmethod
    def validate_working_directory(cls, path: Path | None) -> Path | None:
        if path is not None and not path.is_absolute():
            raise ValueError("refresh working_directory must be an absolute path")
        return path


class ClipConfig(StrictModel):
    """Optional local assets used for private CLIP text inference."""

    model_path: Path | None = None
    tokenizer_path: Path | None = None

    @model_validator(mode="after")
    def require_asset_pair(self) -> ClipConfig:
        if (self.model_path is None) != (self.tokenizer_path is None):
            raise ValueError("CLIP model_path and tokenizer_path must be set together")
        for path in (self.model_path, self.tokenizer_path):
            if path is not None and not path.is_absolute():
                raise ValueError("CLIP asset paths must be absolute")
        return self


class AppConfig(StrictModel):
    server: ServerConfig = Field(default_factory=ServerConfig)
    sist2: Sist2Config = Field(default_factory=Sist2Config)
    filesystem: FilesystemConfig = Field(default_factory=FilesystemConfig)
    refresh: RefreshConfig = Field(default_factory=RefreshConfig)
    clip: ClipConfig = Field(default_factory=ClipConfig)


def load_config(path: Path | None = None) -> AppConfig:
    config_path = path or config_dir() / "config.toml"
    if not config_path.exists():
        return AppConfig()
    with config_path.open("rb") as stream:
        return AppConfig.model_validate(tomllib.load(stream))
