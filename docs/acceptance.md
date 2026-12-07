# Acceptance record

This record reflects checks actually run against the current implementation.
“Partial” means some behavior is covered, but the complete acceptance result
is not established. Skipped or mock-only checks are not described as real
integration passes.

## Latest implementation verification — 2026-11-30

After decomposing the API and React route components, the current implementation
passed `UV_CACHE_DIR=/tmp/search-arpa-uv-cache ./scripts/quality.sh --fast`
(8 checks). Playwright was skipped by that script because it requires a running
app and a test-secret path. The script ran pytest, Ruff, mypy, frontend unit
tests, Biome, TypeScript and the production build successfully.

The frontend unit command now runs each Node test module directly. The prior
`node --test` invocation counted the CLIP module as one passing test file even
though it contains multiple top-level tests; the corrected command reports and
executes all **8** CLIP unit cases. This change was made after observing the
runner output rather than counting the earlier aggregate file result.

**Synthetic browser regression sweep — 2026-11-30:** 14 Chromium tests passed
across navigation/compatibility, selection, privacy tags, hostile-content
rendering and offline ONNX runtime wiring. All API responses were synthetic;
the inference case used a generated constant-output ONNX graph. No sist2
service, model checkpoint, indexed vector, or filesystem mutation was used.
Command:
`SEARCH_ARPA_APP_URL=http://127.0.0.1:19231 pnpm --dir frontend exec playwright test tests/e2e/search-navigation-mock.spec.ts tests/e2e/selection-mock.spec.ts tests/e2e/privacy-tags-mock.spec.ts tests/e2e/rendering-safety-mock.spec.ts tests/e2e/clip-inference-offline.spec.ts`
— **14 passed**.

The updated real sist2 adapter was tested against a newly provisioned,
disposable `sist2app/sist2` 4.1.2 image pinned to digest
`sha256:c855c5f72b5c6d260b096ed0385e97e3abf076fcf1c4e900df0cae35b6b3ef99`.
The fixture had generated text, JPEG and OCR PNG inputs; separate fixture-local
HOME/XDG directories; one synthetic corpus/index mount; and port 14091 bound to
127.0.0.1. Before tests, Docker inspection verified the exact digest, running
state, sole fixture mount and loopback-only port. The command
`SEARCH_ARPA_SIST2_FIXTURE_URL=http://127.0.0.1:14091 SEARCH_ARPA_SIST2_FIXTURE_CONTAINER=search-arpa-sist2-fixture SEARCH_ARPA_SIST2_FIXTURE_ROOT="$FIXTURE" UV_CACHE_DIR=/tmp/search-arpa-uv-cache uv run pytest tests/integration/test_sist2_contract.py -q`
passed **6 tests**. This verified search/highlighting, composite IDs, original
and thumbnail routes, synthetic Trash target metadata, OCR text search, and
the SQLite `/status` failure behavior.

**Empty-query and direct-search navigation — 2026-11-30:** a fresh two-file
synthetic fixture used the pinned 4.1.2 digest above, isolated HOME/XDG/index
directories, and loopback ports 14141/14142. Docker inspection and `/i`
verified the exact image, single marked corpus mount, compatible SQLite index,
and endpoint before the test. The normal app had no filesystem mappings and
reported Trash disabled. Chromium confirmed that neither the home page nor a
direct `/search?q=` load renders corpus items, whitespace submit makes no
`/api/search` request, and a direct empty-query API request returns 422. This
run exposed and fixed a production routing defect: direct `/search` loads had
returned 404 instead of the app shell. A synthetic static-shell unit test now
covers that route. The generated corpus remained unchanged; the app, container
and marked temporary roots were removed. Command:
`SEARCH_ARPA_APP_URL=http://127.0.0.1:14142 SEARCH_ARPA_TEST_SECRET_FILE=/tmp/search-arpa-a01-empty-app-20261130/state/search.arpa/bootstrap-secret pnpm --dir frontend exec playwright test tests/e2e/search.spec.ts --grep 'does not search or reveal the corpus'`
— **1 passed**.

**Expanded search contract:** a second fresh fixture on `127.0.0.1:14092` used
the same pinned image and isolation checks, plus a nested synthetic record,
controlled mtimes, accented/quoted text, and three equal-size records.
`SEARCH_ARPA_SIST2_FIXTURE_URL=http://127.0.0.1:14092 SEARCH_ARPA_SIST2_FIXTURE_CONTAINER=search-arpa-filters-fixture SEARCH_ARPA_SIST2_FIXTURE_ROOT="$FIXTURE" UV_CACHE_DIR=/tmp/search-arpa-uv-cache UV_LINK_MODE=copy uv run pytest tests/integration/test_sist2_contract.py -q`
passed **7 tests**. In addition to the direct HTTP checks, an authenticated
TestClient app used the real upstream adapter to verify the relative `nested`
path filter, inclusive size/date filters, and all three equal-size results
across validated search-after cursors. It also verified accented queries and
queries containing quoted phrases, plus an unterminated quote that returned
HTTP 200 and no hits. A fresh fixture run on `127.0.0.1:14096` passed the same
7-test suite with an additional real-app check for file metadata, exact text
preview content, and original-byte download with attachment disposition.
Before testing, Docker inspection verified the pinned image digest, sole
synthetic fixture mount, fixture-local HOME/XDG directories, and loopback-only
port. The fixture container and corpus were removed after the run.
The test did not use a mock transport.

**Sort and modified-time contract:** a fresh fixture at `127.0.0.1:14094` used
the same pinned image digest and only the marked synthetic corpus. Before the
test, Docker inspection and `/i` verified the digest, sole fixture mount,
fixture-local HOME/XDG, loopback-only binding, version 4.1.2, SQLite backend,
and one `synthetic-main` index. Generated files with controlled timestamps
verified real-app name ascending, newest-first modified, largest-first size,
and two-page cursor ordering without duplicates. The modified-time cursor
values were rendered as UTC ISO dates only in that sort mode. Command:
`SEARCH_ARPA_SIST2_FIXTURE_URL=http://127.0.0.1:14094 SEARCH_ARPA_SIST2_FIXTURE_CONTAINER=search-arpa-sort-20261130-sist2 SEARCH_ARPA_SIST2_FIXTURE_ROOT=/tmp/search-arpa-sort-fixture.HxfJFb UV_CACHE_DIR=/tmp/search-arpa-uv-cache UV_LINK_MODE=copy uv run pytest tests/integration/test_sist2_contract.py::test_real_app_filters_and_search_after_preserve_fixture_results -q`
— **1 passed**, one existing Starlette/httpx deprecation warning. The fixture
container and synthetic files were removed after verification.
After extracting the search-navigation and result-normalization helpers, the
same test passed again on a fresh minimal fixture at `127.0.0.1:14095`, with
the same pinned digest, controlled synthetic sort records, and verified
mount/HOME/XDG isolation. Command:
`SEARCH_ARPA_SIST2_FIXTURE_URL=http://127.0.0.1:14095 SEARCH_ARPA_SIST2_FIXTURE_CONTAINER=search-arpa-sort-refactor-20261130 SEARCH_ARPA_SIST2_FIXTURE_ROOT=/tmp/search-arpa-sort-refactor.luY890 UV_CACHE_DIR=/tmp/search-arpa-uv-cache UV_LINK_MODE=copy uv run pytest tests/integration/test_sist2_contract.py::test_real_app_filters_and_search_after_preserve_fixture_results -q`
— **1 passed**, the same existing deprecation warning. That fixture was also
removed after the run.

