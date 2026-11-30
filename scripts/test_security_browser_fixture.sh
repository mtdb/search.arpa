#!/usr/bin/env bash
set -euo pipefail

ROOT=$(git rev-parse --show-toplevel 2>/dev/null) || {
  echo "security fixture: run this from a repository checkout" >&2
  exit 2
}
cd "$ROOT" || exit 2

APP_PORT=${SEARCH_ARPA_SECURITY_APP_PORT:-18767}
ATTACKER_PORT=${SEARCH_ARPA_SECURITY_ATTACKER_PORT:-18768}
APP_ORIGIN="http://127.0.0.1:$APP_PORT"
ATTACKER_ORIGIN="http://127.0.0.1:$ATTACKER_PORT"
FIXTURE_ROOT=$(mktemp -d /tmp/search-arpa-security-e2e.XXXXXX)
APP_PID=
ATTACKER_PID=

cleanup() {
  if [[ -n $APP_PID ]]; then
    kill "$APP_PID" 2>/dev/null || true
    wait "$APP_PID" 2>/dev/null || true
  fi
  if [[ -n $ATTACKER_PID ]]; then
    kill "$ATTACKER_PID" 2>/dev/null || true
    wait "$ATTACKER_PID" 2>/dev/null || true
  fi
  rm -rf "$FIXTURE_ROOT"
}
trap cleanup EXIT INT TERM

python - "$APP_PORT" "$ATTACKER_PORT" <<'PY'
import socket
import sys

for port in map(int, sys.argv[1:]):
    sock = socket.socket()
    try:
        sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        sock.bind(("127.0.0.1", port))
    except OSError as error:
        print(f"security fixture: dedicated port {port} is unavailable: {error}", file=sys.stderr)
        raise SystemExit(2)
    finally:
        sock.close()
PY

mkdir -m 700 \
  "$FIXTURE_ROOT/home" \
  "$FIXTURE_ROOT/config" \
  "$FIXTURE_ROOT/state" \
  "$FIXTURE_ROOT/data"
printf '%s' 'synthetic-browser-security-test-secret' >"$FIXTURE_ROOT/secret"
chmod 600 "$FIXTURE_ROOT/secret"

pnpm --dir frontend run build

export HOME="$FIXTURE_ROOT/home"
export XDG_CONFIG_HOME="$FIXTURE_ROOT/config"
export XDG_STATE_HOME="$FIXTURE_ROOT/state"
export XDG_DATA_HOME="$FIXTURE_ROOT/data"
export SEARCH_ARPA_APP_URL=$APP_ORIGIN
export SEARCH_ARPA_ATTACKER_URL=$ATTACKER_ORIGIN
export SEARCH_ARPA_SECURITY_APP_PORT=$APP_PORT
export SEARCH_ARPA_SECURITY_ATTACKER_PORT=$ATTACKER_PORT
export SEARCH_ARPA_TEST_SECRET_FILE="$FIXTURE_ROOT/secret"
export UV_CACHE_DIR=${SEARCH_ARPA_UV_CACHE_DIR:-/tmp/search-arpa-uv-cache}

uv run python tests/fixtures/serve_synthetic_security_app.py \
  >"$FIXTURE_ROOT/app.log" 2>&1 &
APP_PID=$!
uv run python tests/fixtures/serve_synthetic_attacker.py \
  >"$FIXTURE_ROOT/attacker.log" 2>&1 &
ATTACKER_PID=$!

python - "$APP_PID" "$APP_ORIGIN/__synthetic_fixture/security" \
  "$ATTACKER_PID" "$ATTACKER_ORIGIN/__synthetic_attacker_fixture" <<'PY'
import json
import os
import sys
import time
from urllib.error import URLError
from urllib.request import urlopen

app_pid, app_url, attacker_pid, attacker_url = sys.argv[1:]
expected = {
    "fixture": "search-arpa-synthetic-security",
    "synthetic": True,
    "index_mappings": 0,
    "upstream_transport": "httpx.MockTransport",
    "upstream_origin": "http://127.0.0.1:14091",
}
for _ in range(60):
    for pid, name in ((app_pid, "app"), (attacker_pid, "attacker")):
        try:
            os.kill(int(pid), 0)
        except ProcessLookupError:
            raise SystemExit(f"security fixture: {name} process exited before readiness")
    try:
        with urlopen(app_url, timeout=0.25) as response:
            app_fixture = json.load(response)
        with urlopen(attacker_url, timeout=0.25) as response:
            attacker_fixture = response.read().decode()
        if app_fixture == expected and attacker_fixture == "search-arpa-synthetic-attacker":
            print("security fixture: synthetic endpoints and zero filesystem mappings verified")
            break
    except (OSError, URLError, json.JSONDecodeError):
        time.sleep(0.1)
else:
    raise SystemExit("security fixture: synthetic endpoint verification timed out")
PY

pnpm --dir frontend exec playwright test tests/e2e/search.spec.ts \
  --grep "rejects Host, media, CSRF, and Origin attacks over real HTTP"
