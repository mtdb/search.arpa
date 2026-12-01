"""Serve search.arpa with an in-memory synthetic upstream for security E2E."""

from __future__ import annotations

import os

import httpx
import uvicorn
from fastapi.responses import JSONResponse

from search_arpa.config import AppConfig, ServerConfig, Sist2Config
from search_arpa.main import create_app

APP_PORT = int(os.environ.get("SEARCH_ARPA_SECURITY_APP_PORT", "18767"))
APP_ORIGIN = f"http://127.0.0.1:{APP_PORT}"
UPSTREAM_ORIGIN = "http://127.0.0.1:14091"
BOOTSTRAP_SECRET = b"synthetic-browser-security-test-secret"


async def synthetic_upstream(request: httpx.Request) -> httpx.Response:
    if request.url.path == "/i":
        return httpx.Response(
            200,
            json={"version": "4.1.2", "searchBackend": "sqlite", "indices": []},
        )
    if request.url.path in {"/fts/mimetypes", "/fts/tags"}:
        return httpx.Response(200, json=[])
    return httpx.Response(404, json={"detail": "synthetic route not configured"})


config = AppConfig(
    server=ServerConfig(port=APP_PORT, allowed_origins=[APP_ORIGIN]),
    sist2=Sist2Config(
        base_url=UPSTREAM_ORIGIN,
        allowed_origins=[UPSTREAM_ORIGIN],
        backend="sqlite",
        supported_versions=["4.1.2"],
    ),
)
app = create_app(
    config,
    bootstrap_secret=BOOTSTRAP_SECRET,
    upstream_transport=httpx.MockTransport(synthetic_upstream),
)


async def fixture_marker() -> JSONResponse:
    context = app.state.context
    return JSONResponse(
        {
            "fixture": "search-arpa-synthetic-security",
            "synthetic": True,
            "index_mappings": len(context.config.filesystem.index_mappings),
            "upstream_transport": "httpx.MockTransport",
            "upstream_origin": context.config.sist2.base_url,
        }
    )


app.add_api_route("/__synthetic_fixture/security", fixture_marker, methods=["GET"])
marker_route = app.router.routes.pop()
app.router.routes.insert(0, marker_route)


if __name__ == "__main__":
    uvicorn.run(app, host="127.0.0.1", port=APP_PORT, access_log=False)
