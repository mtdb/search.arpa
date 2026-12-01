# Installation and owner configuration

## Build and run

Use Python 3.13, uv, Node 24, and pnpm 12.18.0. From the repository:

```sh
uv sync --locked
pnpm --dir frontend install --frozen-lockfile
pnpm --dir frontend run build
uv run python -m search_arpa init-secret
uv run python -m search_arpa serve
```

The frontend build places static files in `src/search_arpa/static`; these files
are included in the wheel. The running app serves those local files itself. It
does not use a CDN or a production Node process.

## Configure your own sist2 independently

The implementation work did not inspect or connect to the owner's running
service. To connect it after installation:

1. Copy `deployment/config.example.toml` to
   `$XDG_CONFIG_HOME/search.arpa/config.toml` (usually
   `~/.config/search.arpa/config.toml`).
2. Set `sist2.base_url` to the exact origin of the owner's sist2 web service.
   Add that same origin to `sist2.allowed_origins`; the strict config rejects
   any origin that is not explicitly listed.
3. Keep the web service reachable only on loopback or a private container
   network. The app supports the tested sist2 versions listed in
   `sist2.supported_versions`, currently `4.1.2` and `4.2.1`, with the SQLite
   backend. A mismatch is shown as incompatible and lexical search remains
   disabled until an isolated compatibility fixture verifies the other version.

   The key is a list, not a single string. If an existing configuration still
   has the retired `supported_version = "4.1.2"` key, replace it:

   ```toml
   [sist2]
   supported_versions = ["4.1.2", "4.2.1"]
   ```

   The strict configuration rejects the old key instead of ignoring it. Add a
   version only after building a separate isolated fixture from that release's
   pinned image digest, running
   `tests/integration/test_sist2_contract.py` with
   `SEARCH_ARPA_SIST2_FIXTURE_VERSION` and
   `SEARCH_ARPA_SIST2_FIXTURE_IMAGE_DIGEST` set to it, and recording the result
   in [`upstream-contract.md`](upstream-contract.md). Editing this list alone is
   not verification.
4. Read the index IDs and roots from that service's `/i` response. If you want
   Trash, map each index to its corresponding host directory in the app
   configuration. `upstream_root` must exactly match the index root reported
   by `/i`; `host_root` is the corresponding absolute path on the machine
   running search.arpa. Example only; replace both values with paths you have
   independently verified:

   ```toml
   [filesystem]
   index_mappings = [
     { index_id = 123456789, upstream_root = "/srv/indexed/", host_root = "/srv/indexed", allow_trash = false },
   ]
   ```

   Keep `allow_trash = false` for read-only mapping. Set it to `true` only
   after verifying that the host path is the same trusted, single-user tree
   that sist2 indexes. Trash is refused when `/i` reports a non-empty
   `rewriteUrl`, because rewritten file serving does not prove a local target
   identity. Trash uses the Linux desktop's GIO Trash; it does not
   permanently delete files. Never map an archive extraction or a different
   directory merely because the paths look similar. GIO's local backend must
   support Trash on that filesystem; keep both the app's HOME and XDG data
   directory on the same filesystem when the volume requires same-filesystem
   Trash. In the synthetic fixture, GIO rejected Trash when HOME was on tmpfs
   even though XDG data was on Btrfs.
5. Start `search.arpa` and sign in with the bootstrap secret created by
   `python -m search_arpa init-secret`.

Run `python -m search_arpa doctor` to check the configured upstream versions,
backend, index roots, path mappings, and local GIO availability. Doctor makes
one read-only `GET /i` request; it does not scan files, test Trash by moving a
file, or run scan/index/refresh commands. A warning for Visual search is
expected until a compatible local inference runtime and model are verified.
The example mapping uses `allow_trash = false`; Trash is available only after
the operator explicitly sets it to `true`, and the tested compatible upstream,
trusted root, unprivileged app user, and GIO backend are present.