**Real punctuation and accent queries — 2026-11-30:** a separate fixture with
one synthetic `query-notes.txt` file ran the pinned sist2 4.1.2 digest
`sha256:c855c5f72b5c6d260b096ed0385e97e3abf076fcf1c4e900df0cae35b6b3ef99`
on loopback port 14131. Docker inspection and `/i` verified the exact image,
sole marked corpus mount, loopback-only port, isolated HOME/XDG directories,
SQLite backend, and one `synthetic-main` index before the test. The real app
adapter returned the expected result for `café`, `résumé`, an embedded quoted
phrase, a comma-terminated token, and a hyphenated token; an unterminated quote
returned HTTP 200 with no hits. The generated source remained unchanged; the
fixture was removed after testing. Command:
`SEARCH_ARPA_SIST2_FIXTURE_URL=http://127.0.0.1:14131 SEARCH_ARPA_SIST2_FIXTURE_CONTAINER=search-arpa-a04-query-20261130 SEARCH_ARPA_SIST2_FIXTURE_ROOT=/tmp/search-arpa-a04-query-20261130 UV_CACHE_DIR=/tmp/search-arpa-uv-cache UV_LINK_MODE=copy uv run --offline pytest tests/integration/test_sist2_contract.py::test_real_app_search_handles_punctuation_and_accents -q`
— **1 passed**, one existing Starlette/httpx deprecation warning. Other query
syntax combinations remain unverified.

**Filter panel browser flow:** Chromium tests against the repository's own Vite
server supplied every API response through synthetic Playwright routes. They
changed index, MIME, tag, relative path, size, and date filters, checked the
serialized request values (including inclusive UTC-day second bounds), verified
selection clearing and the clear-all control, and then checked sort and Back
state. The same run exercised PII-tag availability, stale-response handling,
375px layout, and text contrast. Command:
`SEARCH_ARPA_APP_URL=http://127.0.0.1:18779 pnpm --dir frontend exec playwright test tests/e2e/selection-mock.spec.ts tests/e2e/privacy-tags-mock.spec.ts tests/e2e/search-navigation-mock.spec.ts`
— **10 passed**. These are browser tests with synthetic API responses, not
real-sist2 browser coverage; the adapter's path/size/date semantics separately
passed against the pinned disposable fixture as recorded above. The narrow
viewport screenshot showing the complete filter panel was visually inspected
and removed.

**Unsupported search compatibility state — 2026-11-30:** mock-only Chromium
supplied a reachable but unsupported compatibility response, entered a query,
and verified the version/backend reason appears as an alert without an
`/api/search` request. A synthetic capability-discovery 502 also displayed its
error without issuing a search. The complete navigation suite covered stale
response handling, Back/Forward state, registered model disclosure, narrow
layout, and text contrast. It exercised the Vite app shell and synthetic API
responses; it is not an unsupported real-sist2 integration test. Command:
`SEARCH_ARPA_APP_URL=http://127.0.0.1:19231 pnpm --dir frontend exec playwright test tests/e2e/search-navigation-mock.spec.ts`
— **7 passed**.

**Visual compatibility explanation — 2026-11-30:** mock-only Chromium verified
registered model metadata in Status and the inline Visual compatibility
explanation in Images mode. A separate 375px viewport run verified that the
Images controls and explanation do not cause horizontal overflow. Both tests
used the Vite app shell with synthetic API responses; no model, vector query,
or real upstream Visual request was made. The responsive screenshot contained
only synthetic data, was visually inspected, and was removed. Commands:
`SEARCH_ARPA_APP_URL=http://127.0.0.1:5173 pnpm --dir frontend exec playwright test tests/e2e/search-navigation-mock.spec.ts --grep 'discloses registered model metadata'`
— **1 passed**;
`SEARCH_ARPA_APP_URL=http://127.0.0.1:19231 pnpm --dir frontend exec playwright test tests/e2e/search-navigation-mock.spec.ts --grep '375px viewport'`
— **1 passed**.

**Real-app selection reset flow — 2026-11-30:** a fresh fixture pinned to sist2
4.1.2 (`sha256:c855c5f72b5c6d260b096ed0385e97e3abf076fcf1c4e900df0cae35b6b3ef99`)
indexed ten generated text records. The app used separate fixture-local config,
state, data, and HOME directories; its only writable mapping pointed to the
marked synthetic corpus. Before the browser run, Docker inspection verified
the sole fixture mount, isolated HOME/XDG settings, pinned image, and
loopback-only endpoint. `/i` reported the expected single SQLite index, and an
authenticated app search returned exactly the ten synthetic records. A
temporary app runner enabled the existing Trash test gate only so eligible
checkboxes rendered; it was configured solely for this synthetic corpus. The
browser verified individual checkbox selection, select-page, deselect-all,
and shift-range selection across all ten visible records. It then changed sort,
index filter, view, and query, verifying selection cleared each time. It
observed no `/api/trash/commit` request. Afterward all ten generated files
retained their original contents and no Trash directory existed. The app,
container, and fixture were removed.
Command:
`SEARCH_ARPA_APP_URL=http://127.0.0.1:19173 SEARCH_ARPA_TEST_SECRET_FILE="$APP_ROOT/state/search.arpa/bootstrap-secret" SEARCH_ARPA_E2E_TRASH_ENABLED=1 pnpm --dir frontend exec playwright test tests/e2e/search.spec.ts --grep 'clears selection on real sort'`
— **1 passed**. This verifies the reset behavior against the real adapter and
backend; the capability override was test-only and no file action was run.

**Real-app hostile-content rendering — 2026-11-30:** a separate fresh fixture
used the same pinned sist2 4.1.2 digest, isolated HOME/XDG/index directories,
and one generated text file whose name contained an `<img onerror>` string and
whose body contained a unique search token plus a `<script>` string. The app
used separate config/state/data/HOME directories, no writable mapping, and the
normal Trash-disabled entrypoint. Preflight confirmed the pinned image, sole
synthetic corpus mount, loopback-only port, `/i` compatibility, and one real
search result. Chromium verified that the hostile filename and normalized FTS
snippet were text, opened the real text preview and verified the exact script
string remained inert, observed no injected image/SVG/inline-script elements,
no test window marker, and no page errors. The corpus file was byte-for-byte
unchanged; no Trash directory was created. The container and separate app and
fixture roots were removed. Command:
`SEARCH_ARPA_APP_URL=http://127.0.0.1:19183 SEARCH_ARPA_TEST_SECRET_FILE="$APP_ROOT/state/search.arpa/bootstrap-secret" pnpm --dir frontend exec playwright test tests/e2e/search.spec.ts --grep 'hostile real sist2'`
— **1 passed**. This is real adapter/backend/browser coverage for text results
and preview.

**Real HTML/SVG preview refusal — 2026-11-30:** a separate fixture used only
`a09htmlunique731.html` and `a09svgunique731.svg`, with synthetic script and
SVG event-handler payloads. It ran the pinned sist2 4.1.2 digest
`sha256:c855c5f72b5c6d260b096ed0385e97e3abf076fcf1c4e900df0cae35b6b3ef99`
on loopback port 14111, with one marked fixture mount and fixture-local
HOME/XDG directories. The app used separate marked config/state/data/HOME
directories on port 14112, no filesystem mappings, and reported Trash disabled.
Preflight found one result per query; observed MIME values were `text/html` and
sist2's `image/svg`. Both preview routes returned HTTP 415 with
`use download for this file type`; both download routes returned the exact
original synthetic bytes with attachment disposition. Chromium verified the
refusal toast independently for each result, no preview dialog, no injected
script or SVG event handler, no window markers or page errors, and exact
downloaded bytes and filenames. The rendered result and refusal toast were
visually inspected from a temporary screenshot containing only synthetic data.
The generated source files remained unchanged and no Trash directory was
created. The first web-server start with a read-only fixture mount exited
because SQLite needs journal write access; the restarted container could write
only inside the isolated fixture mount. The container and marked app/fixture
roots were removed after checks. Command:
`SEARCH_ARPA_APP_URL=http://127.0.0.1:14112 SEARCH_ARPA_TEST_SECRET_FILE=/tmp/search-arpa-a09-html-svg-app-20261130/state/search.arpa/bootstrap-secret pnpm --dir frontend exec playwright test tests/e2e/search.spec.ts --grep 'refuses real HTML and SVG'`
— **1 passed**. This verifies refusal and attachment behavior for these two
real fixture formats; other formats remain unverified.

