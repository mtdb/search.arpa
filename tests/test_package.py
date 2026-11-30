import asyncio
from pathlib import Path

import httpx
from fastapi import FastAPI

import search_arpa
from search_arpa.main import _mount_frontend


def test_package_is_importable() -> None:
    assert search_arpa.__name__ == "search_arpa"


def test_search_route_serves_the_static_app_shell(tmp_path: Path) -> None:
    static_dir = tmp_path / "static"
    static_dir.mkdir()
    (static_dir / "index.html").write_text(
        "<!doctype html><main>synthetic app shell</main>",
        encoding="utf-8",
    )
    app = FastAPI()
    _mount_frontend(app, static_dir)

    async def get_search_page() -> httpx.Response:
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="http://127.0.0.1:8765",
        ) as client:
            return await client.get("/search?q=coast")

    search_page = asyncio.run(get_search_page())

    assert search_page.status_code == 200
    assert "text/html" in search_page.headers["content-type"]
    assert search_page.text == "<!doctype html><main>synthetic app shell</main>"
