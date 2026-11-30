"""Serve a minimal cross-origin form page for the synthetic security E2E."""

from __future__ import annotations

import os
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

ATTACKER_PORT = int(os.environ.get("SEARCH_ARPA_SECURITY_ATTACKER_PORT", "18768"))
APP_ORIGIN = os.environ.get("SEARCH_ARPA_APP_URL", "http://127.0.0.1:18767")


class Handler(BaseHTTPRequestHandler):
    def do_GET(self) -> None:
        if self.path == "/__synthetic_attacker_fixture":
            body = b"search-arpa-synthetic-attacker"
            content_type = "text/plain; charset=utf-8"
        else:
            body = f"""<!doctype html>
<title>Synthetic cross-origin security fixture</title>
<p>search-arpa-synthetic-attacker</p>
<form action="{APP_ORIGIN}/api/logout" method="post">
  <input name="synthetic" value="cross-origin">
  <button type="submit">Send cross-origin logout</button>
</form>
""".encode()
            content_type = "text/html; charset=utf-8"
        self.send_response(200)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, _format: str, *_args: object) -> None:
        return


if __name__ == "__main__":
    ThreadingHTTPServer(("127.0.0.1", ATTACKER_PORT), Handler).serve_forever()