**Offline inference runtime smoke:** Chromium loaded the production inference
module through Vite, generated a constant-output ONNX graph and a synthetic BPE
tokenizer in the test process, then executed the graph with the actual
`onnxruntime-web` WASM backend. The app session route was synthetic and the
browser aborted every request whose origin was not the dedicated Vite origin.
The test returned the expected 512-value output. Command:
`SEARCH_ARPA_APP_URL=http://127.0.0.1:18781 pnpm --dir frontend exec playwright test tests/e2e/clip-inference-offline.spec.ts`
— **1 passed**. This exercises local runtime wiring only: the graph is not
CLIP, no checkpoint/tokenizer asset was loaded, and it proves neither sist2
vector compatibility nor semantic ranking. The test was also included in the
11-test synthetic browser suite above.
The run emitted one Starlette deprecation warning for its `httpx` TestClient
bridge; no warning was suppressed.

**Byte-range contract:** a separate pinned fixture at `127.0.0.1:14097` held
one generated synthetic text file and used isolated HOME/XDG directories and
the same fixture checks. The direct `/f/{sid}` request with
`Range: bytes=0-8` returned HTTP 206, `Content-Range: bytes 0-8/61`, and the
expected nine bytes. The targeted real-app contract test passed **1 test**, verifying
streamed full-download responses, forwarded normal and suffix ranges, and a
local HTTP 416 for an unsatisfiable or multi-range request. A synthetic API test
also lowered the configured download cap and confirmed an oversized upstream
`Content-Length` is rejected with HTTP 502 before the body is sent. Download
responses now forward upstream chunks through a bounded stream rather than
buffering the whole file in application memory; if an upstream omits its length
and exceeds the cap mid-transfer, the response is terminated after streaming
has begun. The fixture was removed after the check.

**Overlapping-index Trash contract:** a separate pinned fixture at
`127.0.0.1:14098` indexed the same generated synthetic note twice under
`synthetic-overlap-a` and `synthetic-overlap-b`. `sqlite-index` was run once per
source index into one disposable search index. The opt-in real integration
test verified both HTTP results, one eligible action during prepare, one real
GIO move into a fixture-local Trash, preservation of an outside synthetic
sentinel, and suppression of both index hits afterward. Docker inspection
verified the pinned image, one marked fixture mount, loopback-only port, and
fixture-local HOME/XDG directories before HTTP requests. The test passed **1
test** and the container and fixture were removed afterward. Reproduce with:

```sh
SEARCH_ARPA_OVERLAP_FIXTURE=1 \
SEARCH_ARPA_SIST2_FIXTURE_URL=http://127.0.0.1:14098 \
SEARCH_ARPA_SIST2_FIXTURE_CONTAINER=search-arpa-overlap-fixture \
SEARCH_ARPA_SIST2_FIXTURE_ROOT="$FIXTURE" \
UV_CACHE_DIR=/tmp/search-arpa-uv-cache UV_LINK_MODE=copy \
uv run pytest tests/integration/test_sist2_contract.py::test_real_overlapping_indices_deduplicate_trash_and_suppress_both_records -q
```

**Archive-member safety contract:** a separate pinned fixture at
`127.0.0.1:14098` held one generated ZIP with one synthetic text member. The
real hit had `path: "synthetic-archive.zip#"` and no `_source.parent`; direct
`/f/{sid}` returned the backing ZIP. The app test passed **1 test**, confirming
the hit is marked as an archive member, preview/download/thumbnail return 415,
Trash prepare creates no intent, and the archive bytes are unchanged. The same
Docker image, mount, HOME/XDG and loopback checks ran before requests. Reproduce
with:

```sh
SEARCH_ARPA_ARCHIVE_FIXTURE=1 \
SEARCH_ARPA_SIST2_FIXTURE_URL=http://127.0.0.1:14098 \
SEARCH_ARPA_SIST2_FIXTURE_CONTAINER=search-arpa-archive-fixture \
SEARCH_ARPA_SIST2_FIXTURE_ROOT="$FIXTURE" \
UV_CACHE_DIR=/tmp/search-arpa-uv-cache UV_LINK_MODE=copy \
uv run pytest tests/integration/test_sist2_contract.py::test_real_archive_member_is_never_previewed_downloaded_or_trashed -q
```

**Warm lexical-search benchmark:** a separately generated 200-file synthetic
corpus was indexed in a fresh fixture of the same pinned sist2 4.1.2 image.
Docker inspection verified its digest, sole marked mount, loopback-only port
`127.0.0.1:14098`, and fixture-local HOME/XDG directories before `/i` or
search requests. An isolated search.arpa app ran on `127.0.0.1:14100` with a
synthetic login secret. Five warmups per path and 50 paired samples queried
`benchmarkneedle821`; both direct sist2 `/fts/search` and authenticated app
`/api/search` returned the same single synthetic record. Results: direct p50 /
p95 **0.845 / 0.990 ms**; app p50 / p95 **3.350 / 3.823 ms**; paired app-minus-
direct median / p95 **2.495 / 2.947 ms**. The executed command was
`UV_CACHE_DIR=/tmp/search-arpa-uv-cache UV_PROJECT_ENVIRONMENT=/home/mauricio/Projects/search.arpa/.venv UV_LINK_MODE=copy uv run --offline python /tmp/search-arpa-benchmark.py "$PWD/.fixture-benchmark-q2RRSB"`.
That temporary script and the fixture were removed after the run. This is a
small warm smoke benchmark, not evidence for the implementation-spec targets;
the test method and limitations are recorded in [benchmarks.md](benchmarks.md).

`UV_CACHE_DIR=/tmp/search-arpa-uv-cache UV_LINK_MODE=copy uv run pytest -q` passed with **47
passed, 11 skipped**. The skips are opt-in integrations that were not enabled in
that general run; the real HTTP and Trash checks listed above were run
separately. `SEARCH_ARPA_APP_URL=http://127.0.0.1:19873 pnpm --dir frontend exec playwright test tests/e2e/selection-mock.spec.ts tests/e2e/rendering-safety-mock.spec.ts` passed **2 tests** using mocked API responses and Chromium.

Against that same fixture, the isolated app used its own synthetic config,
state, data and GIO Trash roots on the workspace filesystem. The app was
started with a test-only in-process Trash opt-in before the M3 release gate
opened; the example configuration remains read-only.
The command
`SEARCH_ARPA_TRASH_REAL_FIXTURE=1 SEARCH_ARPA_SIST2_FIXTURE_CONTAINER=search-arpa-sist2-fixture SEARCH_ARPA_TRASH_FIXTURE_ROOT="$FIXTURE" SEARCH_ARPA_TRASH_APP_ROOT="$APP_ROOT" SEARCH_ARPA_TRASH_APP_URL=http://127.0.0.1:53471 SEARCH_ARPA_TRASH_APP_PORT=53471 UV_CACHE_DIR=/tmp/search-arpa-uv-cache uv run pytest tests/integration/test_trash_real_fixture.py -q`
passed **1 test in 10.91 seconds**. It moved only the marked synthetic target,
verified its private GIO Trash contents, ran sist2's incremental scan and
SQLite-index workflow, restarted the pinned fixture, and confirmed that
reconciliation cleared the stale entry after a real document 404. The app,
container, and fixture files were then stopped and removed.

After the M3 release gate opened, the same integration was rerun on 2026-12-01
through the normal `python -m search_arpa serve` entry point, with no safety
gate override. The pinned sist2 4.1.2 container, host corpus, app state, and
private GIO Trash all used separately marked directories under the repository
workspace; Docker inspection verified the sole fixture mount and dedicated
loopback port before `/i` was queried. Command:

