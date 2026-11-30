# search.arpa

Local files search UI powered by sist2. The repository is currently a
pre-development scaffold; see [the implementation specification](docs/IMPLEMENTATION_SPEC.md).

## Requirements

- Python 3.13 and [uv](https://docs.astral.sh/uv/)
- Node.js 24 and pnpm 12.18.0
- [RepoWise](https://pypi.org/project/repowise/) for Git hooks and the full gate

## Setup

```sh
uv sync --locked
pnpm --dir frontend install --frozen-lockfile
uv tool install repowise==0.60.1
uv run pre-commit install --install-hooks
uv run pre-commit install --hook-type pre-push
```

Commit both `uv.lock` and `frontend/pnpm-lock.yaml` when dependencies change.
The frontend currently contains tooling configuration only; there is no app,
frontend build, or browser test suite yet.

## Quality

```sh
./scripts/quality.sh --fast
./scripts/quality.sh --full --base main
```

The fast gate runs Ruff, mypy, pytest, Biome and TypeScript. The full gate also
runs deterministic RepoWise health, security and documentation drift checks on
the complete change, including frontend files. Run it on a feature branch with
committed changes and a clean working tree. Set `BASE` or pass `--base` when the
default branch has another name. Hooks are local and must be installed in each
clone. CI runs the fast gate on pushes and pull requests and the full gate on
pull requests. Extend these gates with frontend tests and build when introduced.

## Agent instructions

`AGENTS.md` describes the quality rules for coding agents. OpenCode can connect
to RepoWise using the portable configuration in `opencode.jsonc`.
