"""FastAPI application factory and local bootstrap helpers."""

from __future__ import annotations

import asyncio
import hashlib
import os
import secrets
from collections.abc import AsyncIterator, Mapping
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any, cast
from urllib.parse import urlsplit

import httpx
from fastapi import FastAPI, Request
from fastapi.responses import HTMLResponse, JSONResponse, Response
from starlette.middleware.sessions import SessionMiddleware
from starlette.staticfiles import StaticFiles

from search_arpa.api.context import ApiContext
from search_arpa.api.search import SearchRoutes
from search_arpa.api.session import SessionRoutes
from search_arpa.api.trash import TrashRoutes
from search_arpa.config import AppConfig, load_config, state_dir
from search_arpa.journal import TrashJournal
from search_arpa.providers.sist2 import Sist2Provider, UpstreamError
from search_arpa.safety import TRASH_MUTATIONS_VERIFIED


def _load_secret(path: Path) -> bytes:
    try:
        metadata = path.stat()
        secret = path.read_bytes()
    except OSError as error:
        raise RuntimeError(
            "run `python -m search_arpa init-secret` before starting"
        ) from error
    if metadata.st_mode & 0o077:
        raise RuntimeError(f"secret file permissions must be 0600: {path}")
    if len(secret) < 32:
        raise RuntimeError(f"secret file is invalid: {path}")
    return secret


def create_app(
    config: AppConfig | None = None,
    *,
    bootstrap_secret: bytes | None = None,
    upstream_transport: httpx.AsyncBaseTransport | None = None,
    journal_path: Path | None = None,
    trash_environment: Mapping[str, str] | None = None,
) -> FastAPI:
    settings = config or load_config()
    secret = bootstrap_secret or _load_secret(state_dir() / "bootstrap-secret")
    signing_key = hashlib.sha256(
        secret + b"search.arpa session-bound references"
    ).digest()
    provider = Sist2Provider(settings.sist2, transport=upstream_transport)
    journal = _make_journal(settings, journal_path)
    context = ApiContext(
        config=settings,
        secret=secret,
        signing_key=signing_key,
        provider=provider,
        journal=journal,
        trash_mutations_verified=TRASH_MUTATIONS_VERIFIED,
        trash_environment=trash_environment,
    )
    app = FastAPI(title="search.arpa", lifespan=_lifespan(context))
    _configure_app(app, context)
    return app


def _make_journal(config: AppConfig, path: Path | None) -> TrashJournal | None:
    if not config.filesystem.index_mappings:
        return None
    return TrashJournal(path or state_dir() / "operations.sqlite3")


def _lifespan(context: ApiContext) -> Any:
    @asynccontextmanager
    async def run(_app: FastAPI) -> AsyncIterator[None]:
        if context.journal is not None:
            context.journal.recover_incomplete()
        yield
        await _finish_operations(context)
        await context.provider.close()

    return run


async def _finish_operations(context: ApiContext) -> None:
    if not context.operation_tasks:
        return
    pending = list(context.operation_tasks.values())
    _, unfinished = await asyncio.wait(pending, timeout=20)
    for task in unfinished:
        task.cancel()
    if unfinished:
        await asyncio.gather(*unfinished, return_exceptions=True)


def _configure_app(app: FastAPI, context: ApiContext) -> None:
    app.state.context = context
    app.state.provider = context.provider
    app.state.config = context.config
    app.state.journal = context.journal
    app.add_middleware(
        SessionMiddleware,
        secret_key=context.signing_key.hex(),
        session_cookie="search_arpa_session",
        max_age=3600,
        same_site="strict",
        https_only=all(
            origin.startswith("https://")
            for origin in context.config.server.allowed_origins
        ),
    )
    app.middleware("http")(_security_headers)
    app.add_exception_handler(UpstreamError, _upstream_error)
    SessionRoutes(context).register(app)
    SearchRoutes(context).register(app)
    TrashRoutes(context).register(app)
    _mount_frontend(app)


async def _security_headers(request: Request, call_next: Any) -> Response:
    allowed_hosts = {
        urlsplit(origin).netloc.lower()
        for origin in request.app.state.config.server.allowed_origins
    }
    request_host = request.headers.get("host", "").lower()
    response: Response
    if request_host not in allowed_hosts:
        response = JSONResponse(
            status_code=403,
            content={"detail": "request host is not allowed"},
        )
    else:
        response = cast(Response, await call_next(request))
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "no-referrer"
    response.headers["Content-Security-Policy"] = (
        "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self'; "
        "img-src 'self' data:; connect-src 'self'; object-src 'none'; "
        "base-uri 'self'; frame-ancestors 'none'"
    )
    if request.url.path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store"
    return response


async def _upstream_error(_: Request, error: Exception) -> JSONResponse:
    return JSONResponse(
        status_code=502,
        content={"code": "upstream_unavailable", "message": str(error)},
    )


def _mount_frontend(app: FastAPI, dist: Path | None = None) -> None:
    static_dir = dist or Path(__file__).resolve().parent / "static"
    if static_dir.is_dir():

        async def search_page() -> HTMLResponse:
            html = (static_dir / "index.html").read_text(encoding="utf-8")
            return HTMLResponse(html)

        app.add_api_route(
            "/search",
            search_page,
            methods=["GET"],
            include_in_schema=False,
        )
        app.mount("/", StaticFiles(directory=static_dir, html=True), name="frontend")
        return

    async def frontend_not_built() -> JSONResponse:
        return JSONResponse(
            status_code=503,
            content={"message": "Build the frontend with pnpm --dir frontend build."},
        )

    app.add_api_route("/", frontend_not_built, methods=["GET"])


def write_bootstrap_secret(*, reset: bool = False) -> str:
    directory = state_dir()
    directory.mkdir(mode=0o700, parents=True, exist_ok=True)
    directory.chmod(0o700)
    path = directory / "bootstrap-secret"
    if path.exists() and not reset:
        raise FileExistsError(
            "bootstrap secret already exists; pass --reset to rotate it"
        )
    token = secrets.token_urlsafe(32)
    temporary = directory / ".bootstrap-secret.tmp"
    descriptor: int | None = None
    try:
        descriptor = os.open(temporary, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(descriptor, "w", encoding="utf-8") as stream:
            descriptor = None
            stream.write(token)
            stream.flush()
        os.replace(temporary, path)
        path.chmod(0o600)
    except OSError:
        if descriptor is not None:
            os.close(descriptor)
        temporary.unlink(missing_ok=True)
        raise
    return token