```sh
SEARCH_ARPA_TRASH_REAL_FIXTURE=1 \
SEARCH_ARPA_SIST2_FIXTURE_CONTAINER=search-arpa-m3-release-20261201 \
SEARCH_ARPA_TRASH_SIST2_PORT=14251 \
SEARCH_ARPA_TRASH_FIXTURE_ROOT="$PWD/.fixture-m3-release-20261201" \
SEARCH_ARPA_TRASH_APP_ROOT="$PWD/.fixture-m3-release-app-20261201" \
SEARCH_ARPA_TRASH_APP_URL=http://127.0.0.1:14252 \
SEARCH_ARPA_TRASH_APP_PORT=14252 \
UV_CACHE_DIR=/tmp/search-arpa-uv-cache \
uv run pytest tests/integration/test_trash_real_fixture.py -q
```

Result: **1 passed in 32.12 seconds**. The app used an explicit writable
mapping to the marked synthetic corpus, moved only the selected synthetic file
to private GIO Trash, verified its journal and `.trashinfo`, suppressed and
reconciled the stale result, then verified the recreated-file workflow. Both
fixtures, the app process, and the container were removed afterward.

Chromium E2E against Vite with mocked `/api/*` responses passed **2 tests**
for selection/cancel behavior and hostile rendering payloads; this is mock-only
coverage. A separate temporary Chromium inspection against the real synthetic
app captured and visually checked the search results and image gallery, then
removed its temporary test and screenshots. The generated JPEG and OCR PNG
displayed, and CLIP visual search was disabled because `/i` reported no models.

The synthetic Chromium navigation test
`SEARCH_ARPA_APP_URL=http://127.0.0.1:18782 pnpm --dir frontend exec playwright test tests/e2e/search-navigation-mock.spec.ts`
passed **2 tests**. Its delayed search transport deliberately ignores abort so
the older response completes after the newer one; it confirmed the old result
does not replace the current result. The second test checked Back/Forward
restores the query and selected index filter. These are frontend state tests
with synthetic API responses, not real sist2-backed browser tests.

**Real sist2 browser history — 2026-11-30:** a fresh fixture with two synthetic
text files ran the pinned sist2 4.1.2 digest
`sha256:c855c5f72b5c6d260b096ed0385e97e3abf076fcf1c4e900df0cae35b6b3ef99`
on loopback port 14121. The app used separate config/state/data/HOME
directories on port 14122 with no filesystem mappings; preflight verified the
real `coast` and `alpine` searches and Trash disabled. Chromium searched both
terms, applied the real `synthetic-main` index filter, then verified Back and
Forward restored the query input, `index_id` URL state, selected index control,
and matching real result rows. The two corpus files remained byte-for-byte
unchanged and no Trash directory was created. The fixture, app roots and
container were removed after the run. Command:
`SEARCH_ARPA_APP_URL=http://127.0.0.1:14122 SEARCH_ARPA_TEST_SECRET_FILE=/tmp/search-arpa-a07-history-app-20261130/state/search.arpa/bootstrap-secret pnpm --dir frontend exec playwright test tests/e2e/search.spec.ts --grep 'restores real sist2 query'`
— **1 passed**. Delayed-response cancellation remains covered only by the
synthetic browser transport.

The mock-only Chromium selection test also verifies that changing from All to
Documents clears the selected page and that the new result page has no selected
checkboxes. The real-app fixture run still covers shift-range selection; these
combined checks do not yet establish every selection reset path against a real
sist2-backed browser.
The targeted command
`SEARCH_ARPA_APP_URL=http://127.0.0.1:18783 pnpm --dir frontend exec playwright test tests/e2e/selection-mock.spec.ts`
passed **1 test** after adding this mode-reset assertion.

The mock-only PII filter browser checks ran against a temporary Vite server on
loopback with every `/api/*` response supplied by Playwright:
`SEARCH_ARPA_APP_URL=http://127.0.0.1:53472 pnpm --dir frontend exec playwright test tests/e2e/privacy-tags-mock.spec.ts`
— **2 passed**. The available-tags case offered only the synthetic `pii.email`
tag (excluding a synthetic non-PII tag) and sent the selected tag in the
search filter. The absent-tags case displayed that detection coverage is
unknown and offered no PII-tag options. This is UI evidence with synthetic
responses; no real PII plugin or tagged sist2 fixture was tested.

The expanded synthetic corpus was also tested in Chromium against the real app.
Three read-only tests passed for keyboard search, the image gallery, the disabled
Visual control with Text still available, and the read-only Status panel. Two
additional tests passed with the test-only Trash capability override: shift
selection included all 10 synthetic results, and cancelling the review made no
`/api/trash/commit` request. The synthetic Trash target's bytes remained
unchanged and no private Trash directory appeared. The app, container, and
corpus were removed after the run.

The committed feature passed `./scripts/quality.sh --full --base main` in a
clean temporary clone. The gate reported **11 checks
passed**: code quality, pytest, frontend unit/Biome/TypeScript/build, and
RepoWise health/security/doc-drift. Playwright was skipped because no real-app
URL and test-secret were configured for that gate; browser checks are recorded
separately above. In the original checkout, the same command stops at its
worktree precondition because the user's edit to `docs/IMPLEMENTATION_SPEC.md`
is still present. That edit was preserved and excluded from the feature commit.
This does not establish full product acceptance; the limitations below remain.

RepoWise deterministic checks used a temporary Git snapshot that excluded the
user-modified `docs/IMPLEMENTATION_SPEC.md`. Health analyzed 52 of 71 changed
files, had zero gate failures at the introduced/high threshold, and reported
partial analysis scope with five code-like files unanalyzed. Security scanned
71 changed files and reported zero findings at the high threshold. Doc-drift
reported zero findings across 42 checked references; its scope was the current
checkout because the detector did not resolve the temporary snapshot range.

## Recorded commands and fixtures

- **Q — fast quality:**
  `UV_CACHE_DIR=/tmp/search-arpa-uv-cache ./scripts/quality.sh --fast` — passed
  all 8 checks on 2026-11-30. The script skipped Playwright because its
  environment variables were not set.
- **A17 — invalid/replayed Trash intents:**
  `UV_CACHE_DIR=/tmp/search-arpa-uv-cache UV_LINK_MODE=copy uv run pytest tests/test_api.py::test_invalid_trash_intents_never_move_synthetic_files tests/test_api.py::test_two_stage_trash_moves_only_the_selected_synthetic_file -q`
  — **5 passed**. Four parameterized negative paths used a marked temporary
  corpus and synthetic upstream responses; one path also exercised a real GIO
  move and verified idempotent replay did not add another Trash item.
- **A22 — actual process termination at the GIO boundary:**
  `UV_CACHE_DIR=/tmp/search-arpa-uv-cache UV_LINK_MODE=copy uv run pytest tests/test_api.py::test_os_process_crash_at_gio_boundary_recovers_without_retry -q`
  — **2 passed**. A child app process called `os._exit` after the durable
  `processing` marker but before GIO, and separately after a real GIO move of
  the marked synthetic file but before recording the outcome. On app restart,
  both batches recovered as `unknown` without retry or false success; the
  pre-GIO original remained, and the post-GIO file remained as the single item
  in private XDG Trash. These runs test process termination, not power loss or
  kernel/storage failure.
- **A26 — synthetic upstream failure matrix:**
  `UV_CACHE_DIR=/tmp/search-arpa-uv-cache UV_LINK_MODE=copy uv run pytest tests/test_sist2_provider.py -q`
  — **16 passed**. MockTransport cases verify sanitized handling for HTTP 500,
  redirects, timeout, connection failure, malformed JSON, and incompatible
  response shapes. They also verify `/fts/d/{sid}` treats only HTTP 404 as
  absence. These cases are synthetic; the pinned real fixture separately
  verified SQLite `/status` returns 500 and the adapter refuses redirects.
