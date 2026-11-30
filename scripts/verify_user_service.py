"""Exercise search.arpa under a temporary systemd user service."""

from __future__ import annotations

import json
import os
import secrets
import shutil
import socket
import subprocess
import time
import urllib.error
import urllib.request
from pathlib import Path
from tempfile import TemporaryDirectory


def main() -> None:
    repo = Path(__file__).resolve().parents[1]
    systemd_run = shutil.which("systemd-run")
    systemctl = shutil.which("systemctl")
    uv = shutil.which("uv")
    if systemd_run is None or systemctl is None or uv is None:
        raise SystemExit("systemd-run, systemctl and uv are required")

    unit = f"search-arpa-m29-{secrets.token_hex(5)}.service"
    with TemporaryDirectory(prefix=".search-arpa-m29-", dir=repo) as temporary:
        root = Path(temporary)
        (root / ".search-arpa-synthetic-service-fixture").write_text(
            "isolated service lifecycle test\n", encoding="utf-8"
        )
        directories = {
            name: root / name for name in ("home", "config", "state", "data", "cache")
        }
        for directory in directories.values():
            directory.mkdir(mode=0o700)

        with socket.socket() as listener:
            listener.bind(("127.0.0.1", 0))
            port = listener.getsockname()[1]

        app_origin = f"http://127.0.0.1:{port}"
        config_directory = directories["config"] / "search.arpa"
        config_directory.mkdir(mode=0o700)
        (config_directory / "config.toml").write_text(
            _test_config(port, app_origin), encoding="utf-8"
        )
        environment = _isolated_environment(directories)
        subprocess.run(
            [uv, "run", "--locked", "python", "-m", "search_arpa", "init-secret"],
            cwd=repo,
            env=environment,
            check=True,
            stdout=subprocess.DEVNULL,
        )
        secret_path = directories["state"] / "search.arpa" / "bootstrap-secret"
        if not secret_path.is_file() or secret_path.stat().st_mode & 0o077:
            raise AssertionError("isolated bootstrap secret is missing or too broad")

        command = [
            systemd_run,
            "--user",
            "--collect",
            "--unit",
            unit,
            "--service-type=simple",
            f"--property=WorkingDirectory={repo}",
            "--property=Restart=on-failure",
            "--property=RestartSec=1",
            "--property=UMask=0077",
            "--property=NoNewPrivileges=true",
            "--property=PrivateTmp=true",
        ]
        command.extend(
            f"--setenv={key}={value}"
            for key, value in environment.items()
            if key.startswith("XDG_")
            or key in {"HOME", "UV_CACHE_DIR", "UV_PROJECT_ENVIRONMENT", "UV_LINK_MODE"}
        )
        command.extend([uv, "run", "--locked", "python", "-m", "search_arpa", "serve"])

        try:
            subprocess.run(
                command, cwd=repo, check=True, capture_output=True, text=True
            )
            _wait_for_health(app_origin, expected=True)
            _assert_active(systemctl, unit)

            subprocess.run([systemctl, "--user", "restart", unit], check=True)
            _wait_for_health(app_origin, expected=True)
            _assert_active(systemctl, unit)

            subprocess.run([systemctl, "--user", "stop", unit], check=True)
            _wait_for_health(app_origin, expected=False)
            print(
                json.dumps(
                    {
                        "unit": unit,
                        "lifecycle": ["start", "health", "restart", "health", "stop"],
                        "app_port": port,
                        "upstream_origin": "synthetic unreachable loopback port",
                        "bootstrap_secret_mode": oct(
                            secret_path.stat().st_mode & 0o777
                        ),
                        "fixture_marker": ".search-arpa-synthetic-service-fixture",
                    },
                    sort_keys=True,
                )
            )
        finally:
            subprocess.run(
                [systemctl, "--user", "stop", unit],
                check=False,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )
            subprocess.run(
                [systemctl, "--user", "reset-failed", unit],
                check=False,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )


def _test_config(port: int, app_origin: str) -> str:
    return (
        "[server]\n"
        'host = "127.0.0.1"\n'
        f"port = {port}\n"
        f'allowed_origins = ["{app_origin}"]\n\n'
        "[sist2]\n"
        'base_url = "http://127.0.0.1:14999"\n'
        'allowed_origins = ["http://127.0.0.1:14999"]\n'
        'backend = "sqlite"\n'
        'supported_version = "4.1.2"\n'
    )


def _isolated_environment(directories: dict[str, Path]) -> dict[str, str]:
    environment = os.environ.copy()
    environment.update(
        {
            "HOME": str(directories["home"]),
            "XDG_CONFIG_HOME": str(directories["config"]),
            "XDG_STATE_HOME": str(directories["state"]),
            "XDG_DATA_HOME": str(directories["data"]),
            "XDG_CACHE_HOME": str(directories["cache"]),
            "UV_CACHE_DIR": "/tmp/search-arpa-uv-cache",
            "UV_PROJECT_ENVIRONMENT": str(
                Path(__file__).resolve().parents[1] / ".venv"
            ),
            "UV_LINK_MODE": "copy",
        }
    )
    return environment


def _wait_for_health(app_origin: str, *, expected: bool) -> None:
    healthy = False
    deadline = time.monotonic() + 10
    while time.monotonic() < deadline:
        try:
            with urllib.request.urlopen(
                f"{app_origin}/api/health", timeout=1
            ) as response:
                healthy = response.status == 200 and json.loads(response.read()) == {
                    "status": "ok"
                }
        except (urllib.error.URLError, TimeoutError):
            healthy = False
        if healthy is expected:
            return
        time.sleep(0.1)
    raise AssertionError(f"app health was {healthy}; expected {expected}")


def _assert_active(systemctl: str, unit: str) -> None:
    result = subprocess.run(
        [systemctl, "--user", "is-active", unit], capture_output=True, text=True
    )
    if result.returncode != 0 or result.stdout.strip() != "active":
        raise AssertionError("isolated systemd user service is not active")


if __name__ == "__main__":
    main()