The app does not need the sist2 database path and never reads or writes sist2
SQLite files. Manual index refresh is disabled unless you configure
`refresh.command` as an absolute executable plus fixed argument list. That
operator-owned wrapper should run the exact scan/index/restart workflow you
already use for your installation; search.arpa does not invent or discover
those paths. The browser cannot pass a command or arguments, the subprocess
does not use a shell, and the configured timeout is enforced. It runs with the
search.arpa service user's privileges, so configure only a wrapper you trust.
After it exits successfully, the app checks `/i` compatibility. If a filesystem
mapping exists, the UI can then reconcile known stale IDs. `doctor` never runs
the refresh command.

Example opt-in after you have created and reviewed a wrapper:

```toml
[refresh]
command = ["/home/user/.local/bin/search-arpa-refresh"]
working_directory = "/home/user"
timeout_seconds = 1800
```

Do not put per-request data or credentials in command arguments. Do not expose
the owner's web service to the LAN or Internet for this app.

The app binds to `127.0.0.1:8765` by default. The default browser origin is
`http://127.0.0.1:8765`. No hostname registration or `/etc/hosts` edit is
performed. During frontend development only, allow the Vite origin
`http://127.0.0.1:5173` in `server.allowed_origins`.

### Optional loopback port-80 proxy

If you want to open the app as `http://search.arpa`, you can optionally use the
systemd socket-activated proxy examples
[`deployment/search-arpa-proxy.socket.example`](../deployment/search-arpa-proxy.socket.example)
and
[`deployment/search-arpa-proxy.service.example`](../deployment/search-arpa-proxy.service.example).
This proxy listens only on IPv4 loopback (`127.0.0.1:80`) and forwards to the
app's default `127.0.0.1:8765`; it does not register the hostname. Configure
`search.arpa` to resolve to loopback separately. The app's strict origin
allowlist must include the portless origin `http://search.arpa` exactly; do not
substitute `http://search.arpa:80`.

Install both example files as system units under
`/etc/systemd/system/search-arpa-proxy.socket` and
`/etc/systemd/system/search-arpa-proxy.service`, then reload systemd and enable
only the socket:

```sh
sudo systemctl daemon-reload
sudo systemctl enable --now search-arpa-proxy.socket
```

Do not enable the service directly. `systemd-socket-proxyd` starts on incoming
connections and remains active while connections are open; after its last
connection closes, it stops after the socket's configured idle timeout (the
systemd default is 2 minutes). The socket remains listening and starts the
proxy again on the next connection. Port 80 may require administrative
privileges to bind; the socket unit is managed by the system systemd manager,
while the proxy service itself has no extra capabilities.

To roll back, stop and disable the socket, then remove the two installed unit
files and reload systemd:

```sh
sudo systemctl disable --now search-arpa-proxy.socket
sudo rm /etc/systemd/system/search-arpa-proxy.socket /etc/systemd/system/search-arpa-proxy.service
sudo systemctl daemon-reload
```

The example intentionally listens on IPv4 loopback only. If you also need IPv6
loopback, add a separate `ListenStream=[::1]:80` entry and verify that nothing
else is listening on that address and port.

## Start at login

The example user service at
[`deployment/search-arpa.service.example`](../deployment/search-arpa.service.example)
uses the current user's XDG paths and never runs as root. Copy it to
`$XDG_CONFIG_HOME/systemd/user/search-arpa.service`, edit `WorkingDirectory`
and `ExecStart` to the installed environment, then use:

```sh
systemctl --user daemon-reload
systemctl --user enable --now search-arpa.service
systemctl --user status search-arpa.service
```

This unit is a starting point. The example unit passed install/enable,
start/restart/stop, and auto-start after private user-manager restart inside a
temporary systemd manager with isolated config and state. The host's actual
user manager and unit configuration were not modified. Run this command to
repeat the isolated lifecycle check:

```sh
UV_CACHE_DIR=/tmp/search-arpa-uv-cache UV_LINK_MODE=copy uv run python scripts/verify_user_service.py
```

Stop an installed unit with `systemctl --user disable --now
search-arpa.service`. Removing app state is a separate, intentional operator
action; uninstalling search.arpa never removes sist2 or its indexes.

## Development fixture

See [`upstream-contract.md`](upstream-contract.md) for the pinned image digest,
synthetic fixture, isolation checks, HTTP examples, test command, teardown, and
the exact verified compatibility boundary.