- **A29 — isolated user-service lifecycle:**
  `UV_CACHE_DIR=/tmp/search-arpa-uv-cache UV_LINK_MODE=copy uv run python scripts/verify_user_service.py`
  — passed. The example unit was installed and enabled in a private temporary
  systemd user manager/D-Bus session. It returned `{"status":"ok"}` from
  `/api/health`, restarted healthy, stopped and became unavailable, then
  auto-started healthy when the private manager restarted with the unit still
  enabled. The harness disabled it and removed its isolated XDG/config/state
  tree. It verified the synthetic bootstrap secret stayed unchanged with mode
  0600 and configured an unreachable dummy upstream; no sist2 request was
  made. The host's existing user manager and unit configuration were untouched.
- **Latest verification after the API route split:**
  `UV_CACHE_DIR=/tmp/search-arpa-uv-cache uv run ruff format src/search_arpa`
  reported 16 files unchanged; `ruff check src/search_arpa`, `mypy`, and
  `uv run pytest -q` passed (28 passed, 7 skipped). A fresh
  `./scripts/quality.sh --fast` passed 8 checks and skipped Playwright. The
  mocked Chromium suite was recorded as S/X above before the route split; it
  was not rerun in this turn because this sandbox denied Vite's loopback bind
  (`listen EPERM` on 127.0.0.1:5173).
- `UV_CACHE_DIR=/tmp/search-arpa-uv-cache uv run pytest -q` — 28 passed,
  7 skipped. The seven skips are opt-in real fixture tests; they are not
  counted as passes. `pnpm --dir frontend run test:unit` also passed with the
  synthetic tokenizer/vector/inference cases.
- **A18 — filesystem-boundary guard:**
  `UV_CACHE_DIR=/tmp/search-arpa-uv-cache uv run pytest tests/test_trash_paths.py::test_rejects_paths_crossing_a_filesystem_boundary -q`
  — **2 passed**. Synthetic `st_dev` metadata for a parent directory and file
  independently verified boundary rejection. This is a unit test with mocked
  device metadata, not a real cross-filesystem mount test.
- **A16 — synthetic partial-failure matrix:**
  `UV_CACHE_DIR=/tmp/search-arpa-uv-cache uv run pytest tests/test_api.py::test_trash_failures_are_refused_without_touching_synthetic_outside_data -q`
  — **8 passed** as UID 1000 with GIO installed. Missing, mode-read-only,
  mode-inaccessible, directory, FIFO, disappeared-after-review, replaced, and
  symlinked targets were refused; the outside synthetic sentinel stayed
  byte-for-byte unchanged and no private Trash was created. Refused paths did
  not invoke GIO. This does not test permission behavior on a separate or
  read-only mounted filesystem.
- **A18 — path-boundary and Trash regression suite:**
  `UV_CACHE_DIR=/tmp/search-arpa-uv-cache uv run pytest tests/test_trash_paths.py tests/test_api.py::test_trash_failures_are_refused_without_touching_synthetic_outside_data -q`
  — **21 passed** as UID 1000. Real synthetic filesystem cases refused
  traversal, absolute and ambiguous path fields, symlinked ancestors/files,
  hard links, non-regular files, changed identities and outside-sentinel
  replacement. The suite also exercised one actual GIO move into a private
  XDG Trash containing only a marked synthetic file. Cross-device `st_dev`
  refusal is covered by mocked metadata, not a real mount.
- **A19 — rewritten index refusal:**
  `UV_CACHE_DIR=/tmp/search-arpa-uv-cache uv run pytest tests/test_api.py::test_rewritten_index_cannot_map_to_a_local_trash_target -q`
  — **2 passed**. Synthetic `/i` responses with absolute and path-relative
  `rewriteUrl` values produced no writable capability or eligible Trash intent;
  the marked file remained byte-for-byte unchanged and no document lookup or
  GIO operation occurred. This does not test a real rewritten media response.
- **A19 — pinned index metadata probe:**
  `curl --fail --silent --show-error --max-time 5 http://127.0.0.1:14153/i`
  — HTTP 200 from a separately provisioned sist2 4.1.2 container pinned to
  `sha256:c855c5f72b5c6d260b096ed0385e97e3abf076fcf1c4e900df0cae35b6b3ef99`.
  Preflight verified the unique container's pinned image, its sole mount at
  `/fixture` from the marked `/tmp/search-arpa-rewrite-fixture-20261130`, its
  `127.0.0.1:14153` port binding, and fixture-local HOME/XDG directories. The
  response reported SQLite, the one synthetic index, root `/fixture/corpus/`,
  and `rewriteUrl: ""`. This was a real metadata probe, not the broader
  integration suite or a rewritten-media test.
- **A19 — pinned rewritten-media route:** a second isolated fixture was scanned
  by the same pinned image with `--rewrite-url
  http://127.0.0.1:14155/redirected/`. After preflight verified the unique
  container, sole marked synthetic mount, loopback-only port `14154`, digest,
  and temporary HOME/XDG directories, `/i` reported that URL and a real
  synthetic search found the note. `GET /f/6a8d8ef2.00000001` returned `308`
  with `Location: http://127.0.0.1:14155/redirected//synthetic-note.txt`.
  The redirect was not followed and the Location listener was not contacted.
  The fixture was removed. This verifies sist2's redirect response only; app
  refusal of that response remains covered by synthetic transport tests.
- **A19 — app refusal against real rewritten media:**
  `SEARCH_ARPA_REWRITE_FIXTURE_URL=http://127.0.0.1:14154 SEARCH_ARPA_REWRITE_FIXTURE_CONTAINER=search-arpa-rewrite-media-app-20261130 SEARCH_ARPA_REWRITE_FIXTURE_ROOT=/tmp/search-arpa-rewrite-media-app-fixture-20261130 UV_CACHE_DIR=/tmp/search-arpa-uv-cache uv run pytest tests/integration/test_sist2_rewrite_guard.py -q`
  — **1 passed** against the pinned 4.1.2 SQLite fixture. The real app reported
  Trash unavailable despite the
  test-only mutation-gate override, searched the synthetic note, returned a
  sanitized 502 for preview, and made no request to a local synthetic listener
  at the redirect destination. The source bytes were unchanged and no private
  Trash was created. The fixture and app state were removed after the run.
- **A20 — replacement between review and commit:**
  `UV_CACHE_DIR=/tmp/search-arpa-uv-cache uv run pytest 'tests/test_api.py::test_trash_failures_are_refused_without_touching_synthetic_outside_data[replaced]' -q`
  — **1 passed**. The test atomically replaced the marked synthetic target
  after prepare; commit returned a per-item refusal, preserved the replacement
  bytes, and left both the outside sentinel and private Trash unchanged. It
  does not test replacement concurrent with the GIO call.
- **A30 — unavailable desktop Trash backend:**
  `UV_CACHE_DIR=/tmp/search-arpa-uv-cache uv run pytest tests/test_api.py::test_missing_desktop_trash_backend_keeps_synthetic_mutation_disabled -q`
  — **1 passed**. The test gave the app process a private empty `PATH`, so GIO
  was unavailable through normal executable discovery. With the test-only
  mutation gate enabled, capabilities still disabled Trash and prepare returned
  503 before document lookup; the synthetic target stayed unchanged and no
  private Trash appeared. This does not test a real headless session or a
  read-only/unsupported mount.
- **A25 — browser security fixture:**
  `SEARCH_ARPA_SECURITY_APP_PORT=18877 SEARCH_ARPA_SECURITY_ATTACKER_PORT=18878 SEARCH_ARPA_UV_CACHE_DIR=/tmp/search-arpa-uv-cache ./scripts/test_security_browser_fixture.sh`
  — **1 Chromium test passed** against the real FastAPI app and separate
  synthetic attacker origin. The script verified the ports were free, then
  verified fixture markers, zero filesystem mappings, `httpx.MockTransport`,
  and isolated HOME/XDG directories before serving either endpoint. Chromium
  exercised bad/unlisted Host, spoofed forwarding headers, unauthenticated
  media, missing CSRF, wrong Origin, CORS/preflight, and cross-origin form
  logout; no real sist2 endpoint or mapped files were involved.
