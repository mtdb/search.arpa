# search.arpa

`search.arpa` is a local-first search UI for a verified sist2 SQLite service.
It includes an authenticated minimal homepage, lexical results, MIME and tag
facets, image gallery, bounded previews, downloads, cursor pagination, and an
opt-in two-step Trash workflow for explicitly mapped files on the verified
sist2 contract. Image content search uses a locally configured CLIP encoder.
The Settings dialog stores navigation, page size, and file-selection visibility
preferences in the browser's local storage.

Search queries accept MIME filters such as `invoice mime:application/pdf`,
`mime:image/png,image/jpeg`, and `mime:image/* -mime:image/gif`. Filters match
the available MIME facets; exclusions take precedence. Quoted operators are
treated as search text.
The tested upstream contracts are sist2 `4.1.2` and `4.2.1` with SQLite; see
[the recorded contract](docs/upstream-contract.md).

## Requirements

- Python 3.13 and [uv](https://docs.astral.sh/uv/)
- Node.js 24 and pnpm 12.18.0 for the frontend build
- sist2 4.1.2 or 4.2.1 using SQLite, for the currently enabled search adapter
- [RepoWise](https://pypi.org/project/repowise/) for the full quality gate

## Local setup

```sh
uv sync --locked
pnpm --dir frontend install --frozen-lockfile
pnpm --dir frontend run build
```

The frontend build writes local assets to `src/search_arpa/static`; the Python
app serves these assets from the installed package. Production needs no Node
process. Generated assets are intentionally not committed.

Copy [the example configuration](deployment/config.example.toml) to
`$XDG_CONFIG_HOME/search.arpa/config.toml` (normally
`~/.config/search.arpa/config.toml`). Set `sist2.base_url` to the owner's own
service and list that exact origin in `sist2.allowed_origins`. This project has
not accessed or verified any owner instance; the default is loopback port 4090.

Create a local login secret once and save the printed value in a password
manager:

```sh
uv run python -m search_arpa init-secret
uv run python -m search_arpa serve
```

The secret file is stored under `$XDG_STATE_HOME/search.arpa/` (normally
`~/.local/state/search.arpa/`) with restrictive permissions. Open
`http://127.0.0.1:8765`. Reset the secret with
`uv run python -m search_arpa init-secret --reset`.

For development, run the backend in one terminal and `pnpm --dir frontend dev`
in another. Vite uses `127.0.0.1:5173`; add that exact origin to
`server.allowed_origins` while developing, and remove it for the normal
single-origin deployment.

## Tests and quality

```sh
UV_CACHE_DIR=/tmp/search-arpa-uv-cache ./scripts/quality.sh --fast
SEARCH_ARPA_SIST2_FIXTURE_URL=http://127.0.0.1:14091 \
SEARCH_ARPA_SIST2_FIXTURE_CONTAINER=search-arpa-m0-sist2 \
SEARCH_ARPA_SIST2_FIXTURE_ROOT="$FIXTURE" \
uv run pytest tests/integration/test_sist2_contract.py -q
```

The contract tests require all three explicit fixture variables. Otherwise,
they skip and do not count as real integration passes.
`SEARCH_ARPA_SIST2_FIXTURE_VERSION` and
`SEARCH_ARPA_SIST2_FIXTURE_IMAGE_DIGEST` select the upstream version and the
pinned image digest under verification; they default to `4.1.2` and its digest.
Run the same suite once per supported version with a separate isolated fixture,
digest, and loopback port. See the reproduction and required Docker isolation
checks in [`docs/upstream-contract.md`](docs/upstream-contract.md). Python API
tests use clearly labeled synthetic HTTP mocks.

For deterministic full checks on a committed feature branch:

```sh
./scripts/quality.sh --full --base main
```

The fast gate also runs the frontend unit suite, Biome, TypeScript, and the
production frontend build. The full gate runs deterministic RepoWise health,
security, and doc-drift checks.

## Current limits

- An upstream mismatch disables search; only the pinned `4.1.2` and `4.2.1`
  SQLite contracts are enabled.
- The app refuses upstream redirects. Archive-member previews and downloads
  are disabled.
- A thumbnail on sist2 `4.1.2` was labeled JPEG while containing WebP bytes;
  the app sniffs and serves the actual WebP MIME.
- No compatible CLIP model was present in the fixture, so Visual mode remains
  capability-gated until the matching local ONNX encoder and tokenizer paths
  are configured. The app serves these files from authenticated local API
  routes and does not download them during searches.
- Trash is available only when an operator explicitly enables a writable index
  mapping, runs as an unprivileged user, and has GIO available. The example
  configuration keeps mappings read-only. Filesystems and sist2 versions
  outside the tested contract remain unsupported for Trash; see
  [installation](docs/installation.md).
- The Status panel can run one fixed operator-configured refresh wrapper or
  reconcile known stale references after a refresh. No command is configured by
  default; reconciliation makes bounded read-only `/fts/d/{sid}` checks.
  Automated refresh is unimplemented. The example systemd unit passed
  install/enable and lifecycle checks in a private temporary user manager; the
  host's user manager and login configuration were not modified.
- The current product license has not been selected.

See the [implementation specification](docs/IMPLEMENTATION_SPEC.md),
[installation notes](docs/installation.md),
[security model](docs/security.md), and
[acceptance record](docs/acceptance.md),
[current limitations](docs/limitations.md).

### Large Files

Choose Large Files to browse indexed files of at least 100 MB, sorted by size. Use the threshold buttons or existing filters to narrow the results. Results reflect the most recent index, and available preview and Trash actions follow the same rules as search.
