"""Exercise search.arpa under a temporary systemd user service."""

from __future__ import annotations

import json
import os
import shutil
import socket
import stat
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path
from tempfile import TemporaryDirectory


def main() -> None:
    if len(sys.argv) == 3 and sys.argv[1] == "--private-manager":
        _run_private_manager(Path(sys.argv[2]))
        return

    repo = Path(__file__).resolve().parents[1]
    dbus_run_session = shutil.which("dbus-run-session")
    uv = shutil.which("uv")
    if dbus_run_session is None or uv is None:
        raise SystemExit("dbus-run-session and uv are required")

    with TemporaryDirectory(prefix=".search-arpa-m29-", dir=repo) as temporary:
        root = Path(temporary)
        (root / ".search-arpa-synthetic-service-fixture").write_text(
            "isolated service lifecycle test\n", encoding="utf-8"
        )
        directories = {
            name: root / name
            for name in ("home", "config", "state", "data", "cache", "runtime")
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
        bootstrap_secret = secret_path.read_bytes()

        service_path = (
            directories["config"] / "systemd" / "user" / "search-arpa.service"
        )
        service_path.parent.mkdir(mode=0o700, parents=True)
        service_template = (repo / "deployment/search-arpa.service.example").read_text(
            encoding="utf-8"
        )
        service_text = service_template.replace(
            "WorkingDirectory=%h/Projects/search.arpa", f"WorkingDirectory={repo}"
        ).replace("ExecStart=%h/.local/bin/uv", f"ExecStart={uv}")
        if service_text == service_template:
            raise AssertionError(
                "the example service unit did not match expected paths"
            )
        service_path.write_text(service_text, encoding="utf-8")
        service_path.chmod(0o600)

        environment["UV_PROJECT_ENVIRONMENT"] = str(repo / ".venv")
        child_command = [
            dbus_run_session,
            "--",
            sys.executable,
            str(Path(__file__).resolve()),
            "--private-manager",
            str(root),
        ]
        result = subprocess.run(
            child_command,
            cwd=repo,
            env=environment,
            check=False,
            capture_output=True,
            text=True,
            timeout=45,
        )
        if result.returncode != 0:
            raise RuntimeError(
                "private systemd user-manager lifecycle failed: "
                f"{result.stderr.strip() or result.stdout.strip()}"
            )
        if (
            not secret_path.is_file()
            or secret_path.read_bytes() != bootstrap_secret
            or secret_path.stat().st_mode & 0o077
        ):
            raise AssertionError("bootstrap state changed across service restarts")
        print(result.stdout.strip())
        _prepare_tree_for_removal(root)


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
        'supported_versions = ["4.1.2", "4.2.1"]\n'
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
            "XDG_RUNTIME_DIR": str(directories["runtime"]),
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


def _assert_enabled(systemctl: str, unit: str) -> None:
    result = subprocess.run(
        [systemctl, "--user", "is-enabled", unit], capture_output=True, text=True
    )
    if result.returncode != 0 or result.stdout.strip() != "enabled":
        raise AssertionError("isolated systemd user service is not enabled")


def _run_private_manager(root: Path) -> None:
    systemctl = shutil.which("systemctl")
    systemd = Path("/usr/lib/systemd/systemd")
    if systemctl is None or not systemd.is_file():
        raise SystemExit("systemctl and /usr/lib/systemd/systemd are required")

    manager_log = root / "state" / "systemd-manager.log"
    manager: subprocess.Popen[bytes] | None = _start_manager(systemd, manager_log)
    try:
        assert manager is not None
        _wait_for_manager(systemctl, manager)
        subprocess.run([systemctl, "--user", "daemon-reload"], check=True)
        subprocess.run(
            [systemctl, "--user", "enable", "--now", "search-arpa.service"],
            check=True,
        )
        app_origin = _app_origin(root)
        _wait_for_health(app_origin, expected=True)
        _assert_active(systemctl, "search-arpa.service")
        _assert_enabled(systemctl, "search-arpa.service")

        subprocess.run(
            [systemctl, "--user", "restart", "search-arpa.service"], check=True
        )
        _wait_for_health(app_origin, expected=True)

        subprocess.run([systemctl, "--user", "stop", "search-arpa.service"], check=True)
        _wait_for_health(app_origin, expected=False)
        _assert_enabled(systemctl, "search-arpa.service")
        _stop_manager(systemctl, manager)

        manager = _start_manager(systemd, manager_log)
        _wait_for_manager(systemctl, manager)
        _wait_for_health(app_origin, expected=True)
        _assert_active(systemctl, "search-arpa.service")
        _assert_enabled(systemctl, "search-arpa.service")

        subprocess.run(
            [systemctl, "--user", "disable", "--now", "search-arpa.service"],
            check=True,
        )
        _wait_for_health(app_origin, expected=False)
        _stop_manager(systemctl, manager)
        manager = None
        print(
            json.dumps(
                {
                    "lifecycle": [
                        "enable-and-start",
                        "health",
                        "restart",
                        "stop",
                        "manager-restart",
                        "enabled-unit-autostart",
                        "disable-and-stop",
                    ],
                    "app_port": _port_from_origin(app_origin),
                    "bootstrap_secret_mode": "0o600",
                    "upstream_origin": "synthetic unreachable loopback port",
                },
                sort_keys=True,
            )
        )
    finally:
        if manager is not None:
            try:
                subprocess.run(
                    [systemctl, "--user", "disable", "--now", "search-arpa.service"],
                    check=False,
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                    timeout=5,
                )
                _stop_manager(systemctl, manager)
            except (subprocess.TimeoutExpired, OSError):
                manager.terminate()
                manager.wait(timeout=5)


def _start_manager(systemd: Path, log_path: Path) -> subprocess.Popen[bytes]:
    log_file = log_path.open("ab")
    try:
        manager = subprocess.Popen(
            [str(systemd), "--user", "--log-target=console"],
            stdout=log_file,
            stderr=subprocess.STDOUT,
        )
    finally:
        log_file.close()
    return manager


def _wait_for_manager(systemctl: str, manager: subprocess.Popen[bytes]) -> None:
    deadline = time.monotonic() + 10
    while time.monotonic() < deadline:
        if manager.poll() is not None:
            raise RuntimeError("private systemd user manager exited during startup")
        result = subprocess.run(
            [systemctl, "--user", "show-environment"],
            capture_output=True,
            text=True,
        )
        if result.returncode == 0:
            return
        time.sleep(0.1)
    raise TimeoutError("private systemd user manager did not become ready")


def _stop_manager(systemctl: str, manager: subprocess.Popen[bytes]) -> None:
    subprocess.run(
        [systemctl, "--user", "exit"],
        check=False,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    manager.wait(timeout=10)


def _app_origin(root: Path) -> str:
    config_path = root / "config" / "search.arpa" / "config.toml"
    for line in config_path.read_text(encoding="utf-8").splitlines():
        if line.startswith("allowed_origins ="):
            return line.split('"', 2)[1]
    raise RuntimeError("isolated app origin is missing from test configuration")


def _port_from_origin(origin: str) -> int:
    return int(origin.rsplit(":", 1)[1])


def _prepare_tree_for_removal(root: Path) -> None:
    for directory, subdirectories, filenames in os.walk(root, topdown=True):
        current = Path(directory)
        current.chmod(0o700)
        for name in subdirectories:
            child = current / name
            if not child.is_symlink():
                child.chmod(0o700)
        for name in filenames:
            child = current / name
            if not child.is_symlink() and stat.S_ISREG(child.lstat().st_mode):
                child.chmod(0o600)


if __name__ == "__main__":
    main()