- **R — real sist2 contract:**
  `SEARCH_ARPA_SIST2_FIXTURE_URL=http://127.0.0.1:14091`
  `SEARCH_ARPA_SIST2_FIXTURE_CONTAINER=search-arpa-reconcile-check`
  `SEARCH_ARPA_SIST2_FIXTURE_ROOT="$FIXTURE"`
  `uv run pytest tests/integration/test_sist2_contract.py -q` — 5 passed.
  Fixture: only synthetic text, one generated JPEG, a synthetic Trash target,
  pinned sist2 `4.1.2` SQLite image digest, private HOME/XDG paths, one verified
  fixture mount, and loopback port 14091.
- **T — real Trash and reconciliation:**
  `SEARCH_ARPA_TRASH_REAL_FIXTURE=1`
  `SEARCH_ARPA_SIST2_FIXTURE_CONTAINER=search-arpa-reconcile-check`
  `SEARCH_ARPA_TRASH_FIXTURE_ROOT="$FIXTURE"`
  `SEARCH_ARPA_TRASH_APP_ROOT="$APP_ROOT"`
  `SEARCH_ARPA_TRASH_APP_URL=http://127.0.0.1:53471`
  `SEARCH_ARPA_TRASH_APP_PORT=53471`
  `uv run pytest tests/integration/test_trash_real_fixture.py -q` — 1 passed
  in 10.95 seconds. The isolated app process used a test-only in-process opt-in
  for Trash. The test moved only its marked synthetic file to private GIO Trash,
  checked pre-refresh `/fts/d/{sid}` HTTP 200, ran the pinned CLI's incremental
  `scan` and `sqlite-index`, restarted the disposable container, then verified
  a real 404 cleared stale suppression. The example configuration keeps
  mappings read-only; the test override was used before the production M3 gate
  was opened.
- **A24 — real recreate and search reappearance:**
  `SEARCH_ARPA_TRASH_REAL_FIXTURE=1 SEARCH_ARPA_SIST2_FIXTURE_CONTAINER=search-arpa-a24-20261130-sist2 SEARCH_ARPA_TRASH_SIST2_PORT=14103 SEARCH_ARPA_TRASH_FIXTURE_ROOT="$PWD/.fixture-a24-20261130" SEARCH_ARPA_TRASH_APP_ROOT="$PWD/.fixture-a24-app-20261130" SEARCH_ARPA_TRASH_APP_URL=http://127.0.0.1:14104 SEARCH_ARPA_TRASH_APP_PORT=14104 UV_CACHE_DIR=/tmp/search-arpa-uv-cache UV_LINK_MODE=copy uv run --offline pytest tests/integration/test_trash_real_fixture.py -q`
  — **1 passed in 32.93 seconds** against the pinned 4.1.2 fixture and marked
  synthetic file. After a real GIO move, confirmed 404 reconciliation, and
  path recreation, one `scan --incremental`, `sqlite-index --rebuild`, and
  restart still returned no result. Repeating that exact refresh cycle made
  the recreated file searchable; the old synthetic item remained in private
  XDG Trash and no stale reconciliation remained. Both fixture roots and the
  container were isolated and verified before the test. This is a tested
  workaround, not a claim that one refresh always exposes a recreated path.
- **A22 — interruption recovery around synthetic GIO:**
  `UV_CACHE_DIR=/tmp/search-arpa-uv-cache uv run pytest tests/test_api.py::test_restart_with_interrupted_synthetic_operation_never_retries_or_claims_success -q`
  — 2 passed. The first case restarted after marking an item `processing` but
  before GIO; the second performed a real GIO move of only a marked synthetic
  file before app startup recovery. Both recovered as `unknown` without retry;
  the second retained exactly one private Trash item. This simulates the durable
  crash window and does not kill an OS process.
- **E — browser reconciliation state:**
  `SEARCH_ARPA_APP_URL=http://127.0.0.1:53471`
  `SEARCH_ARPA_TEST_SECRET_FILE="$APP_ROOT/state/search.arpa/bootstrap-secret"`
  `pnpm --dir frontend exec playwright test --grep 'offers read-only reconciliation'`
  — 1 passed using Chromium against the synthetic app in default mode; the UI
  showed reconciliation and disabled Trash.
- **B — full browser fixture:**
  `SEARCH_ARPA_APP_URL=http://127.0.0.1:36961`
  `SEARCH_ARPA_TEST_SECRET_FILE="$APP_ROOT/test-secret"`
  `SEARCH_ARPA_E2E_TRASH_ENABLED=1`
  `pnpm --dir frontend exec playwright test` — 5 passed, 1 skipped. The
  `status` case was skipped because this was the test-only Trash opt-in run;
  the complementary default-mode E2E had already verified the safe disabled
  state. Chromium exercised search, image gallery, shift selection, the fixed
  synthetic refresh wrapper, and actual GIO Trash of only the synthetic target.
  The app and private Trash used separate synthetic XDG locations; the mapped
  corpus and Trash data shared the workspace Btrfs filesystem.
- **W — built wheel:**
  ```sh
  UV_CACHE_DIR=/tmp/search-arpa-uv-cache uv build --wheel --out-dir /tmp/search-arpa-wheel-smoke-20261130
  UV_CACHE_DIR=/tmp/search-arpa-uv-cache uv venv --python 3.13 /tmp/search-arpa-wheel-smoke-20261130/.venv
  UV_CACHE_DIR=/tmp/search-arpa-uv-cache UV_PROJECT_ENVIRONMENT=/tmp/search-arpa-wheel-smoke-20261130/.venv uv sync --locked --project . --no-dev
  UV_CACHE_DIR=/tmp/search-arpa-uv-cache uv pip install --python /tmp/search-arpa-wheel-smoke-20261130/.venv/bin/python --no-deps --force-reinstall /tmp/search-arpa-wheel-smoke-20261130/search_arpa-0.1.0-py3-none-any.whl
  ```
  Launch its `create_app` with an explicit synthetic
  `AppConfig()` and fetch only `/`, the packaged JavaScript bundle, and the
  app-local `/api/health`. Results: homepage 200, JavaScript 200 (241,268
  bytes), app health 200; the wheel contained three static files. No Node
  process served the installed app.
- **F — configured refresh command:**
  `UV_CACHE_DIR=/tmp/search-arpa-uv-cache uv run pytest tests/test_api.py::test_refresh_runs_only_the_explicit_operator_argv -q`
  — passed with a synthetic Python argv that wrote only under pytest's
  temporary directory. The endpoint checked the synthetic `/i` contract
  before and after; this is a process/API test, not an upstream refresh test.
- **S/X — mocked browser flows:**
  `SEARCH_ARPA_APP_URL=http://127.0.0.1:18772 pnpm --dir frontend exec playwright test tests/e2e/selection-mock.spec.ts tests/e2e/rendering-safety-mock.spec.ts`
  — 2 passed using Chromium against Vite with all `/api/*` responses mocked.
  They covered index status, select-page, clear-selection, review cancellation
  without a commit request, and hostile synthetic names, paths, snippets, tags
  and preview text without injected elements or script execution. These tests
  made no filesystem changes and are not counted as real integration tests.
- **C — prepare without commit:**
  `UV_CACHE_DIR=/tmp/search-arpa-uv-cache uv run pytest tests/test_api.py::test_preparing_then_cancelling_trash_leaves_synthetic_file_untouched -q`
  — 1 passed. The actual app API prepared a review against a generated
  temporary regular file while sist2 HTTP was mocked. The test confirmed its
  bytes remained unchanged, no Trash directory appeared, and no stale journal
  entry was recorded. It did not call GIO or the commit endpoint.
