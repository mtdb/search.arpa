# search.arpa — Implementation specification

**Status:** implementation-ready proposal, subject to the upstream compatibility gate  
**Audience:** Codex or another autonomous software engineering agent  
**Target:** single-user Linux desktop, local-first web application  
**Revision:** 1.2 — November 30, 2026

## 1. Mission and instructions to the implementation agent

Build `search.arpa`, a fast, beautiful, minimal personal search engine and file-management interface powered by an existing sist2 installation. Think of the early Google homepage and search results, combined with a modern image gallery and safe desktop file actions. The owner already runs sist2 successfully. Do not replace it, fork it, or require the owner to rebuild their index just to use this application.

Deliver a working repository, not another plan, a mock-only UI, or a pile of scaffolding. Work in small verified vertical slices. Investigate and pin the upstream release used by the disposable fixture before writing adapters; record the evidence and tested version. Never invent upstream endpoints, request fields, response fields, document identifiers, supported query semantics, or model assets. Where this specification proposes an internal API, implement that API yourself; do not confuse it with sist2's internal HTTP API.

Safety is a release gate: develop and test destructive operations against synthetic files in a disposable directory, never against the owner's actual indexed files. Do not launch rescans, change configuration, install system packages, alter `/etc/hosts`, or perform operations on production data without explicit owner authorization. Do not claim a test passed unless it ran. If real upstream or graphical desktop integration cannot be exercised, report that as unverified and keep the affected feature disabled by default.

**Development data boundary:** Do not connect to, discover, inspect, query, scan, or use the owner's existing sist2 service, indexes, configuration, credentials, personal files, or model assets, even read-only. Do not use existing localhost services as fixtures. Create a separate pinned sist2 instance with a synthetic corpus, isolated indexes, configuration, ports and temporary HOME/XDG directories; verify that its paths and endpoint belong to the fixture before testing. Use only synthetic or appropriately licensed assets and synthetic credentials, including in screenshots, logs, captures, tests and documentation. Never copy personal data into the repository or artifacts. Owner-provided production connection details alone do not authorize accessing that instance during implementation; any future access requires a separate explicit instruction. Provide setup instructions so the owner can independently connect their instance later.

If provisioning a real disposable fixture or an optional dependency is blocked, continue independent implementation using clearly labeled synthetic mocks and available public upstream evidence. Record the blocker and reproduce steps; do not claim the real integration gate passed, enable unverified mutations, or call the release fully accepted. Do not stop the whole project solely because personal data or the owner's instance is unavailable.

Follow the existing root `AGENTS.md`, `pyproject.toml` and quality gates throughout implementation. Use feature branches, commits and the required full gate; do not replace existing rules. Apply deterministic RepoWise health, security and doc-drift checks to Python and frontend changes.

Prefer the simplest working solution. Build a modular monolith, not microservices. Use sist2 as the source of truth for indexed content. Use the filesystem as the source of truth for current file existence and identity. The application owns its preferences, session state and operation journal only.

## 2. Product definition and scope

### 2.1 Primary user stories

- I open the browser, see a calm, almost empty homepage and search for a filename, phrase or topic without knowing where the file lives.
- I see useful snippets, filenames, paths, file types, dates, sizes and tags where upstream provides them.
- I search for `playa` and switch to a semantic image mode to find visually relevant photos, even when filenames contain no useful words. Spanish quality depends on the installed model; disclose limitations rather than silently substituting a model.
- I can restrict results by type, index, path, dates, size and tags when supported by my backend.
- I can select individual files, shift-select a range or select the currently displayed page, then send those exact files to the Linux desktop Trash after reviewing a confirmation.
- I can see partial failures, recover trashed files through my normal desktop Trash, and keep searching without stale results reappearing.
- When the separate `sist2-script-presidio` plugin becomes available, I can filter by its PII tags without installing a new analyzer inside search.arpa.
- I can keep the original sist2 UI and administration workflow available for advanced configuration and diagnostics.

### 2.2 MVP must include

1. Minimal homepage, textual search, results, image gallery and keyboard-friendly navigation.
2. Real sist2 HTTP integration, capability detection and an explicit supported-version contract. SQLite/FTS is the first target using the disposable fixture. Add an Elasticsearch adapter only after its contract is independently verified with a disposable fixture. Do not migrate the owner's backend automatically.
3. Search controls, stable pagination, safe snippets, metadata, thumbnails, read-only previews and download/open-in-browser for supported files.
4. CLIP text-to-image query support when an appropriate model is installed. The non-ML search path must work without CLIP or any model download.
5. Selection and a two-step batch Trash operation on eligible regular files. No irreversible delete endpoint.
6. Persistent reconciliation journal and a manual refresh/reconcile control; optional automated refresh only through a verified, explicitly configured upstream workflow.
7. Generic tag filters and optional privacy filter driven by PII tags already present upstream.
8. Native Linux user-service deployment; safe default configuration, local-only access, no telemetry, tests and documentation.

### 2.3 Explicitly out of scope for MVP

Building an indexer, directly accessing or mutating sist2 SQLite files, a new vector database, independent OCR, running Presidio inside the UI application, scanning arbitrary directories, replacing sist2-admin, training models, RAG/chat, automatic cleanup, permanent deletion, recursive directory deletion, editing archive contents, LAN/public access, multi-user accounts, cloud sync, browser extensions and mobile apps. Move/rename, integrated restore, duplicate detection, hybrid ranking, SBERT text semantics and a dedicated privacy dashboard are follow-up features. Do not implement speculative endpoints for deferred features. Responsive layout is required but mobile-native behavior is not.

## 3. Upstream investigation — mandatory Gate 0

Create a disposable fixture from a supported sist2 release pinned to an immutable version or commit. Use its own synthetic corpus, index and configuration, and document reproducible setup and teardown. Never connect to the owner's instance to discover its version or configuration. Prefer release tags and immutable commits over `master` in implementation notes.

