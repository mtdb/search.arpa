# Verified sist2 contract

## Fixture and version

Gate 0 was exercised against the official `sist2app/sist2:4.1.2` image, pinned
by digest `sha256:c855c5f72b5c6d260b096ed0385e97e3abf076fcf1c4e900df0cae35b6b3ef99`.
The corresponding source tag resolves to commit
[`34bb2cf2dc150c2c933fd9e82a6825a8dd353271`](https://github.com/sist2app/sist2/tree/34bb2cf2dc150c2c933fd9e82a6825a8dd353271).
The HTTP contract fixture used the SQLite search backend, one synthetic index
named `synthetic-main`, and only files generated under a unique disposable
directory. Its original `/tmp` location was suitable for read-only HTTP tests.
Its container mounted that directory at `/fixture`, used fixture-local HOME and
XDG directories, and published container port 4090 only at
`127.0.0.1:14091`. Before requests, `docker inspect` confirmed the image digest,
container state, mount source/destination, and exact loopback port mapping.
No owner service, index, configuration, credential, file, or model was used.

The corpus contained synthetic text files `coast-notes.txt` and
`mountain-notes.txt`, a synthetic Trash target, a generated block-color JPEG
`synthetic-image.jpg`, and a generated OCR image `synthetic-ocr-note.png`
containing only “SYNTHETIC OCR PROOF ORANGE ORBIT 731”.
No third-party code or model assets were copied into the project. The upstream
repository and image state that sist2 is GPL-3.0; this project uses observed
protocol behavior and does not copy upstream implementation code.

To reproduce the fixture, create isolated directories and the synthetic text
files, then generate the block-color JPEG (using a dedicated path in place of
`$FIXTURE`):

```sh
docker pull sist2app/sist2@sha256:c855c5f72b5c6d260b096ed0385e97e3abf076fcf1c4e900df0cae35b6b3ef99
mkdir -p "$FIXTURE"/{corpus/nested,indexes,home,xdg-config,xdg-cache,xdg-state}
printf 'SYNTHETIC FIXTURE: hidden beach photo described in words, token coast-fixture-241.\n' > "$FIXTURE/corpus/coast-notes.txt"
printf 'SYNTHETIC FIXTURE: mountain snow report, token alpine-fixture-582.\n' > "$FIXTURE/corpus/mountain-notes.txt"
printf 'SYNTHETIC FIXTURE: trash integration token trash-fixture-913.\n' > "$FIXTURE/corpus/trash-target-fixture-913.txt"
printf 'SYNTHETIC RANGE FIXTURE: byte range verification 0123456789.\n' > "$FIXTURE/corpus/range-note.txt"
printf 'SYNTHETIC FILTER FIXTURE: nested coast trail, token coast-nested-010.\n' > "$FIXTURE/corpus/nested/coast-folder-fixture-010.txt"
printf 'SYNTHETIC QUERY FIXTURE: café résumé quotes "quoted phrase", token query-special-731.\n' > "$FIXTURE/corpus/query-notes.txt"
touch -d @1735689600 "$FIXTURE/corpus/coast-notes.txt"
touch -d @1767225600 "$FIXTURE/corpus/nested/coast-folder-fixture-010.txt"
printf 'SYNTHETIC TIE FIXTURE: tie-fixture-777 equal-size result.\n' > "$FIXTURE/corpus/tie-a-fixture-777.txt"
cp "$FIXTURE/corpus/tie-a-fixture-777.txt" "$FIXTURE/corpus/tie-b-fixture-777.txt"
cp "$FIXTURE/corpus/tie-a-fixture-777.txt" "$FIXTURE/corpus/tie-c-fixture-777.txt"
printf 'SYNTHETIC SORT FIXTURE: common sort needle 417 alpha.\n' > "$FIXTURE/corpus/sort-alpha.txt"
printf 'SYNTHETIC SORT FIXTURE: common sort needle 417 bravo with a longer line.\n' > "$FIXTURE/corpus/sort-bravo.txt"
printf 'SYNTHETIC SORT FIXTURE: common sort needle 417 charlie.\n' > "$FIXTURE/corpus/sort-charlie.txt"
touch -d @1735689600 "$FIXTURE/corpus/sort-alpha.txt"
touch -d @1767225600 "$FIXTURE/corpus/sort-bravo.txt"
touch -d @1740787200 "$FIXTURE/corpus/sort-charlie.txt"
# Generate synthetic images with ImageMagick; no source photo is used.
convert -size 640x480 xc:white -fill '#3b82f6' -draw 'rectangle 0,0 319,479' -fill '#f97316' -draw 'rectangle 320,0 639,479' -quality 88 "$FIXTURE/corpus/synthetic-image.jpg"
convert -size 1600x500 xc:white -fill black -font DejaVu-Sans -pointsize 96 -gravity center -annotate 0 'SYNTHETIC OCR PROOF ORANGE ORBIT 731' "$FIXTURE/corpus/synthetic-ocr-note.png"
docker run --rm --network none --read-only --tmpfs /tmp \
  -e HOME=/fixture/home -e XDG_CONFIG_HOME=/fixture/xdg-config \
  -e XDG_CACHE_HOME=/fixture/xdg-cache -e XDG_STATE_HOME=/fixture/xdg-state \
  -v "$FIXTURE:/fixture" sist2app/sist2@sha256:c855c5f72b5c6d260b096ed0385e97e3abf076fcf1c4e900df0cae35b6b3ef99 \
  scan --threads 1 --ocr-images --ocr-lang eng --thumbnail-count 1 --name synthetic-main \
  --output /fixture/indexes/main.sist2 /fixture/corpus
docker run --rm --network none --read-only --tmpfs /tmp \
  -e HOME=/fixture/home -e XDG_CONFIG_HOME=/fixture/xdg-config \
  -e XDG_CACHE_HOME=/fixture/xdg-cache -e XDG_STATE_HOME=/fixture/xdg-state \
  -v "$FIXTURE:/fixture" sist2app/sist2@sha256:c855c5f72b5c6d260b096ed0385e97e3abf076fcf1c4e900df0cae35b6b3ef99 \
  sqlite-index --search-index /fixture/indexes/search.sist2 /fixture/indexes/main.sist2
docker run -d --name search-arpa-sist2-fixture --restart=no \
  -p 127.0.0.1:14091:4090 --read-only --tmpfs /tmp \
  -e HOME=/fixture/home -e XDG_CONFIG_HOME=/fixture/xdg-config \
  -e XDG_CACHE_HOME=/fixture/xdg-cache -e XDG_STATE_HOME=/fixture/xdg-state \
  -v "$FIXTURE:/fixture" \
  sist2app/sist2@sha256:c855c5f72b5c6d260b096ed0385e97e3abf076fcf1c4e900df0cae35b6b3ef99 \
  web --bind 0.0.0.0:4090 --search-index /fixture/indexes/search.sist2 \
  /fixture/indexes/main.sist2
```

Before running the contract tests, verify that `docker inspect` shows the pinned
image, only the disposable fixture mount, and the loopback mapping above. The
tests refuse non-loopback URLs and verify that the explicit port matches the
container's loopback-only Docker binding. Teardown with
`docker rm -f search-arpa-sist2-fixture` and remove only the dedicated `$FIXTURE`
directory. For the actual run, the equivalent container was named
`search-arpa-m0-sist2` and removed after recording results.

Run the real contract tests with:

```sh
SEARCH_ARPA_SIST2_FIXTURE_URL=http://127.0.0.1:14091 \
SEARCH_ARPA_SIST2_FIXTURE_CONTAINER=search-arpa-m0-sist2 \
SEARCH_ARPA_SIST2_FIXTURE_ROOT="$FIXTURE" \
uv run pytest tests/integration/test_sist2_contract.py -q
```

Without all three explicit fixture variables, pytest skips the real-fixture
tests. A skip is not a real integration pass.
`SEARCH_ARPA_SIST2_FIXTURE_VERSION` and
`SEARCH_ARPA_SIST2_FIXTURE_IMAGE_DIGEST` select the release and pinned digest
under test; they default to `4.1.2` and its digest. Use them to repeat the same
suite against a separately provisioned fixture for another supported version.

## Observed HTTP behavior

The requests below are those emitted by the release's bundled Vue client or
direct read-only media/document routes. The client implementation is at
[`Sist2Api.js`](https://github.com/sist2app/sist2/blob/34bb2cf2dc150c2c933fd9e82a6825a8dd353271/sist2-vue/src/Sist2Api.js),
and the SQLite query builder is at
[`Sist2SqliteQuery.js`](https://github.com/sist2app/sist2/blob/34bb2cf2dc150c2c933fd9e82a6825a8dd353271/sist2-vue/src/Sist2SqliteQuery.js).
Routes are implemented in
[`serve.c`](https://github.com/sist2app/sist2/blob/34bb2cf2dc150c2c933fd9e82a6825a8dd353271/src/web/serve.c)
and [`web_fts.c`](https://github.com/sist2app/sist2/blob/34bb2cf2dc150c2c933fd9e82a6825a8dd353271/src/web/web_fts.c).

| Route | Verified method and behavior |
|---|---|
| `/i` | `GET`, HTTP 200. Reports `version`, `searchBackend`, `indices` and per-index integer `id`, `name`, `root`, `rewriteUrl`, timestamp and `models`. The 4.1.2 and 4.2.1 fixtures both reported `sqlite`, no models, and the same top-level field set. Both builds exposed `/fixture/corpus/` in `root`; treat it as untrusted diagnostic metadata, never as a host authorization path. |
| `/status` | `GET`, HTTP 500 with SQLite in this fixture. In this version the implementation calls the Elasticsearch status helper even when SQLite search is selected. Do not use it as SQLite health. |
| `/fts/search` | `POST` JSON, HTTP 200. The original client sends fields such as `pageSize`, `sort`, optional `query`, `fetchAggregations`, `highlight`, `highlightContextSize`, `searchInPath`, filters, and cursor `after`. |
| `/fts/d/{sid}` | `GET`, HTTP 200 for the tested document and JSON metadata body. Requires the exact composite ID described below; the decimal `_id` used directly returns 404. 4.1.2 returned exactly `name`, `extension`, and `path`. 4.2.1 returned those same fields plus extracted `content` for text documents and `videoc`/`width`/`height` for images; treat the additions as optional and only depend on the required subset. |
| `/f/{sid}` | `GET`, HTTP 200 for the tested synthetic text and image originals. Text response had `Accept-Ranges: bytes`, `Cache-Control: no-store`, inline disposition, and the correct text MIME. A fresh pinned fixture returned HTTP 206 and exact `Content-Range`/body for `Range: bytes=0-8`. A separate pinned fixture scanned with `--rewrite-url http://127.0.0.1:14155/redirected/` returned HTTP 308 and `Location: http://127.0.0.1:14155/redirected//synthetic-note.txt`; the request did not follow that Location. Do not follow redirects for untrusted rewrites. |
| `/t/{sid}` | `GET`, HTTP 200 for the generated JPEG thumbnail. Release 4.1.2 returned a WebP (`RIFF` magic) body while labeling it `Content-Type: image/jpeg`; validate/sniff bytes or normalize MIME in the application. |
| `/fts/mimetypes`, `/fts/dateRange`, `/fts/tags` | Source and original client establish `GET`; not required for the initial lexical slice. |
| `/fts/paths`, `/fts/suggestTags` | Source and original client establish `POST`; paths takes JSON fields including `indexId`, `minDepth`, `maxDepth`, and optional `prefix`; tag suggestions takes a JSON string prefix. |

Tested lexical request:

```json
{"pageSize":10,"sort":"score","fetchAggregations":true,"query":"coast","searchInPath":true,"highlight":true,"highlightContextSize":20}
```

The actual result had a `hits.hits` array. Its synthetic text hit included
`_id: "2673420324883660803"`, `_source` fields `extension`, `name`, `path`,
`index`, `thumbnail`, `mime`, `size`, `embedding`, and `sort`. A content
highlight was returned as a string containing `<mark>` tags when requested.
With `fetchAggregations: true`, SQLite returned exact `aggregations.total_count`
and `total_size` integer values for this fixed fixture. Search uses the same
array from `sort` as the next request's `after` cursor; the cursor is tied to the
query by the client state, so this app must bind its own opaque cursor to the
normalized query and filters.

The original contract command completed with `5 passed` after adding the
synthetic Trash target. The expanded suite was run against a fresh isolated
fixture at `http://127.0.0.1:32769` and completed with `6 passed`, including
search for OCR-extracted text with `searchInPath: false`. A separate app smoke
check against the earlier fixture
verified app login, capabilities, lexical search, text preview, attachment
download, MIME filtering, and the WebP-sniffed thumbnail route. The app was
served from its built static frontend in Chromium; home, result list, and image
gallery showed no browser errors. A final browser run against the rebuilt app
and fixture completed with `3 passed`, covering keyboard lexical search, the
configured index filter, the generated image gallery, and the two-step real
Trash flow. A focused shift-range selection test also passed against the real
app and fixture. The review dialog screenshot was inspected; it showed the
selected synthetic file, host path, size, and explicit confirm control.
The latest expanded Chromium suite against the same pinned sist2 fixture and a
separate synthetic app fixture completed with `5 passed, 1 skipped`; it also
verified the configured refresh control and shift selection. The Trash E2E was
explicitly enabled only for that disposable fixture. Its private GIO Trash and
mapped synthetic corpus were on the same Btrfs filesystem; the test confirmed
the synthetic `.trashinfo` original path and only that file's movement.

### sist2 4.2.1 verification — 2026-12-01

The official `sist2app/sist2:4.2.1` image resolved to the amd64 manifest digest
`sha256:3b9d8043e4a6dda9d92e67d9766ecf865e97721abb1751425adec4398d357e05`.
A separate isolated fixture was built exactly like the documented 4.1.2 one:
same synthetic corpus, same `scan`/`sqlite-index`/`web` commands, one `$FIXTURE`
mount at `/fixture`, fixture-local HOME and XDG directories, the required
`.search-arpa-synthetic-fixture` marker, and container port 4090 published only
at `127.0.0.1:14091`. The run used the container
`search-arpa-421-fixture` with fixture root
`/tmp/opencode/search-arpa-fixture-421`. The suite's `docker inspect` check
compares the container image against the configured digest and the mount and
loopback binding against the fixture on every request.

Observed behavior:

- `/i` reported `version: "4.2.1"`, `searchBackend: "sqlite"`,
  `indices[0].root: "/fixture/corpus/"`, `indices[0].models: []`, and the same
  top-level field set as 4.1.2.
- `/fts/search` returned the same request/response shape. `hit.sort` remains at
  the hit top level, which is what the adapter's `_sort_values` reads, so
  cursor pagination is unaffected. `aggregations.total_count`,
  `aggregations.total_size`, and the `content` highlight entry were present.
- `/fts/d/{sid}` is an additive change. Text documents also return their
  extracted `content`; images additionally return `videoc`, `width`, and
  `height`. `validate_document` reads only `name`, `extension`, and `path`, so
  no application code changed. The contract test now asserts that required
  subset instead of exact dictionary equality.
- `/f/{sid}`, `/t/{sid}`, `/fts/mimetypes`, `/fts/tags`, and `/fts/dateRange`
  behaved the same as in 4.1.2.
- OCR text search still found the generated PNG with
  `{"query": "orange", "searchInPath": false}`. The 4.2.1 OCR output for that
  synthetic image is noisier (`HETIC OCR PROOF ORANGE ORBTI`), so the suite
  keeps the single-token query and does not assert the full phrase.
- `/status` still returned HTTP 500 with SQLite. The app does not use it.

Exact reproduction, using the same synthetic corpus as the 4.1.2 section above
and a unique `$FIXTURE` directory:

```sh
docker pull sist2app/sist2@sha256:3b9d8043e4a6dda9d92e67d9766ecf865e97721abb1751425adec4398d357e05
mkdir -p "$FIXTURE"/{corpus/nested,indexes,home,xdg-config,xdg-cache,xdg-state}
# Create the synthetic text files, fixed mtimes, JPEG and OCR PNG, and the
# .search-arpa-synthetic-fixture marker exactly as in the 4.1.2 section.
docker run --rm --network none --read-only --tmpfs /tmp \
  -e HOME=/fixture/home -e XDG_CONFIG_HOME=/fixture/xdg-config \
  -e XDG_CACHE_HOME=/fixture/xdg-cache -e XDG_STATE_HOME=/fixture/xdg-state \
  -v "$FIXTURE:/fixture" \
  sist2app/sist2@sha256:3b9d8043e4a6dda9d92e67d9766ecf865e97721abb1751425adec4398d357e05 \
  scan --threads 1 --ocr-images --ocr-lang eng --thumbnail-count 1 \
  --name synthetic-main --output /fixture/indexes/main.sist2 /fixture/corpus
docker run --rm --network none --read-only --tmpfs /tmp \
  -e HOME=/fixture/home -e XDG_CONFIG_HOME=/fixture/xdg-config \
  -e XDG_CACHE_HOME=/fixture/xdg-cache -e XDG_STATE_HOME=/fixture/xdg-state \
  -v "$FIXTURE:/fixture" \
  sist2app/sist2@sha256:3b9d8043e4a6dda9d92e67d9766ecf865e97721abb1751425adec4398d357e05 \
  sqlite-index --search-index /fixture/indexes/search.sist2 /fixture/indexes/main.sist2
docker run -d --name search-arpa-421-fixture --restart=no \
  -p 127.0.0.1:14091:4090 --read-only --tmpfs /tmp \
  -e HOME=/fixture/home -e XDG_CONFIG_HOME=/fixture/xdg-config \
  -e XDG_CACHE_HOME=/fixture/xdg-cache -e XDG_STATE_HOME=/fixture/xdg-state \
  -v "$FIXTURE:/fixture" \
  sist2app/sist2@sha256:3b9d8043e4a6dda9d92e67d9766ecf865e97721abb1751425adec4398d357e05 \
  web --bind 0.0.0.0:4090 --search-index /fixture/indexes/search.sist2 \
  /fixture/indexes/main.sist2
SEARCH_ARPA_SIST2_FIXTURE_URL=http://127.0.0.1:14091 \
SEARCH_ARPA_SIST2_FIXTURE_CONTAINER=search-arpa-421-fixture \
SEARCH_ARPA_SIST2_FIXTURE_ROOT="$FIXTURE" \
SEARCH_ARPA_SIST2_FIXTURE_VERSION=4.2.1 \
SEARCH_ARPA_SIST2_FIXTURE_IMAGE_DIGEST=sha256:3b9d8043e4a6dda9d92e67d9766ecf865e97721abb1751425adec4398d357e05 \
UV_CACHE_DIR=/tmp/search-arpa-uv-cache uv run pytest tests/integration/test_sist2_contract.py -q
```

That run completed with **9 passed, 2 skipped**; the skips are the optional
overlap and archive scenarios that require their own extra environment flags,
and they are not counted as passes. For the regression comparison, a fresh
4.1.2 fixture was built from
`sha256:c855c5f72b5c6d260b096ed0385e97e3abf076fcf1c4e900df0cae35b6b3ef99` with
the same commands and served as `search-arpa-412-fixture` at
`127.0.0.1:14092`; the same suite with only the three fixture variables and the
default version/digest settings also completed with **9 passed, 2 skipped**.
Both supported versions therefore pass the same contract suite.

### IDs, paths, previews, and safety limits

The SQLite hit `_id` is a decimal 64-bit value formed as
`(index_id << 32) | document_id`. The original UI converts it to
`%08x.%08x` (`index_id.document_id`) before `/fts/d`, `/f`, `/t`, `/tag`, or
`/e` requests. The fixture's ID was `2519e59f.00000003` for the coast text file.
The hit's `_source.index` matched `/i`'s index ID. Relative `path` was empty
for files directly under the index root. `name` lacked the extension, which is
separate in `_source.extension`. Names and paths are sist2-escaped strings; the
Vue client applies its `strUnescape` helper.

The pinned 4.1.2 ZIP fixture showed two archive-child signals: the original
client uses `_source.parent` when present, while a real extracted member had no
`parent` field and instead reported `path: "synthetic-archive.zip#"`. Its
`/fts/d/{sid}` response retained that path, and `/f/{sid}` returned the ZIP
bytes (`application/zip`), not the member bytes. The adapter therefore treats
either a `parent` field or `#` in the sist2 path as an archive member and
refuses its preview, download, and Trash preparation. This may conservatively
disable a regular path containing `#`; nested archives and other archive
formats remain unverified. Rewritten URLs and authentication were also not
included. The ID and relative path identify a record only; host filesystem
access still requires a separately configured trusted mapping and current
filesystem identity checks.

SQLite search supports `score`, `size`, `mtime`, `random`, `name`, and
`embedding` sort values in the parser. Observed request fields include `paths`,
`sizeMin`, `sizeMax`, `dateMin`, `dateMax`, `indexIds` (integers), `mimeTypes`,
`tags`, `sortAsc`, `seed`, `after`, `fetchAggregations`, `highlight`,
`highlightContextSize`, `model`, `embedding`, `searchInPath`, and `fuzzy`. The
original client uses FTS5 query text. The expanded disposable fixture verified
the app's filter mappings: `paths: ["nested"]` matches the relative path
`nested` (a leading slash did not match); `sizeMin: 67` includes the
67-byte synthetic mountain note; and `dateMin`/`dateMax` accept inclusive Unix
epoch seconds, with an exact `1735689600` range selecting the file assigned
that mtime. `mimeTypes` and `indexIds` were also exercised. Tags remain
unverified because no synthetic PII/tag plugin data was produced. PII color-
suffixed tags are sent to sist2 by their parent path, since sist2's tag filter
matches descendants of a selected path and excludes exact matches. The app's
real-HTTP search-after test paged three equal-size records with no duplicate or
missing names under an unchanged index. Concurrent index mutation remains
untested. Real app queries also verified an accented `café` phrase and an
embedded quoted phrase; an unterminated quote safely returned HTTP 200 with no
results. The 7-test run against the fresh fixture at `127.0.0.1:14096` also
verified the real app's file metadata response, exact text preview, and
attachment download bytes for a synthetic text record. Generic tag filters and
other malformed query cases remain unverified. The SQLite backend reports
`esVersion: "0.0.0"` and
`esVersionSupported: false`; this is expected for this backend.

The pinned original SQLite query builder sets `model` to the selected model
ID, includes the 512-value `embedding`, and switches to `sort: "embedding"`
with `sortAsc: false` when a text embedding is present. This is a public source
observation from
[`Sist2SqliteQuery.js`](https://github.com/sist2app/sist2/blob/34bb2cf2dc150c2c933fd9e82a6825a8dd353271/sist2-vue/src/Sist2SqliteQuery.js),
not a tested vector request: the isolated fixture had no model or indexed
vectors. Search.arpa's adapter now builds those exact upstream fields from its
normalized synthetic `visual` query, but the authenticated route returns 503
before any upstream request until compatibility is verified. A synthetic unit
test checks the body mapping, and a synthetic API test verifies the refusal
does not reach the transport. This is not a real vector request or integration
test; Visual mode remains disabled.

### Sort direction and modified-time metadata

The disposable 4.1.2 fixture verified `name`, `mtime`, and `size` sorting with
synthetic records. With `sortAsc: true`, name and numeric sorts were ascending;
with `sortAsc: false`, names and numeric sorts were descending. Search.arpa
keeps the existing relevance order, requests name ascending, and requests
modified time and size descending. A result's `_source` did not contain
`mtime`; when sorting by `mtime`, the first value in its `sort` cursor array
was the Unix timestamp in seconds. The adapter converts that verified cursor
value to UTC ISO-8601 for display only in modified-time sort mode. Other modes
leave `modified_at` null rather than infer a date from the host filesystem or
an unverified field.

The fixture values `1735689600`, `1740787200`, and `1767225600` produced
`2025-01-01T00:00:00Z`, `2025-03-01T00:00:00Z`, and `2026-01-01T00:00:00Z`.
Real-app cursor tests returned all three sort records without duplication and
in the requested order across two-page results. This verified sorting and
timestamp behavior applies only to the pinned sist2 4.1.2 SQLite fixture.

No compatible CLIP model was present (`models: []`), so vector parity,
tokenizer, dimensions, normalization, multilingual quality, and semantic search
remain unverified and must stay disabled. SQLite's embeddings search is
documented upstream as a linear scan; no scale claim is made. The fixture used
no credentials, so authenticated deployments are unverified. `/i` was
unauthenticated for this fixture.

### M2 model evidence and blocker

At the pinned public source commit, the upstream usage guide describes
embeddings as user-script-produced vectors and its CLIP script as producing
512-dimensional image vectors; query text is embedded in the browser through
ONNX. The original UI's `sist2-vue/src/ml/CLIPTransformerModel.js` uses
`onnxruntime-web/wasm`, a BPE tokenizer loaded from the model's adjacent
`tokenizer.json`, an `int32` input tensor of shape `[1, 77]`, and selects the
model output with 512 values. `EmbeddingsSearchBar.vue` reads model URLs from
the `/i` model metadata and submits the selected model ID and vector through
the SQLite embeddings query. These are source observations, not proof that an
arbitrary ONNX file or CLIP checkpoint is compatible.

The pinned `Sist2Api.js` model discovery code flattens `indices[].models` and
deduplicates by integer `id`. The pinned query component consumes each model's
`id`, `name`, `url`, and optional `size`; when `url` exists it loads the ONNX
encoder and adjacent `tokenizer.json`. The app now mirrors discovery and
deduplication, but returns only `id`, `name`, `size`, and a boolean indicating
whether a text encoder URL was registered. It never exposes or fetches the URL.
This metadata is not a compatibility proof, so `visual_search` remains false
even when models are listed. The parser and capability endpoint have synthetic
unit coverage only; the disposable integration fixture contained no models.

No model metadata, embeddings, tokenizer, or licensed model files were present
in the synthetic fixture. `onnxruntime-web@1.27.0` is installed as a frontend
dependency. The isolated inference adapter has synthetic unit tests for
tokenization, fixed-shape tensor construction, and mocked 512-value inference
output. The production app does not bundle or load the runtime because the
adapter is not connected to its search flow; it
has not been compared with upstream model assets. The
fixture's `/i` returned `models: []`; no checkpoint or tokenizer was downloaded
or provisioned. Numerical parity tests for `beach`, `playa`, `snow`, and
`perro` cannot run. Visual search remains disabled. Source: [pinned
upstream usage docs](https://github.com/sist2app/sist2/blob/34bb2cf2dc150c2c933fd9e82a6825a8dd353271/docs/USAGE.md),
[CLIP inference class](https://github.com/sist2app/sist2/blob/34bb2cf2dc150c2c933fd9e82a6825a8dd353271/sist2-vue/src/ml/CLIPTransformerModel.js),
and [query UI](https://github.com/sist2app/sist2/blob/34bb2cf2dc150c2c933fd9e82a6825a8dd353271/sist2-vue/src/components/EmbeddingsSearchBar.vue).

A browser test generated a constant-output ONNX graph and loaded the inference
module from Vite, where `onnxruntime-web` executed it through WASM. Playwright
blocked every non-app origin and supplied only the synthetic session response.
The test returned 512 values, but the graph is not CLIP and no sist2 endpoint
was queried. It verifies local runtime wiring only; it is not an upstream
integration or a substitute for a compatible installed model.

Comparing the independent TypeScript byte encoder with OpenAI CLIP's published
`bytes_to_unicode` implementation found that the visible byte range
`¡`–`¬` contains 12 code points, not 15. The implementation now maps byte
`0xAD` through the canonical extended Unicode range; a unit regression
uses `í` (UTF-8 bytes `0xC3 0xAD`) and a synthetic vocabulary to check the
resulting token IDs. This verifies this byte-map edge case only. It does not
verify the full BPE vocabulary/ranks, upstream ONNX graph, vector normalization,
or indexed-vector parity. The adapter now also parses the Hugging Face BPE
`model.vocab` and `model.merges` structure into bounded rank data and rejects
missing CLIP special-token IDs. Synthetic JSON tests cover that parser and one
merge; no upstream tokenizer asset has been loaded. Merge pairs are keyed by a
JSON tuple to avoid delimiter collisions. References: [OpenAI CLIP tokenizer
source](https://raw.githubusercontent.com/openai/CLIP/main/clip/simple_tokenizer.py),
[repository MIT license](https://raw.githubusercontent.com/openai/CLIP/main/LICENSE),
and the [OpenAI CLIP tokenizer file at a pinned revision](https://huggingface.co/openai/clip-vit-base-patch32/blob/4cc56155249b33c56cf4c00db1cb66c4462cd17a/tokenizer.json).

Additional upstream review confirmed that the official CLIP user-script README
calls `ViT-B/32` the only variant with a published ONNX text encoder and that
its script registers that model's vectors for sist2 search. This is exploratory
source evidence, not a provisioned asset or a tested contract. The script
opens and writes sist2 index data through `Sist2Index`; it was not run because
this implementation must not access the sist2 database directly. The OpenAI
CLIP repository displays an MIT license, but its README and model card do not
explicitly state the license for the separately hosted checkpoint weights; the
official `sist2-models` repository has no visible license file. The exact
quantized ONNX artifact's redistribution terms therefore remain unestablished.
Separately, the OpenAI model card says deployed use is out of scope and advises
against image search without thorough in-domain evaluation using a specific,
fixed class taxonomy. That does not describe this app's open-ended natural
language search, and no such evaluation has been done. These license and
evaluation gaps mean no model was downloaded and keep A10 and Visual mode
disabled.

The `sist2-script-clip` `main` branch inspected on 2026-11-30 points `ONNX_URL`
at a mutable `raw.githubusercontent.com/.../sist2-models/main/...` URL. Its
`process_batch` writes generated vectors with `Sist2Index.upsert_embedding`
and commits the index. This is exploratory upstream evidence rather than a
pinned or runnable test dependency: search.arpa must not fetch that public URL
during a query, and this implementation did not run the script or modify/open a
sist2 database. The actual disposable fixture reports `models: []`; no local,
checksum-pinned encoder/tokenizer pair or fixture-generated vector set is
available. The only verified upstream route examined here writes directly to
the index; no supported non-direct-database workflow has been identified to
create the real vector fixture needed for A10. The reproducible blocker is a
properly licensed, immutable local encoder/tokenizer pair and a disposable
sist2 fixture with matching vectors produced through a supported
non-direct-database workflow. Numerical parity and top-k results must pass
before Visual search can be enabled. Synthetic runtime and query-builder
checks do not satisfy that gate. Source observations reviewed on the upstream
`main` branch are exploratory, not the pinned sist2 4.1.2 HTTP contract.

Sources reviewed 2026-11-30: [official sist2 CLIP script
README](https://github.com/sist2app/sist2-script-clip/blob/main/README.md),
[script implementation](https://github.com/sist2app/sist2-script-clip/blob/main/run.py),
[official sist2 model repository](https://github.com/sist2app/sist2-models),
[OpenAI CLIP repository](https://github.com/openai/CLIP), and [OpenAI CLIP model
card](https://github.com/openai/CLIP/blob/main/model-card.md). The reviewed
[LAION ViT-B/32 model card](https://huggingface.co/laion/CLIP-ViT-B-32-laion2B-s34B-b79K)
labels its weights MIT-licensed but adopts the same OpenAI deployment and
English-language constraints; its checkpoint is also not the encoder registered
by the tested sist2 script.

The image gallery currently supports lexical image filtering, thumbnails, and
safe previews. A disabled Visual control explains that no compatible local
model is available. This is an explicit M2 blocker, not a completed semantic
search feature.

### M3 real Trash integration

The real app flow was exercised against the pinned release with a synthetic
`trash-target-fixture-913.txt`. The disposable sist2 fixture and app state used
separate directories on the workspace Btrfs filesystem, a dedicated loopback
port, private XDG paths, and a private GIO Trash. `docker inspect` verified the
fixture's only bind mount and loopback port. The browser selected the result,
reviewed the mapped file, confirmed the operation, observed the `trashed`
outcome, and saw the result removed. The real app API test also passed and
verified the matching `.trashinfo` original path and stale-result suppression.

The app selects GIO's local VFS backend explicitly so the mutation does not
contact a desktop session bus. The app's HOME and XDG data directory were both
isolated on the same Btrfs filesystem as the synthetic corpus. With HOME on a
tmpfs, GIO refused Trash even when XDG data remained on Btrfs. Trash must be
supported on the file's filesystem;
the sandbox's private `/tmp` tmpfs returned “Trashing on system internal
mounts is not supported”, so the mutation fixture was moved to a dedicated
workspace-filesystem directory. Before each mutation, the synthetic target was
recreated and indexed through sist2's `scan --incremental` and `sqlite-index`
commands.

The real Trash and reconciliation integration check completed with
`1 passed` in 10.95 seconds. It verified Docker isolation, two-step GIO Trash,
stale suppression, a pre-refresh `/fts/d/{sid}` HTTP 200, the official
incremental `scan` and `sqlite-index` CLI workflow, a fixture-container restart,
then a post-refresh `/fts/d/{sid}` HTTP 404 and cleared suppression. No sist2
database file was opened by the app or tests.

The A24 follow-up recreated the marked synthetic path after that 404. One
incremental filesystem scan, `sqlite-index --rebuild`, and service restart did
not make the recreated document searchable. Repeating that same scan, rebuild,
and restart did; search.arpa then returned the file with no stale suppression.
The integration test records both refresh cycles. This is an observed
recreation-after-removal behavior of the pinned fixture, not a general sist2
contract. Operators should verify the result after refresh; if the recreated
path is still absent, repeat `scan --incremental`, `sqlite-index --rebuild`,
and the service restart. A SQLite search-index rebuild can cost more than an
incremental update on large indexes. No index database was read or modified
directly by search.arpa or the test.

The recorded integration run launched the app from an isolated app
config/state/data root and used a test-only in-process override because the M3
release gate was still closed at that time. A 2026-12-01 rerun passed through
the normal app entry point without an override; it used the pinned 4.1.2
fixture, a dedicated writable mapping to the marked synthetic corpus, and
private HOME/XDG directories. The gate is enabled for the tested contract; an
operator must still configure the integration app's
`server.port`, exact allowed origin,
`sist2.base_url`, and single filesystem mapping to the dedicated fixture before
starting it. The app root must include `.search-arpa-trash-fixture`, a mode-0600
synthetic bootstrap secret under `state/search.arpa/`, and a private
`XDG_DATA_HOME`.

Host mappings are refused for an index whose `/i` metadata contains a non-empty
`rewriteUrl`, even if the configured root matches. This is covered by a
synthetic API test with both absolute and path-relative rewrite values. It does
not use the URL as filesystem authority. An app-level integration test against
a pinned rewritten fixture verified that a real `/f/{sid}` 308 becomes a
sanitized preview error, the synthetic Location listener receives no request,
and Trash capability remains unavailable even with the test-only mutation gate
enabled. The ordinary 4.1.2 fixture reported `rewriteUrl: ""`.

To reproduce the app-level redirect check, create a unique marked synthetic
fixture and index it with the pinned image:

```sh
FIXTURE=/tmp/search-arpa-rewrite-media-app-fixture-20261130
mkdir -p "$FIXTURE"/{corpus,indexes,home,xdg-config,xdg-cache,xdg-state}
chmod 700 "$FIXTURE" "$FIXTURE"/{corpus,indexes,home,xdg-config,xdg-cache,xdg-state}
printf 'SYNTHETIC rewritten media fixture. token rewrite-media-628.\n' > "$FIXTURE/corpus/synthetic-note.txt"
touch "$FIXTURE/.search-arpa-fixture-marker"
docker run --rm --network none --read-only --tmpfs /tmp \
  -e HOME=/fixture/home -e XDG_CONFIG_HOME=/fixture/xdg-config \
  -e XDG_CACHE_HOME=/fixture/xdg-cache -e XDG_STATE_HOME=/fixture/xdg-state \
  -v "$FIXTURE:/fixture" \
  sist2app/sist2@sha256:c855c5f72b5c6d260b096ed0385e97e3abf076fcf1c4e900df0cae35b6b3ef99 \
  scan --threads 1 --rewrite-url http://127.0.0.1:14155/redirected/ \
  --name synthetic-rewritten --output /fixture/indexes/main.sist2 /fixture/corpus
docker run --rm --network none --read-only --tmpfs /tmp \
  -e HOME=/fixture/home -e XDG_CONFIG_HOME=/fixture/xdg-config \
  -e XDG_CACHE_HOME=/fixture/xdg-cache -e XDG_STATE_HOME=/fixture/xdg-state \
  -v "$FIXTURE:/fixture" \
  sist2app/sist2@sha256:c855c5f72b5c6d260b096ed0385e97e3abf076fcf1c4e900df0cae35b6b3ef99 \
  sqlite-index --search-index /fixture/indexes/search.sist2 /fixture/indexes/main.sist2
docker run -d --name search-arpa-rewrite-media-app-20261130 --restart=no \
  -p 127.0.0.1:14154:4090 --read-only --tmpfs /tmp \
  -e HOME=/fixture/home -e XDG_CONFIG_HOME=/fixture/xdg-config \
  -e XDG_CACHE_HOME=/fixture/xdg-cache -e XDG_STATE_HOME=/fixture/xdg-state \
  -v "$FIXTURE:/fixture" \
  sist2app/sist2@sha256:c855c5f72b5c6d260b096ed0385e97e3abf076fcf1c4e900df0cae35b6b3ef99 \
  web --bind 0.0.0.0:4090 --search-index /fixture/indexes/search.sist2 \
  /fixture/indexes/main.sist2
```

Before testing, verify the unique container's pinned digest, sole fixture
mount, exact loopback port, and fixture-local HOME/XDG directories. Then run:

```sh
SEARCH_ARPA_REWRITE_FIXTURE_URL=http://127.0.0.1:14154 \
SEARCH_ARPA_REWRITE_FIXTURE_CONTAINER=search-arpa-rewrite-media-app-20261130 \
SEARCH_ARPA_REWRITE_FIXTURE_ROOT="$FIXTURE" \
UV_CACHE_DIR=/tmp/search-arpa-uv-cache \
uv run pytest tests/integration/test_sist2_rewrite_guard.py -q
```

The test binds a synthetic HTTP listener on `127.0.0.1:14155` and asserts it
receives no requests. It uses no Trash commit endpoint. Tear down only the named
container and the unique fixture directory after the run.

The API integration check used:

```sh
SEARCH_ARPA_TRASH_REAL_FIXTURE=1 \\
SEARCH_ARPA_SIST2_FIXTURE_CONTAINER=search-arpa-m0-sist2 \\
SEARCH_ARPA_TRASH_FIXTURE_ROOT="$FIXTURE" \\
SEARCH_ARPA_TRASH_APP_ROOT="$APP_ROOT" \\
SEARCH_ARPA_TRASH_APP_URL="http://127.0.0.1:$APP_PORT" \\
SEARCH_ARPA_TRASH_APP_PORT="$APP_PORT" \\
uv run pytest tests/integration/test_trash_real_fixture.py -q
```

To refresh this fixture, the observed workflow was `scan --incremental` then
`sqlite-index` and a web service restart to release/reopen its database. No
upstream refresh HTTP endpoint was found or tested. The app's Status panel can
run a fixed local wrapper only when the operator explicitly configures an
absolute command and arguments; none is configured by default. It can then
reconcile at most 200 known stale IDs through the verified read-only
`/fts/d/{sid}` route, clearing suppression only for confirmed 404 records and
leaving still-indexed or unverifiable entries pending. The integration test
invokes the pinned CLI directly against the disposable fixture.

## Gate 0 result and gaps

Passed against the disposable real release: `/i`, lexical search with synthetic
content, exact result metadata and highlighted content, one `/fts/d` lookup,
original file retrieval, and a thumbnail response. The UI assets served by this
instance were inspected to confirm the request shape and composite-ID
conversion. The failed exploratory requests were: decimal `_id` sent directly
to `/fts/d` (404), `/status` on the SQLite backend (500), and the initial
read-only fixture mount (service could not sync tags into its SQLite search DB).
These were diagnostic/setup failures, not passing behaviors.

Not yet verified: all filter semantics, stable pagination under concurrent
index changes, range requests, archive fixtures, rewrites, auth, multiple
indices, model/CLIP compatibility, refresh integration, hostile concurrent
filesystem writers, restart recovery after an actual crash, or all desktop
Trash implementations. Host roots and paths from `/i` are never authorization
inputs.

### Large-file browsing

A disposable sist2 4.1.2 SQLite fixture with synthetic files of 1,000,
100,000,000, and 120,000,000 bytes verified a size-only request with the
`query` field omitted, `sizeMin: 100000000`, and descending size sort. It
returned the two large files in order; a page size of one and the first hit's
`sort` cursor returned the second file on the next page. Sending an empty
`query` field returned no hits in this fixture, so size-only requests omit it.