- **J — index status:**
  `UV_CACHE_DIR=/tmp/search-arpa-uv-cache uv run pytest tests/test_api.py::test_reconcile_requires_verified_document_absence_and_trash_stays_disabled -q`
  — 1 passed against the synthetic HTTP transport. It checked authenticated
  pending-reconciliation counts before and after a mocked 404; this is not a
  substitute for the separately recorded real A23 fixture run.

## A01–A30

| ID | Status | Evidence and remaining scope |
|---|---|---|
| A01 | Partial | R verified real `/i` and search; W verified the installed wheel's homepage and assets. Chromium verified empty queries do not request or reveal corpus results and direct `/search` loads the app shell. Mock-only Chromium also verifies unsupported compatibility and capability-discovery errors appear inline without sending lexical requests. Other empty/error/capability states remain incompletely browser-tested. |
| A02 | Partial | R found synthetic content and filename terms; real app browser search previously passed. Snippet matching is verified only for the fixture phrase. |
| A03 | Pass for tested fixture | The pinned sist2 `4.1.2` SQLite fixture scanned a generated PNG with `--ocr-images --ocr-lang eng`; real `/fts/search` found its synthetic OCR word `orange` with `searchInPath: false` (covered by both recorded real contract runs). PDF OCR remains unverified. |
| A04 | Partial | Pinned-fixture tests verified `café`, `résumé`, embedded quotes, comma and hyphen punctuation, and an unterminated quote returning no hits through the real app adapter. Other query syntax combinations remain unverified. |
| A05 | Partial | Real app/upstream fixture verified index, MIME, relative path, inclusive byte-size, and Unix-second date filters. The UI exposes those controls and Chromium verifies the request mappings, including UTC-day date bounds and clear-all behavior through mock responses. Synthetic API coverage confirms generic tags map to sist2's `tags` filter; real tag data and other path forms remain unverified. |
| A06 | Pass for tested fixture | The pinned real app/upstream fixture paged three equal-size records without loss or duplication, and paged name, newest-first mtime, and largest-first size sorts without duplicate or missing records on an unchanged index. Concurrent-index pagination remains unverified. |
| A07 | Partial | A pinned-fixture Chromium run verified Back/Forward restores the query, selected index filter, and matching results against real sist2 searches. Synthetic Chromium coverage forces a late response after cancellation and verifies no stale overwrite; that race remains unverified with the real upstream. |
| A08 | Partial | R verified file metadata, exact text preview, original bytes, attachment disposition, normal and suffix ranges through the real app and pinned fixture; unsatisfiable/multi-range requests return 416. The app forwards bounded chunks and rejects an oversized declared length before sending a response. Other content types remain unverified. |
| A09 | Partial | Pinned-fixture Chromium runs verified a hostile synthetic filename, FTS snippet, and exact script string in text preview remain inert, and verified real `text/html` plus sist2 4.1.2 `image/svg` files return 415 for inline preview while preserving exact bytes as attachment downloads. No injected elements, window markers, page errors, or filesystem changes were observed. Mock-only Chromium additionally covers hostile paths and tags. Other payload/format combinations remain unverified. |
| A10 | Blocked | Fixture `/i` reported `models: []`. The adapter has a synthetic unit test for the public-source `model`/`embedding`/`sort: embedding` body mapping, while the API returns 503 before the upstream transport for every visual request. There is no compatible checkpoint, tokenizer asset, indexed vector data, parity test, or semantic top-k test. Visual search stays disabled. |
| A11 | Partial | Real-app Chromium confirmed Visual is disabled while Text remains available when `/i` reports no models. Synthetic API tests cover discovery of registered models, URL redaction, duplicate/invalid metadata rejection, and fail-closed Visual capability. Mock-only Chromium verifies registered model status is rendered while Visual remains unavailable, with the missing encoder/tokenizer/indexed-vector compatibility gate explained inline. Eight synthetic unit cases reject missing token IDs and any model output that is not finite and 512-dimensional, check the canonical OpenAI CLIP byte-map edge case for `í`, parse a synthetic Hugging Face BPE tokenizer structure, and exercise a mocked inference session; full BPE/tokenizer parity is unverified. No real checkpoint or asset parity test is available. |
| A12 | Partial | Mock-only Chromium verifies the Privacy view offers only present `pii.*` tags, sends a selected PII tag as the search filter, and displays unknown detection coverage when none are available. Generic tag mapping has synthetic API coverage. No real PII plugin or tagged sist2 fixture has been tested. |
| A13 | Pass for tested fixture | A fresh pinned-fixture browser run exercised individual checkbox, select-page, deselect-all, shift-range across ten visible synthetic records, and resets after real sort, index-filter, view, and query changes. It observed no Trash commit and all files remained unchanged. Mock-only Chromium additionally covers MIME, tag, path, size, date, clear-all, and Back state. See the recorded real-app selection reset flow above. |
| A14 | Pass for tested fixture | Real-app Chromium opened and cancelled the review with a test-only Trash capability override and observed no commit request; all 10 synthetic corpus files remained and no Trash directory was created. The only persisted state was the short-lived prepared intent allowed by the acceptance case. |
| A15 | Pass for tested fixture | T and the 2026-12-01 normal-entrypoint rerun moved one selected synthetic regular file into private GIO Trash and verified its `.trashinfo` and bytes. The latest run used the production M3 gate with an explicit fixture-only writable mapping, no test override, and successful stale reconciliation. This does not establish all filesystem implementations. |
| A16 | Pass for tested synthetic path cases | The targeted eight-case API/filesystem matrix ran as unprivileged UID 1000 with GIO installed. Missing, mode-read-only, mode-inaccessible, directory, FIFO, disappeared-after-review, replaced, and symlinked targets were refused; the outside sentinel stayed unchanged and no Trash entry was created. Separate/read-only mount permission behavior remains untested. |
| A17 | Pass for tested API and GIO fixture paths | Synthetic API tests tamper with a signed file reference and reject it with 404, reject an unknown intent ID with 404, reject an expired intent with 410, and reject a valid intent from another authenticated session with 404; each leaves the marked target unchanged and creates no Trash entry. The real private-GIO API integration test replays a completed request with its original key, rejects a different key with 409, and verifies the private Trash still contains exactly one item. These checks do not cover a full browser attack suite. |
| A18 | Pass for tested synthetic path cases | The 21-test unprivileged suite covers traversal, absolute/ambiguous path fields, symlink ancestors/files, hard links, directories/FIFOs, changed identity, and replacement with an outside synthetic sentinel; it also performs one actual GIO move of a marked synthetic file to private XDG Trash. Cross-device `st_dev` refusal has mocked metadata coverage only, and real cross-device mounts plus other batch combinations remain unverified. |
| A19 | Pass for tested archive/rewrite cases | A real pinned fixture search returned a synthetic ZIP member whose `/f/{sid}` route served the backing ZIP; the real app refused preview, download, and Trash preparation while archive bytes remained unchanged. A second pinned fixture produced a real 308 for non-empty `rewriteUrl`; the real app's preview returned a sanitized 502 without contacting the synthetic Location listener, and Trash capability stayed off. Synthetic API tests reject local Trash mappings for absolute and relative rewrites; a normal live fixture reports empty `rewriteUrl`. Nested archives and other formats remain unverified. |
| A20 | Pass for tested pre-commit replacement | The targeted synthetic API/filesystem case atomically replaced the selected file after review and before commit; commit refused it and preserved the replacement and outside sentinel. Concurrent replacement at the GIO call boundary remains unverified and is a documented residual race. |
| A21 | Pass for tested fixture | The pinned real sist2 fixture indexed one synthetic file under two indexes. The real app returned both hits, deduplicated prepare to one action, performed one GIO Trash move, preserved an outside sentinel, then suppressed both results. Other overlapping mount aliases remain untested. |
| A22 | Pass for tested synthetic GIO fixture paths | A child app process was actually terminated after the durable processing marker before GIO and after a real GIO move before the journal outcome. Restart marked both operations unknown, did not retry, and did not claim success. The pre-GIO file remained; the post-GIO file remained as the single private Trash item. Power loss and kernel/storage failures were not tested. |
| A23 | Pass for tested fixture | T observed the real stale ID before refresh, ran the documented pinned scan/index CLI sequence, restarted sist2, and cleared suppression only after real `/fts/d/{sid}` 404. J also verifies the authenticated status API reports pending counts around a synthetic reconciliation case. |
| A24 | Pass for tested fixture with refresh caveat | The pinned fixture's real app test moved the marked file to private GIO Trash, reconciled its 404, recreated the same path, then repeated the documented `scan --incremental`, `sqlite-index --rebuild`, and restart sequence after the first cycle returned no result. Search.arpa then returned the recreated file; the original remained in private Trash and reconciliation was clear. One refresh cycle did not surface it in this fixture, so operators must verify search results and repeat refresh when needed. |
| A25 | Pass for tested hostile-origin cases | The real FastAPI app and separate synthetic attacker origin ran on dedicated loopback ports after preflight verified free ports, fixture markers, zero mappings, `httpx.MockTransport`, and isolated HOME/XDG directories. Chromium rejected bad/unlisted Host, unauthenticated media, missing CSRF, wrong Origin, cross-origin preflight, cross-origin JSON fetch and form logout; spoofed forwarding headers were ignored, no permissive CORS header was emitted, and the authenticated session survived the cross-origin logout attempt. Synthetic API tests prove rejected writes do not reach upstream. Other Host spellings and browser-origin combinations remain untested. |
| A26 | Partial | The pinned fixture verified SQLite `/status` returns 500 and the adapter refuses redirects. Synthetic MockTransport tests cover 500 sanitization, redirects, timeout, connection failure, malformed JSON, incompatible object/list schemas, and the rule that only document 404 means absent. The failure matrix has not been repeated against the real fixture. |
| A27 | Partial | Chromium blocked every origin except the isolated Vite app and executed a generated synthetic ONNX graph with the real `onnxruntime-web` WASM runtime; the local session route was mocked. This verifies offline runtime wiring, not the required installed CLIP model. No model is installed, and semantic inference remains unverified. |
| A28 | Partial | Mock-only Chromium at 375px verifies the expanded path/size/date filter panel and the Images-mode Visual compatibility explanation render without horizontal overflow; the screenshot was visually inspected and removed. Keyboard tests verify preview and Trash review dialogs trap Tab/Shift+Tab, close on Escape, and return focus to their trigger. The synthetic keyboard flow also selects a result with Space, opens its preview with Enter, and cancels the Trash review with Escape without sending a commit request. Chromium checks WCAG AA contrast for result titles, metadata, and the footer. Existing Chromium coverage exercises keyboard search, gallery controls, shift selection, and the status panel. Full palette and screen-reader review remain. |
| A29 | Pass for isolated systemd user fixture | The example unit was installed/enabled in a private temporary systemd user manager, served health on loopback, survived service restart with its synthetic secret unchanged, stopped cleanly, and auto-started after the private manager restarted. The test used a dummy unreachable upstream and made no sist2 requests. It did not modify or verify the host's actual user manager at login. |
| A30 | Pass for tested unavailable-backend case | The synthetic API test removes GIO from the app process's private `PATH`; Trash capability is false and prepare returns 503 before document lookup, leaving the synthetic file intact with no Trash entry. The example configuration remains read-only. A real headless session and read-only/unsupported mount failures remain untested. |

