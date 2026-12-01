# Security model

## Current protections

- The app binds to IPv4 loopback by default and accepts only exact configured
  application Host values on every request and exact configured application
  Origins for POST requests. It does not enable CORS or trust forwarded
  headers.
- API data requires the local login. Sessions use signed, HttpOnly,
  SameSite=Strict cookies. Login requires the exact configured Origin; all
  authenticated POST APIs require a session-bound CSRF token.
- Bootstrap secrets are generated locally and stored under the XDG state
  directory with mode 0600; the parent directory is mode 0700. Uvicorn access
  logging is disabled so URL queries are not written to access logs.
- The upstream URL is trusted local configuration and must match an explicit
  origin allowlist. HTTPX does not follow redirects. Timeouts and media response
  limits are bounded.
- Search result references are HMAC signed and tied to the current browser
  session. Browser requests cannot submit arbitrary upstream URLs or paths.
- Upstream highlights are parsed into plain text segments. React renders those
  as text nodes; no upstream HTML is passed to `innerHTML`.
- Preview allows generated raster thumbnails and bounded UTF-8 plain text.
  Other file types are attachments. HTML, SVG, scripts, and PDF content are
  never embedded on the app origin.
- CSP, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, and
  `Cache-Control: no-store` are set. No analytics, remote fonts, or service
  worker are used.
- Native open/reveal and arbitrary filesystem paths are not exposed by the app
  API. Refresh is unavailable unless trusted local configuration supplies an
  absolute executable and fixed arguments. The authenticated endpoint uses
  `exec`, no shell, discards command output, and applies a configured timeout;
  the browser cannot choose the executable, arguments, or working directory.
  The command runs with the service user's privileges. The authenticated
  reconcile route checks stored document IDs against the fixed upstream
  `/fts/d/{sid}` route and clears a stale marker only after a 404. Trash is
  available only for explicitly writable mappings after the tested M3 safety
  gate. The browser submits signed references; it cannot choose a local path.

## Limits and deployment cautions

The session cookie signing key is currently derived from the bootstrap secret;
rotating the secret logs out existing sessions and invalidates references.
Rate limiting is in-memory and local to one process. The app assumes a trusted
single OS user and does not protect against that user's other processes or a
compromised browser. Loopback HTTP is not encrypted against local processes.

The adapter proxies only a known signed document ID to the fixed upstream
service, but the upstream can still be configured with rewrite behavior. The
adapter refuses redirects and does not forward credentials. Configure sist2
with private access controls independently; this app does not secure a
separately exposed sist2 UI.

The M3 path resolver rejects unmapped/unsafe file paths, archive members,
symlinks, hard links, special files, root execution, and group/world-writable
mapped trees. Local Trash mappings also refuse indexes with a non-empty
`rewriteUrl` in `/i`; the upstream may still use rewrite behavior for read-only
file serving, and the app refuses redirects. Prepare re-fetches the upstream
document and captures filesystem identity; commit consumes a session-bound
short-lived intent and idempotency key, re-fetches the document, rechecks
identity, then invokes GIO's local VFS backend with an argv array. This avoids
using the desktop session bus and
refuses filesystems that local GIO cannot Trash. An owner-only journal records
outcomes and treats interrupted operations as unknown instead of retrying. A
real isolated integration test covered the
configured sist2 mapping, confirmation API, GIO move into private synthetic
Trash on the same supported filesystem, and stale-result suppression. Unit
tests additionally cover path rejection, journal scoping/recovery, and a real
GIO move in a temporary fixture.
This is not the complete M3 acceptance set and does not verify all desktop or
mount configurations.

GIO accepts a path rather than an identity-conditioned file descriptor. The
identity is rechecked immediately before the call, but concurrent hostile
renames remain a documented race; supported operation requires a trusted
single-user directory tree.
