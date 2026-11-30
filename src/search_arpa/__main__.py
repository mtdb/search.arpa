"""Command-line entry point."""

from __future__ import annotations

import argparse
import asyncio
import sys

import uvicorn

from search_arpa.config import load_config
from search_arpa.doctor import diagnose
from search_arpa.main import write_bootstrap_secret


def main() -> None:
    parser = argparse.ArgumentParser(prog="search-arpa")
    commands = parser.add_subparsers(dest="command", required=True)
    secret_command = commands.add_parser(
        "init-secret", help="create or rotate the local login secret"
    )
    secret_command.add_argument(
        "--reset", action="store_true", help="replace an existing secret"
    )
    commands.add_parser("serve", help="run the local application")
    commands.add_parser(
        "doctor", help="run read-only configuration and compatibility checks"
    )
    args = parser.parse_args()

    if args.command == "init-secret":
        token = write_bootstrap_secret(reset=args.reset)
        print("Save this one-time login secret:")
        print(token)
        return

    config = load_config()
    if args.command == "doctor":
        checks = asyncio.run(diagnose(config))
        for check in checks:
            print(f"{check.status.upper():7} {check.name}: {check.detail}")
        if any(check.status == "error" for check in checks):
            sys.exit(1)
        return

    uvicorn.run(
        "search_arpa.main:create_app",
        factory=True,
        host=config.server.host,
        port=config.server.port,
        access_log=False,
    )


if __name__ == "__main__":
    main()
