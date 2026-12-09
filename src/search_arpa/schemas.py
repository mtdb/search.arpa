"""Strict normalized API request models."""

from __future__ import annotations

from typing import Annotated

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    StrictInt,
    field_validator,
    model_validator,
)


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)


class LoginRequest(StrictModel):
    secret: str = Field(min_length=1, max_length=256)


class SearchFilters(StrictModel):
    index_ids: list[int] = Field(default_factory=list, max_length=20)
    mime_types: list[str] = Field(default_factory=list, max_length=256)
    paths: list[str] = Field(default_factory=list, max_length=20)
    tags: list[str] = Field(default_factory=list, max_length=50)
    size_min: int | None = Field(default=None, ge=0)
    size_max: int | None = Field(default=None, ge=0)
    date_min: int | None = None
    date_max: int | None = None

    @field_validator("mime_types", "paths", "tags")
    @classmethod
    def check_filter_lengths(cls, values: list[str]) -> list[str]:
        if any(not value or len(value) > 512 for value in values):
            raise ValueError("filter values must contain 1 to 512 characters")
        return values

    @model_validator(mode="after")
    def check_intervals(self) -> SearchFilters:
        if (
            self.size_min is not None
            and self.size_max is not None
            and self.size_min > self.size_max
        ):
            raise ValueError("minimum size cannot exceed maximum size")
        if (
            self.date_min is not None
            and self.date_max is not None
            and self.date_min > self.date_max
        ):
            raise ValueError("minimum date cannot exceed maximum date")
        return self


class VisualQuery(StrictModel):
    model_id: StrictInt = Field(ge=0)
    embedding: list[Annotated[float, Field(allow_inf_nan=False)]] = Field(
        min_length=512,
        max_length=512,
    )


class SearchRequest(StrictModel):
    query: str = Field(max_length=256)
    filters: SearchFilters = Field(default_factory=SearchFilters)
    visual: VisualQuery | None = None
    sort: str = "relevance"
    page_size: int = Field(default=30, ge=1, le=100)
    cursor: str | None = Field(default=None, max_length=2048)

    @field_validator("query")
    @classmethod
    def check_query(cls, query: str) -> str:
        return query

    @field_validator("sort")
    @classmethod
    def check_sort(cls, sort: str) -> str:
        if sort not in {"relevance", "name", "modified", "size"}:
            raise ValueError("unsupported sort order")
        return sort

    @model_validator(mode="after")
    def check_visual_sort(self) -> SearchRequest:
        if (
            not self.query
            and self.visual is None
            and (self.filters.size_min or 0) < 100_000_000
        ):
            raise ValueError("empty searches require a minimum size of 100 MB")
        if self.visual is not None and self.sort != "relevance":
            raise ValueError("visual queries do not accept a lexical sort")
        return self


class TrashPrepareRequest(StrictModel):
    refs: list[str] = Field(min_length=1, max_length=200)

    @field_validator("refs")
    @classmethod
    def check_refs(cls, refs: list[str]) -> list[str]:
        if any(not ref or len(ref) > 2048 for ref in refs):
            raise ValueError("file references must contain 1 to 2048 characters")
        if len(refs) != len(set(refs)):
            raise ValueError("duplicate file references are not allowed")
        return refs


class TrashCommitRequest(StrictModel):
    intent_id: str = Field(pattern=r"^[0-9a-f]{32}$")
    idempotency_key: str = Field(pattern=r"^[0-9a-f-]{36}$")