Read the upstream repository, documentation, release notes, HTTP router (`src/web/serve.c`), matching request parsing/query code, and the original Vue client's API calls, state, search builders and ONNX code under `sist2-vue/`. Use the original UI's network requests on a synthetic fixture to establish request/response parity. Review the CLIP user script and its model metadata. Verify whether model/tokenizer assets are bundled or externally loaded. Do not expose actual document content in captured traffic or commit production captures.

Public-source observations at specification time (not a tested contract for the owner's installation):

| Route or facility | Intended use | Verification required |
|---|---|---|
| `/i` | index and backend metadata, available models | authentication, version, index identifiers, model shape; never assume host roots are provided |
| `/status` | service status | method, schema and semantics |
| `/fts/search` | SQLite search | body, sorting, cursor, filters, excerpts, counts, vector query shape |
| `/fts/d/*` | SQLite document lookup | identifier encoding, nested documents, deleted/missing behavior |
| `/fts/paths`, `/fts/mimetypes`, `/fts/dateRange`, `/fts/tags`, `/fts/suggestTags` | SQLite filters/suggestions | actual methods, route availability and filtering behavior |
| `/es` | Elasticsearch search proxy | only if targeting ES; request/response, safe document lookup and filters |
| `/f/*`, `/t/*`, `/p/*` | originals, thumbnails, transcoded images | method, range support, redirects, MIME, auth, archive behavior |
| `/e/*/*`, `/tag/*` | vectors, tags | optional; inspect before use, do not mutate tags in MVP |

The current upstream source conditionally exposes scan-root information in debug builds. Treat the root as unavailable/untrusted for authorization. Configure host path mappings explicitly, especially for Docker volumes. The original file-serving route can redirect via `rewrite_url` or resolve archive members; neither behavior grants authority to delete the backing file.

Deliver `docs/upstream-contract.md` containing fixture-tested version and commit, backend, route/method/body/response examples with synthetic data, ID composition and encoding, sort and cursor behavior, exact totals availability, filters, document lookup, root and relative path semantics, archive/member detection, auth, model dimensions/tokenizer/normalization, index refresh behavior, known gaps, and upstream source permalinks. Include a small reproducible fixture and contract tests. Record the license of any reused code/assets/models; sist2 core is GPL-3.0, so prefer independently implemented adapters based on protocol behavior over copying code. If copying is needed, assess obligations and preserve required notices before distribution.

**Gate 0 exit:** actual HTTP search and one document lookup/preview work against a disposable real index. Verify the minimum safe path-resolution fields before enabling any file action. If the API cannot reliably distinguish archive members or determine file identity/path, keep mutations unavailable for those records. Versions and configurations not verified against a disposable fixture require a clear compatibility warning and read-only defaults, not speculative destructive support.

## 4. Architecture

```mermaid
flowchart TD
    B[Browser: search.arpa UI] --> A[Same-origin FastAPI application]
    A --> S[Sist2 HTTP adapter]
    S --> U[Existing sist2 web service]
    U --> I[Existing indexes and thumbnails]
    A --> F[Local file operations service]
    F --> T[Linux desktop Trash / filesystem]
    A --> J[Application SQLite: journal and settings]
    A --> R[Refresh coordinator: configured upstream workflow]
    R --> U
    B -. optional local query inference .-> M[Verified CLIP text encoder]
    M -. or server-side inference .-> A
```

The browser talks only to the application's own origin; it never needs credentials for sist2 or arbitrary filesystem access. A single FastAPI process serves the built frontend and normalized API in production. The search adapter is the sole location for upstream protocol knowledge. A file manager resolves only known indexed records and uses a separate privileged-by-user (never root) filesystem path; sist2 may remain in Docker with read-only document mounts. The refresh coordinator invokes only explicitly configured, fixed jobs. Upstream remains unchanged and may be independently upgraded after compatibility tests.

### 4.1 Technology choices

| Layer | Preferred technology |
|---|---|
| UI | React, TypeScript (strict), Vite; pnpm and Biome |
| Styling | Tailwind CSS; a small subset of shadcn/ui or accessible headless primitives; system fonts |
| Query state | TanStack Query; URL state and local React state for selection (Zustand only if warranted) |
| Backend | Python 3.13+, uv, FastAPI, Pydantic, HTTPX, Uvicorn; existing Ruff and strict mypy settings |
| App persistence | Python sqlite3, migrations, one app-owned database |
| Trash | GIO or Send2Trash, selected after testing on target Linux; never fall back to unlink |
| Optional CLIP inference | exact upstream model via ONNX Runtime Web or native ONNX Runtime, selected at Gate 2 |
| Tests | pytest, HTTPX mock transport, Vitest, Testing Library, Playwright |
| Deployment | native `systemd --user`, local static frontend, XDG config/state/cache dirs |

Keep the root `pyproject.toml`, `uv_build` and `src/search_arpa` package; use the existing `tests/` tree. Commit `uv.lock` and `frontend/pnpm-lock.yaml`, pin Node/pnpm and frontend tooling, and use frozen installations in CI. Use lockfiles and reproducible builds. Avoid an extra runtime Node process in production, Redis, PostgreSQL, Elasticsearch provisioning, Celery, Docker for the new app by default, and external CDN assets. Python/React are suggested choices; a change requires a documented reason. Keep the app lightweight when idle.

## 5. UX and visual design — a search engine, not a dashboard

### 5.1 Brand and design language

Product name and wordmark: `search.arpa` (lowercase). Original visual identity, not a copied Google logo or proprietary icons. Early Google inspiration means abundant whitespace, prominent central input, restrained links, fast navigation, almost no decorative chrome. No landing-page marketing, gradients, hero artwork, oversized cards, sidebar on home, charts, animated backgrounds or AI chat widgets. Prioritize information density on results, simplicity on the home page. Use one subdued blue accent, neutral gray text, white/off-white background, clear focus states, subtle 1px borders and modest corner radii. Use local system fonts, no Google Fonts or external network assets. Dark mode is optional after the light theme is polished.

### 5.2 Home (`/`)

```text
                                               Settings   Status


                            search.arpa

                  [ Search your local files...              ]

                         [ Search ]    [ Images ]

                       Private. Local. Yours.


                    Powered by sist2 · Local only
```

Center the primary search form horizontally, slightly above vertical center. On desktop use a roughly 560–680px search input with comfortable 44–48px height. Autofocus when appropriate; Enter submits; `/` focuses search when not editing; Esc clears a focused input or closes an active dialog. The status indicator should be unobtrusive and show a helpful message if sist2 is unreachable. Never show a fake indexed document count or a fake connected state. An empty query must not dump the entire corpus; a deliberate filter-only browse may be supported with a clear action. Do not implement remote autocomplete or persistent search history in MVP.

### 5.3 Results (`/search`)

```text
 search.arpa   [ contract rental                         ] [Search]
              All     Documents     Images     Privacy
 -----------------------------------------------------------------
  24 results (if known)                   Filters     Sort     View
  [ ] Select this page

  [ ]  Rental agreement.pdf
       ~/Documents/Home · PDF · 1.2 MB · 2025-02-14
       ... relevant text excerpt with highlighted match ...
       [pii.contact.email]              Preview  More

  [ ]  ...
 -----------------------------------------------------------------
                        Previous    Next
```

The wordmark returns home, the search bar remains prominent and tabs update URL state without losing the query. For general results use a compact vertical list: title, path, one or two lines of excerpt, metadata and tags. Use thumbnail only where useful. A result title opens a safe preview or original download depending on type. Avoid a dense dashboard of cards. Show explicit filename-versus-content matches only if known upstream. Use text nodes and safely parsed highlighting, never raw `innerHTML` from upstream.

Filters: collapsible popover/drawer with index, file kind/MIME, path, tags, modified date and size, plus a clear-all action. Only enable verified backend filters. Explicitly explain unknown totals or approximate counts. A list/grid toggle can be offered where it adds value. `All` uses lexical search, not an unimplemented cross-modal fusion. Documents are lexical filtered results; Images has explicit Text and Visual modes, with Visual available only when a compatible model exists. A future semantic document mode is capability-gated and not necessary for release.

Use cursor pagination where upstream uses search-after; never emulate arbitrary page jumps by scanning the entire index. Keep back/forward navigation and query/filter state in the URL; selection is transient and clears on query/filter/sort/mode change. Query URLs can remain in browser history: document this and use `Referrer-Policy: no-referrer`. Do not log or persist queries separately. Use skeletons only during genuine loads, an empty state with practical suggestions, distinguish syntax errors from backend unavailability, cancel stale requests, and prevent older responses overriding newer queries.

### 5.4 Image gallery

Use a responsive grid, consistent thumbnail cells, lazy loading, compact filenames, optional size/date and visual score only if it is meaningful. No fabricated percentages of confidence. Keep selection boxes visible on keyboard focus, hover and selection; ensure they remain discoverable without hover. Clicking thumbnail previews, clicking checkbox selects. Preview has previous/next navigation, Escape to close, metadata and an explicit action menu. Images are requested through the app's controlled media endpoints, not upstream external redirects. Gracefully handle missing thumbnails, unsupported formats and invalid model configurations.

### 5.5 Selection and actions

Use one shared selection model across list and grid. Checkbox per eligible file, select current visible page, deselect all, shift-click contiguous range within the current page. If selection persists across pagination, show the exact selected total, allow inspection/removal of selected entries, and cap batch size. Never offer 'select all N results' in MVP. Changing query, filters, sort or search mode clears selection (announce it accessibly). Distinguish selected count from eligible count and byte total from estimated disk space reclaimed (hard links and Trash mean bytes are not necessarily freed).

A sticky compact action bar appears only with selections: count, total known bytes, Clear, Send to Trash. Review modal lists every intended item (scrollable), mapped local path, ineligible items and reasons; confirmation requires a separate user action. Do not offer destructive keyboard shortcuts without confirmation. Result menu: Preview, Download, Open with default app, Reveal in folder (native actions capability-gated), Trash. Do not call native open for executable files or auto-open results. Always allow a safe download instead. Once a batch completes, show actual successes and failures per item with a link/instruction to open system Trash; no fake Undo. Integrated restore may be added only with a tested stable Trash item identity and collision-safe restoration.

### 5.6 Privacy view, settings and accessibility

Privacy tab is a filter over existing `pii.*` tag data. With no specific PII tag selected, search all files below the `pii` tag root; selecting a tag narrows the results. If the plugin is not installed or tags are absent, show 'No PII tags available; detection coverage is unknown', never 'No sensitive files'. Optionally group known prefixes such as `pii.identity`, `pii.contact`, `pii.financial`; verify the separate plugin's emitted tags and sist2 hierarchical representation. Do not show raw sensitive values as badges. Standard result snippets may contain PII; consider suppressing snippets in privacy mode by default, with explicit reveal, but do not claim this is anonymization.

Settings/status: upstream connection, tested version, selected backend, available models, index list, configured read/write capability and pending refresh status. Do not expose credentials or allow arbitrary upstream URLs or writable roots through the browser. These remain local operator configuration. Provide semantic HTML, keyboard tab order, accessible names, focus trapping/return in dialogs, visible focus, sufficient contrast, aria-live for status and operation results, and reduced-motion support. Target desktop 1280px+ and functional narrow layout at 375px. Test empty, loading, error, no-model and no-PII states.

## 6. Search provider and internal API

Keep normalized types independent of upstream JSON. A single `Sist2SearchProvider` supports the verified backend; only add additional provider classes when actually needed. Interface: `capabilities()`, `search(request)`, `get_document(ref)`, `list_facets(request)`, `thumbnail(ref)`, `original(ref, range)`, and optional `semantic_search` if that is clearer than a unified search method. Include upstream errors and compatibility mapping in this module only. No public arbitrary proxy path and no generic upstream JSON passthrough.

### 6.1 Proposed application endpoints (not upstream routes)

| Method | Path | Contract |
|---|---|---|
| GET | `/api/health` | app/upstream health, compatibility and feature flags; no secrets |
| GET | `/api/capabilities` | index IDs, backend, filters, verified models, file action availability |
| POST | `/api/search` | normalized lexical or visual search |
| POST | `/api/facets` | supported facet options for a normalized query |
| GET | `/api/files/{ref}` | normalized metadata and action eligibility |
| GET | `/api/files/{ref}/thumbnail` | safe thumbnail stream |
| GET | `/api/files/{ref}/preview` | bounded supported preview or explicit unsupported response |
| GET | `/api/files/{ref}/download` | original attachment when authorized |
| POST | `/api/files/{ref}/open` | optional native action, user-initiated |
| POST | `/api/files/{ref}/reveal` | optional native file manager action |
| POST | `/api/trash/prepare` | validate specific refs, create short-lived confirmation intent |
| POST | `/api/trash/commit` | execute confirmed intent once; per-item outcomes |
| GET | `/api/operations/{id}` | status and partial failures, sanitized |
| GET | `/api/index/status` | pending reconciliation and refresh availability |
| POST | `/api/index/refresh` | enqueue configured verified refresh or return unavailable |
| POST | `/api/index/reconcile` | reconcile pending entries against upstream/current filesystem |

Use strict Pydantic schemas, bounded input lengths/counts, JSON-only mutation bodies, consistent error envelopes (`code`, safe `message`, `request_id`, optional per-item errors), meaningful HTTP statuses and explicit timeouts. Apply limits to search page size (default 30, max 100), batch actions (default max 200), query length, facet counts and request body size. API errors must not contain document text, filesystem secrets or stack traces. Use OpenAPI in development and generate/validate client types; disable or protect interactive docs in production. Do not expose unrestricted admin access.

### 6.2 Example normalized search request

```json
{
  "query": "playa",
  "mode": "visual",
  "filters": {"index_ids": ["photos"], "file_kinds": ["image"], "tags": []},
  "sort": "relevance",
  "page_size": 30,
  "cursor": null,
  "model_id": "verified-model-id"
}
```

`index_ids` and `model_id` are validated identifiers discovered from upstream, not literal defaults. Use `mode: lexical` for general search. Optional filters: path, MIME, size interval, UTC modified interval, tags with documented AND/OR semantics. Map only supported sorts (relevance, name, modified, size) and query behavior. Default to user-friendly literal queries with correct escaping for the chosen backend; if advanced FTS syntax is implemented, make it explicit, validate and show syntax errors. Do not convert arbitrary user text into a raw Elasticsearch DSL or SQL statement.

### 6.3 Normalized result example

```json
{
  "items": [{
    "ref": "opaque-server-validated-reference",
    "index_id": "photos",
    "name": "IMG_2024.jpg",
    "display_path": "Pictures/2024/IMG_2024.jpg",
    "mime_type": "image/jpeg",
    "size_bytes": 4820139,
    "modified_at": "2024-08-15T12:00:00Z",
    "snippet": null,
    "tags": ["holiday"],
    "thumbnail_available": true,
    "archive_member": false,
    "actions": {"trash": true, "open": true, "reveal": true},
    "selection_token": "short-lived-session-bound-identity-token"
  }],
  "next_cursor": null,
  "total": null,
  "total_relation": "unknown",
  "warnings": []
}
```

Fields missing upstream stay null or unavailable; do not infer sensitive metadata. Use stable composite references that preserve index and document identity, validated against upstream. Encode/signed opaque cursor and selection tokens with query/session/version binding and expiry; a cursor cannot be used for a different query. Keep identifiers out of paths where unsafe or use URL-safe encoding. For excerpts return structured highlight segments or parse only a tightly allowed set of markers; no HTML injection. Preserve original ordering and cursor even when journal entries are suppressed; fill pages with a bounded number of upstream fetches and state if results are incomplete. Do not fabricate a corrected total when suppression prevents exact counts.

### 6.4 Original files and previews

Accept only known validated document refs. Upstream base URL is fixed in trusted local config; restrict protocol/host/port, disable redirect following and reject external `rewrite_url` responses. No user-controlled arbitrary URL or headers. Use explicit MIME allowlist for inline previews (safe raster images, escaped plain text, selected PDFs with safe handling); HTML, SVG, scripts, unknown files and executable content must not execute on the application origin. Prefer download for unsupported types. Serve text as escaped text and cap bytes. PDFs may be downloaded or rendered by an isolated/sandboxed preview; avoid same-origin execution of document content. Respect valid single HTTP byte ranges for supported streams if verified; bound memory and response size for previews, stream large downloads. Set `nosniff`, safe Content-Disposition, no-referrer and no-store for sensitive content. Do not expose `/f` as an unrestricted proxy. Validate authorization/mappings for readable records too; archive previews may be available only through a verified non-destructive upstream route, explicitly labeled.

## 7. Semantic image search (CLIP)

sist2 supports embeddings created by user scripts; upstream documentation describes browser-side ONNX inference for query embeddings. The CLIP script indexes image (and potentially video thumbnail) vectors. The query must use the exact compatible text encoder, tokenizer, preprocessing, dimension, normalization and model identity used by the existing indexed image vectors. A different CLIP checkpoint with the same dimension is not interchangeable.

At Gate 2, compare two options: local browser inference using upstream-compatible ONNX/tokenizer assets, or backend inference using a small lazy-loaded ONNX session. Prefer backend inference if the verified assets/tokenizer are straightforward to deploy; otherwise use browser inference to match upstream behavior. Implement only one for MVP. No runtime model fetch from public Internet; installation may download explicit pinned assets with operator consent and checksums/licensing where available. Allow an operator-provided local model directory. Do not silently send queries or images to a cloud service. Limit concurrent inference, enforce timeouts and return a clear unavailable reason for missing/mismatched assets. Do not generate image embeddings again or reindex images from search.arpa.

Record upstream model identifiers and dimensions; compare query vectors against original UI for fixed synthetic phrases, using a documented numerical tolerance and top-k ranking agreement. Test `beach`, `playa`, `snow`, `perro` against a synthetic/licensed fixture of visually distinct photographs. Document model language limitations and test results rather than promising multilingual relevance. If CLIP cannot be made compatible, lexical search and the image gallery still work; Visual mode must be disabled with explanation, and the full semantic MVP acceptance gate remains unfulfilled. Do not label simple tag matches as semantic search.

## 8. Filesystem security and batch Trash — critical design

### 8.1 Trust and mapping

A search hit is not authorization. Configure index ID -> trusted host root mappings (absolute directories) and optional explicit upstream-root-to-host prefix mappings for containerized installs. Use a read allowlist and a separate, narrower writable allowlist, both default-deny for unmapped indices. Prefer restricting read results to configured indices rather than exposing the whole upstream index accidentally. Check system ownership and file permissions as well as app policy. Require the original record to be a genuine regular file with a verified path representation and no archive/embedded/virtual/remote/rewrite ambiguity. Never treat a ZIP member as permission to trash the ZIP itself. Refuse directory operations, symlinks (including ancestor symlinks within the mapped root), special files, ambiguous path encodings, traversal, mount changes, and hard links for destructive operations in MVP (unless a later policy explicitly permits them). Do not accept arbitrary paths, globs, shell commands, URLs, or writable roots from the browser.

Use native path APIs and reject `..`, absolute components where relative paths are expected, NUL, invalid/ambiguous encodings, root escape and prefix lookalikes (`/home/me/docs2` is not inside `/home/me/docs`). Validate roots at startup. Resolve via trusted directory handles and no-follow semantics where practical; use `lstat`/`fstat` and capture device, inode, file type, size, mtime_ns and ctime_ns. Compare identity against the indexed metadata where reliable, and capture identity at selection/result time in a session-bound signed token. If indexed metadata is too stale or coarse to establish the requested file safely, refuse until refreshed or require a new explicit selection with current metadata. Revalidate at prepare and immediately before commit. Reject a changed/replaced file, missing file, permission error or unsupported mount; never act on a new file at the same path by mistake.

Be explicit about TOCTOU: Send2Trash/GIO path-based APIs cannot guarantee atomic identity-conditioned moves against concurrent hostile local renames. Restrict the supported threat model to single trusted OS user and trusted mapped directory trees; refuse directories with untrusted writers or symlink ancestors and minimize the race window. Investigate a safer fd-relative strategy if needed, but do not implement a custom Trash protocol casually. Document residual races and test common rename/replacement cases. Do not claim complete race freedom. Never execute as root or elevate permissions.

### 8.2 Two-stage operation

`POST /api/trash/prepare` accepts a bounded list of `{ref, selection_token}`. Re-fetch authoritative document data, resolve to allowed local paths, deduplicate exact filesystem entries (not merely same name or same content), check current identity, and return an intent ID, expiration, items with eligibility/reason and known bytes. The intent is scoped to the authenticated session and frozen file identities. The UI shows eligible and refused items separately and confirms the eligible subset explicitly; no hidden expansion of selection. Store the prepared intent safely server-side, not raw paths in the browser commit request.

`POST /api/trash/commit` accepts only intent ID and an idempotency key. Acquire an operation lock, atomically mark the intent consumed/start the journal, and process each eligible file with a fresh check. Call GIO/Send2Trash with a verified local path, never shell interpolation. Fail closed if no Trash exists, mount is read-only or backend reports error. Never use `unlink`, `rm`, shred, recursive deletion or copy-and-delete fallback of your own. Limit concurrency; serial file mutations are acceptable. Return per-item `trashed`, `refused`, `failed`, `missing` or `unknown` status, actual totals and safe error reason. Repeating a commit returns existing status, not a second attempt. Expired or altered intents require a new review. Client disconnect must not cause untracked operations; use a bounded durable operation executor or synchronous worker with durable state. Report progress for large batches without promising atomic multi-file success.

### 8.3 Desktop integration and recovery

Use the FreeDesktop Trash behavior provided by a tested library/backend. Do not implement permanent deletion or empty Trash. The OS Trash UI is the recovery mechanism in MVP. Verify that the target file lands in the correct Trash on the same filesystem where supported; document unsupported remote filesystems and cross-device constraints. A successful library call is not proof of successful restoration capability from within the app. Do not promise one-click Undo unless actual restore was implemented and tested. `Open` and `Reveal` are explicit user gestures, implemented with argument arrays (no shell), desktop session/D-Bus available, and safe file-type policy; use a local file URI or file-manager interface that handles spaces, Unicode and leading dashes safely. Fail gracefully on headless sessions.

## 9. Journal, stale results and index reconciliation

Use app-owned SQLite in `$XDG_STATE_HOME/search.arpa/` (default `~/.local/state/search.arpa/`) with permissions 0700 for the directory and 0600 for database and sensitive sidecars. Use transactions, schema migrations, parameterized queries and a single writer or serialized writes. Do not read/write sist2 databases. Store minimum metadata required for operation recovery, not file contents, embeddings, PII values or search history.

Suggested tables: `operation_batches` (id, session scope or ownership, idempotency key, status, timestamps); `operation_items` (operation id, upstream ref, index id, minimal normalized path/identity fields, outcome, error code, timestamps, reconciliation status); `refresh_jobs` (id, affected index IDs, state, retry count, timestamps, safe error code); optional settings/preferences. Use restrictive permissions and bounded retention, with documented cleanup. Store intent tokens server-side or signed/session-scoped; avoid storing plaintext secrets.

Write a durable item intent before calling the OS Trash. Record success afterwards; if the process crashes between the filesystem effect and DB commit, reconcile conservatively on startup. If original is absent and the Trash item cannot be verified, report unknown outcome, suppress only the stale identity as appropriate, and require manual review. Never retry a destructive operation blindly after an uncertain outcome. A returned/recreated file at the same path must not remain hidden: compare identity; do not permanently suppress by path alone. For ambiguous identity, show stale/refreshed warning and disable destructive actions. Handle aliases/index overlap carefully; suppress all known stale references for the same trashed entry, not other files sharing the same content. Test restart and restore behavior.

For successful Trash operations, remove them from current UI immediately and filter stale upstream hits and previews via the journal. Do not rewrite upstream DB rows. Totals may be stale until refresh; label this. Group affected index IDs and debounce refresh requests. By default, manual mode: mark 'index refresh pending', allow the operator's existing scheduled sist2 scan/index workflow to run and offer reconcile. If automated mode is enabled, invoke only a verified existing job or fixed configured argv for the correct index, preserving all scan options, OCR settings, user scripts and backend ingest settings. Do not assume a rescan alone updates the search backend or that it is safe concurrently with sist2-admin. Verify the scan -> user scripts -> search-index update -> reload/restart if needed sequence on the tested release. Never force rebuild, reset Elasticsearch, kill processes, or overwrite existing index files. Use one refresh per configured workflow, timeouts, retries/backoff for refresh only, no parallel writers, and an explicit operator action to resume failed jobs. Do not run arbitrary commands from request payloads.

After the verified refresh, check that upstream no longer returns stale identities and mark reconciled; retire journal entries only when safe. If upstream indexing is still pending or inaccessible, keep suppression and status. Exclude Trash directories and the application's own state/cache from the operator's sist2 scan roots via documented existing configuration; do not silently edit them.

## 10. Local-only web security

Localhost is not authentication. A malicious external webpage, DNS rebinding, CSRF, same-origin injected HTML, or a different OS user may reach a local listener. Bind to `127.0.0.1` by default (optional `::1` only if tested). Do not listen on `0.0.0.0`, publish to LAN or expose upstream admin. Use a single browser origin, exact Host allowlist (including permitted port), reject untrusted forwarded headers, check Origin for mutations and reject unexpected cross-origin requests. No permissive CORS, no GET mutations. Implement authenticated local session for both search and file operations: e.g. a random operator bootstrap secret generated by CLI, entered via local login form, never query string, persisted only as appropriate with restrictive permissions, compared safely. Rotate session on login, expire sessions, use HttpOnly SameSite=Strict cookies, Secure when HTTPS is used, CSRF tokens for mutations, and logout. Do not rely on Host/Origin alone. Rate-limit login and bounded endpoints. Disable unauthenticated access to previews, snippets, models and tags; health may expose only minimal liveness if explicitly required. Do not place long-lived tokens in browser localStorage or log them.

Serve all app assets locally. Use CSP with self-only defaults, no framing, no inline executable upstream content, and only narrowly necessary model/WASM allowances if browser inference is used. Set `X-Content-Type-Options: nosniff`, `Referrer-Policy: no-referrer`, anti-framing policy and no-store for sensitive responses. Validate HTML escaping in paths, names, tags and snippets; no arbitrary URLs in `href`/`src`. Never forward user cookies or Authorization to arbitrary origins; upstream credentials remain server-side. Disable upstream redirect following, use bounded HTTP timeouts and validate origin configuration against an operator-maintained allowlist. Keep upstream accessible on loopback/private container network only; document that an insecure separately exposed upstream bypasses this app's protections. Disable automatic remote update checks, analytics, external fonts and telemetry. Do not use service worker caching for personal search results. Access logs must omit query strings and sensitive metadata; no production body logging. Document that local OS compromise and other trusted processes running as the same user are out of scope.

## 11. Configuration and installation

Product/repository name is `search.arpa`. The default URL is `http://127.0.0.1:8765` (or verified `http://search.localhost:8765`). The `.arpa` DNS infrastructure suffix is not a general-purpose private namespace; `home.arpa` is reserved for home networks. Do not automatically register or query `search.arpa` publicly. If the owner explicitly wants literal `search.arpa` as the local hostname, document an optional exact loopback hosts-file mapping and browser/proxy considerations, require operator approval, and add it to the exact Host/Origin allowlist. Alternatively use `search.localhost` or locally managed `search.home.arpa`. Do not require root or port 80/443. A reverse proxy with local TLS is optional; no public certificate provisioning by default. Plain HTTP on loopback is the MVP default; document security boundaries and browser-specific behavior for custom hostnames.

Example operator config (proposed schema; IDs and paths illustrative):

```toml
[server]
host = "127.0.0.1"
port = 8765
allowed_origins = ["http://127.0.0.1:8765"]

[sist2]
base_url = "http://127.0.0.1:4090"
backend = "auto"
# credentials via protected environment file or systemd credentials

[files]
trash_enabled = false # enable only after compatibility + mapping validation
max_batch_size = 200

[[index_mapping]]
index_id = "replace-with-verified-index-id"
host_root = "/home/user/Documents"
read_enabled = true
write_enabled = false

[refresh]
mode = "manual" # configured automation is optional and disabled initially

[models]
visual_enabled = true
asset_dir = "/home/user/.local/share/search.arpa/models"
```

Validate configuration strictly and report missing/inaccessible roots or duplicate/ambiguous mappings; treat config as trusted local operator input, not browser input. Use `$XDG_CONFIG_HOME/search.arpa/config.toml`, state and cache XDG locations; protect secrets and environment files. Add a `search-arpa doctor` command to check upstream, version, mappings, model availability, desktop Trash support and refresh mode without any destructive operation. Add a CLI to bootstrap/reset login secret without writing it to logs. Native service uses `systemd --user`, starts after basic session availability, `Restart=on-failure`, no root, `UMask=0077`, no-new-privileges where compatible. Use filesystem restrictions where practical without breaking configured roots and desktop Trash. Document how to build frontend, create a venv, install locked dependencies, configure, run in foreground, enable user service, stop/uninstall and remove app state intentionally. Never remove sist2 or its indexes on uninstall. Provide an example unit with paths filled by installer or owner; do not use sudo or alter host DNS silently.

## 12. Repository layout

```text
search.arpa/
  AGENTS.md
  README.md
  pyproject.toml              # existing uv project and quality configuration
  uv.lock
  LICENSE                     # proposed MIT for independent code; review reuse
  src/search_arpa/            # existing Python package
    main.py                   # app factory, lifespan, SPA fallback
    config.py
    schemas.py
    api/                      # health, search, media, actions, operations
    providers/                # sist2 adapter
    services/                 # media, path resolver, trash, refresh, journal
    security/                 # session, CSRF, origin validation, tokens
    migrations/
  frontend/
    package.json              # pnpm scripts and pinned tooling
    pnpm-lock.yaml
    biome.json
    tsconfig.json
    src/
      routes/                 # home, search, settings
      features/               # search, filters, gallery, selection, preview
      components/
      api/
      styles/
    tests/
  deployment/
    search-arpa.service.example
    config.example.toml
  tests/
    e2e/
    fixtures/                 # synthetic and licensed only
    integration/
  docs/
    IMPLEMENTATION_SPEC.md
    upstream-contract.md
    architecture.md
    security.md
    installation.md
    benchmarks.md
    limitations.md
```

Do not create empty abstractions or unnecessary files merely to match this tree. Preserve and extend existing `AGENTS.md` rules; it should also contain build/test commands, architectural boundaries, compatibility rules and the prohibition on production file mutations. Pin upstream contract fixtures and lock dependencies. Choose an independent-code license with the owner and review third-party obligations before release; do not imply that a process boundary automatically resolves all licensing questions.

## 13. Test strategy and release acceptance

Use three layers: pure unit tests with fake provider/Trash, adapter contract tests against real disposable sist2, and browser end-to-end tests through the real application. Mocked tests are useful but cannot substitute for real sist2 and real Linux Trash integration. Use an isolated temp HOME/XDG state and a dedicated fixture filesystem or VM for Trash tests; verify isolation before executing real mutations. Use synthetic text, fake PII, locally generated or appropriately licensed images, a PDF/text fixture, Unicode filenames, multiple indexes, a ZIP member, symlinks, hard links and read-only files. Do not copy personal files or real credentials into fixtures, reports or logs.

| ID | Acceptance test | Required result |
|---|---|---|
| A01 | Launch with tested sist2 and empty app state | Minimal homepage; real health/capabilities; no production modification |
| A02 | Search known term in document content and filename | Expected real results; accurate snippets and metadata |
| A03 | Search OCR-extracted phrase in prepared image/PDF fixture | Actual sist2 OCR text is searchable without new OCR service |
| A04 | Special characters, accents, quotes, invalid advanced syntax | Safe query translation or explicit syntax error; no crashes |
| A05 | Type, path, size, date, index and tag filters | Verified filters match original UI behavior; unavailable controls disabled |
| A06 | Pagination and sorting with ties | No lost/duplicated records under unchanged index; cursor validated |
| A07 | Fast successive queries and browser back/forward | No stale response overwrites; expected state restored |
| A08 | Thumbnail and original download | Correct content/metadata, bounded streaming, no unrestricted proxy |
| A09 | HTML/SVG/script payload in snippet, filename or file preview | No script executes; unsafe preview becomes attachment or refusal |
| A10 | Visual search with compatible model | Numerical/vector parity and meaningful top-k agreement with original UI |
| A11 | CLIP model missing, wrong dimension/checkpoint | Clear disabled/error state, lexical search remains usable |
| A12 | PII tags present and absent | Generic tags filter correctly; absent tags never imply no PII |
| A13 | Checkbox, shift select, select page, deselect, mode change | Exact visible selection; no hidden selection after reset |
| A14 | Cancel confirmation | No filesystem or journal mutation beyond harmless intent creation |
| A15 | Trash eligible regular files | Only confirmed fixture files moved to real Trash, recoverable via OS |
| A16 | Partial failure (missing, inaccessible or read-only file) | Per-item result; successes not misreported; no permanent deletion |
| A17 | Invalid refs, forged/expired token, mismatched session, replay | Reject or return prior outcome; no extra file mutation |
| A18 | Traversal, absolute path injection, symlink ancestor, hardlink | Refused; outside-root fixture sentinel remains unchanged |
| A19 | Archive member, rewritten remote URL, ambiguous index mapping | No destructive action; container/archive file unchanged |
| A20 | Replace or modify a selected file before confirmation/commit | Refused; new file preserved |
| A21 | Two overlapping indexes, same filesystem entry | Deduplicated action and safe stale-result suppression |
| A22 | Crash before Trash, after Trash but before DB outcome, restart | Conservative recovery; no blind retry or false success |
| A23 | Stale results before refresh and after verified scan/index | Suppressed immediately; reconciliation completes only after evidence |
| A24 | Restore or recreate a trashed path | New/current file is not permanently hidden or accidentally trashed |
| A25 | Cross-origin, CSRF, bad Host, unauthenticated media | Rejected; no sensitive data or mutation |
| A26 | Upstream unreachable, timeout, incompatible schema, redirect | Clear bounded failure; no arbitrary network requests |
| A27 | Local-only runtime with outbound network blocked | Search, gallery and installed-model inference still function |
| A28 | Keyboard-only flow, narrow viewport, focus and contrast | Core search/selection/confirm flow accessible |
| A29 | User-service start, stop, restart | App available on loopback; state persists; existing sist2 unaffected |
| A30 | File operation support unavailable (headless/mount) | Disabled or safe failure; no fallback to deletion |

For each case record command, fixture, actual result, and whether real or mocked. Add regression tests for all discovered bugs. The existing fast gate and CI run Python checks plus frontend Biome and TypeScript checks; extend both when frontend tests and builds are introduced. Add browser tests and real sist2 contract tests to CI when their fixtures are available. Run the existing deterministic RepoWise health, security and doc-drift gates on the complete change, including frontend files; do not use model-backed commands as gates. A separate Linux integration job may test actual Trash in a dedicated isolated environment. Never mark skipped integration tests as passed.

## 14. Performance and operational goals

Measure on the owner's representative hardware only with permission, or on a documented synthetic corpus. The following are design targets, not guarantees or benchmarks already performed:

- A warm homepage should render within roughly 300 ms on localhost, excluding browser launch. Initial frontend bundle target under 300 KiB gzip excluding optional model assets; justify deviations.
- Application overhead for a normal search should be under 50 ms p95 relative to the same upstream query on the same machine, excluding first-time login/model loading and media transfer. Measure directly; sist2 query time is not under our control.
- Return the first page promptly, avoid per-result upstream N+1 calls in normal browsing, and lazy-load thumbnails with bounded concurrency. If action eligibility requires identity snapshots, use a bounded local metadata lookup or an explicit pre-selection call rather than serial remote fetches.
- Avoid fetching full originals to generate snippets or thumbnails. Use bounded streaming, cancellation and connection reuse. Keep UI responsive for thousands of results by rendering bounded pages or virtualizing only if necessary.
- Aim for low idle RSS (roughly <150 MiB for the app alone, excluding sist2/browser/model; measure and report). Lazy-load the visual encoder and avoid loading the same model in multiple server workers. Use bounded caches only for non-sensitive reusable model metadata; do not persist personal query vectors by default.
- Batch Trash is deliberately bounded and may be slower on some mounts. Report progress and avoid blocking search while a mutation or refresh job runs.

Publish actual measurements in `docs/benchmarks.md`: hardware, OS, versions, backend, corpus size, cold/warm startup, p50/p95 lexical and visual latency, adapter overhead, memory idle/active, thumbnail response, batch behavior and known bottlenecks. No synthetic claim of performance without measured data. Include upstream vector backend limitations: SQLite may scan vectors linearly; do not promise arbitrary scale or introduce a second vector database without evidence and owner approval.

## 15. Implementation milestones and gates

### M0 — Compatibility spike (blocking)

- Discover exact upstream version, backend, endpoints, payloads, root mapping requirements and refresh behavior.
- Create disposable corpus, verify lexical query, metadata, thumbnails and original retrieval. Document the contract and tests.
- Determine whether safe archive/member identification and host mapping are available. Establish initial read-only integration.
- **Exit:** real upstream results in a minimal client; verified contract, clear gaps, no production changes.

### M1 — Read-only vertical slice

- Set up app factory, configuration, session/security middleware, login secret bootstrap, HTTP adapter and frontend build. Decide and document how built frontend assets are included in the uv-built installation; verify a clean installation serves them without a production Node process.
- Implement homepage, result list, filters, cursor pagination, metadata and safe media routes.
- Connect UI to real backend, not mock data. Add error and compatibility states and tests.
- **Exit:** A01–A09 and relevant security tests pass in the disposable fixture; synthetic documents can be searched through the minimal UI.

### M2 — Visual search and gallery

- Validate exact encoder/tokenizer and local assets against original UI; choose one runtime.
- Add image grid, preview, keyboard interactions, model capability gating and PII tag filters.
- **Exit:** A10–A12, A27 as applicable; lexical search still works with optional capabilities absent. Record any unmet semantic acceptance explicitly.

### M3 — Safe file actions

- Implement read/write mapping validation, identity tokens, eligibility, two-stage Trash, persistent operation journal, crash recovery and stale-result suppression before enabling Trash.
- Add selection state, confirmation, partial outcome display, operation polling and OS Trash recovery instructions.
- Test with fake Trash first; only then run actual Trash on isolated synthetic files.
- **Exit:** A13–A22, A25, A30 pass, including real isolated Linux Trash. If not, leave mutations off. No permanent-delete code path.

### M4 — Reconciliation and deployment

- Extend reconciliation and add manual reconcile/refresh controls; retain M3 stale suppression and crash recovery. Add automated refresh only if verified and explicitly configured.
- Provide config, native systemd user service, doctor CLI, setup/teardown and login bootstrap docs.
- **Exit:** A23–A29 pass or remaining environment-specific failures clearly disclosed with safe defaults.

### M5 — Polish and release

- Review actual UI in a desktop browser; remove unnecessary chrome and dependencies. Verify all states and keyboard flows.
- Run full tests, inspect security failure cases, measure performance, document limitations and version compatibility.
- Deliver working repository, lockfiles, README, upstream contract, security model, installation, test results, benchmark report and operator configuration instructions. Summarize any deviations from this spec with reasons and evidence.
- **Exit:** no mock-only mandatory behavior, no invented compatibility, no unverified destructive path enabled, no personal data in fixtures. All required features verified or explicitly marked blocked; do not call an incomplete release fully accepted.

## 16. Future roadmap (not authorization to implement now)

After MVP feedback, consider integrated restore with exact Trash object tracking, collision-safe move/rename, duplicate search by checksum, visual similarity from a selected image, semantic document search via compatible SBERT model, hybrid result ranking with reciprocal rank fusion, saved searches (opt-in privacy controls), a dedicated PII explorer, desktop launcher integration, localization, and an MCP server restricted to explicitly authorized read-only operations by default. Keep sist2-script-presidio independent. Only extend scope after owner approval and measured value; never implement autonomous bulk cleanup or silent permanent deletion.

## 17. Upstream references and verification notes

The following are public documentation/source references checked during preparation; the implementation agent must pin and test the disposable fixture version. Links to master are discovery starting points, not a stable API promise.

- sist2 repository and backend comparison: https://github.com/sist2app/sist2
- Releases: https://github.com/sist2app/sist2/releases
- Usage, incremental scan/index and browser-side embeddings: https://github.com/sist2app/sist2/blob/master/docs/USAGE.md
- HTTP routing and index metadata: https://github.com/sist2app/sist2/blob/master/src/web/serve.c
- Original client: https://github.com/sist2app/sist2/tree/master/sist2-vue
- CLIP extension: https://github.com/sist2app/sist2-script-clip
- SBERT extension (future): https://github.com/sist2app/sist2-script-sbert
- FreeDesktop Trash specification: https://specifications.freedesktop.org/trash/latest/
- GIO Trash API: https://docs.gtk.org/gio/method.File.trash.html
- Send2Trash: https://github.com/arsenetar/send2trash
- RFC 8375 (home.arpa): https://www.rfc-editor.org/info/rfc8375/
- RFC 6761 (localhost and special-use names): https://www.rfc-editor.org/info/rfc6761/

Preparation did not run sist2, access the owner's installed indexes, validate exact HTTP request schemas, execute CLIP, or test Trash. HTTP, CLIP and Trash verification are implementation gates to be exercised with isolated fixtures, not with the owner's data. React/FastAPI, SQLite-first preference, local session, Trash-only deletion, manual refresh default, and default loopback port are proposed implementation choices made to keep the application small and safe; the owner can revise them before implementation. The name search.arpa and early-Google-inspired minimalism are product requirements.