### M4 refresh control extension

The Status panel exposes **Run configured refresh** only when the operator has
set a fixed absolute executable and argument list and search.arpa runs as an
unprivileged user. The endpoint invokes it without a shell, discards output,
enforces the configured timeout, and checks sist2 `/i` compatibility before
and after. The synthetic process/API test F verifies those request boundaries.
The wrapper's actual scan/index/reload behavior must be configured and verified
by the owner; this extension does not upgrade A23 beyond the disposable real
fixture result above.

On branch `feat/search-arpa-m0` at code commit `429a0a6`,
`UV_CACHE_DIR=/tmp/search-arpa-uv-cache ./scripts/quality.sh --full --base main`
passed **11 checks in 34 seconds**, including pytest, frontend unit/Biome/
TypeScript/build, and deterministic RepoWise health, security, and doc-drift.
Playwright was skipped because no app URL and test-secret were provided; the
synthetic browser suite and real-fixture browser checks are recorded separately
above. The informational RepoWise risk report was unavailable or timed out.
Required remaining product gates are listed in [limitations](limitations.md),
and release acceptance remains partial.

## sist2 4.2.1 contract verification — 2026-12-01

The compatibility gate was extended from one exact version to the tested list
`["4.1.2", "4.2.1"]`. Before enabling the second version, the real contract
suite was executed against both releases. Each run used a separate disposable
fixture built from the documented commands, a fixture-local HOME/XDG, one
synthetic `$FIXTURE` mount at `/fixture`, the required synthetic-fixture marker
file, and a loopback-only published port. The tests re-check the image digest,
mount, and port through `docker inspect` on every request.

- **sist2 4.2.1** — the official image resolved to amd64 digest
  `sha256:3b9d8043e4a6dda9d92e67d9766ecf865e97721abb1751425adec4398d357e05`;
  container `search-arpa-421-fixture`; fixture
  `/tmp/opencode/search-arpa-fixture-421`; port `127.0.0.1:14091`.
  `SEARCH_ARPA_SIST2_FIXTURE_VERSION=4.2.1` and
  `SEARCH_ARPA_SIST2_FIXTURE_IMAGE_DIGEST=sha256:3b9d8043e4a6dda9d92e67d9766ecf865e97721abb1751425adec4398d357e05`
  were set alongside the three required fixture variables, and
  `UV_CACHE_DIR=/tmp/search-arpa-uv-cache uv run pytest tests/integration/test_sist2_contract.py -q`
  completed with **9 passed, 2 skipped**.
- **sist2 4.1.2 regression** — the pinned digest
  `sha256:c855c5f72b5c6d260b096ed0385e97e3abf076fcf1c4e900df0cae35b6b3ef99`
  was pulled and built into a fresh `search-arpa-412-fixture` at
  `/tmp/opencode/search-arpa-fixture-412`, published at `127.0.0.1:14092`. The
  same command with only the three required fixture variables and the default
  version/digest settings completed with **9 passed, 2 skipped**.

The two skips in each run are the optional overlap and archive scenarios, which
require additional environment flags; they are not counted as passes. Both runs
covered `/i` metadata, lexical search and highlighting, composite IDs,
`/fts/d` lookup, original bytes and ranges, thumbnails, synthetic Trash target
metadata, OCR text search, and the SQLite `/status` 500. The 4.2.1 `/fts/d`
response adds extracted `content` and image `videoc`/`width`/`height`; the test
now asserts the required `name`/`extension`/`path` subset, and no application
code needed to change. The 4.2.1 OCR output for the synthetic PNG is noisier,
so the suite keeps the single-token `orange` query instead of the full phrase.

`UV_CACHE_DIR=/tmp/search-arpa-uv-cache ./scripts/quality.sh --fast` passed
**8 checks** on the branch, with pytest reporting **83 passed, 13 skipped**.
Playwright was skipped because no app URL and test-secret were provided.

On branch `feat/verify-sist2-4.2.1` at code commit `31f6a00`,
`UV_CACHE_DIR=/tmp/search-arpa-uv-cache ./scripts/quality.sh --full --base main`
passed **11 checks in 9 seconds**, including pytest, frontend
unit/Biome/TypeScript/build, and deterministic RepoWise health, security and
doc-drift. Playwright was skipped because no app URL and test-secret were
provided. The informational RepoWise risk score was 8.6 (percentile 93.0).
