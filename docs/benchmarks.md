# Benchmarks

The measurements below are narrow synthetic baselines. They do not establish
the implementation-spec performance targets, representative-user performance,
memory use, startup time, or visual-search performance.

## Warm lexical search baseline — 2026-11-30

- Environment: Linux 7.3.5-2-cachyos x86_64, 16 visible vCPUs; benchmark Python
  3.13.14 (`uv` project environment). The host reports Python 3.14.10.
- Upstream: `sist2app/sist2` 4.1.2, SQLite, image digest
  `sha256:c855c5f72b5c6d260b096ed0385e97e3abf076fcf1c4e900df0cae35b6b3ef99`.
- Corpus: 200 generated synthetic text files, one index, one unique-token hit.
  Fixture-only HOME/XDG directories, one marked bind mount, and upstream port
  `127.0.0.1:14098`; Docker inspection and `/i` metadata were checked before
  measurement. The app listened on `127.0.0.1:14100` with a synthetic secret.
- Workload: query `benchmarkneedle821`; five warm-up requests on each path,
  followed by 50 paired samples. Direct requests posted the equivalent
  single-page lexical query to `/fts/search`. App requests used authenticated
  `/api/search` and verified the same single synthetic hit. Requests ran
  sequentially over persistent local HTTP connections.
- Timing: direct upstream p50 **0.845 ms**, p95 **0.990 ms**; app endpoint p50
  **3.350 ms**, p95 **3.823 ms**. The paired app-minus-direct median was
  **2.495 ms**, with paired-delta p95 **2.947 ms**. Percentiles use the sorted
  sample at `floor((n - 1) * p)`.
- Reproduce by preparing the isolated fixture described in
  [acceptance.md](acceptance.md#recorded-commands-and-fixtures), then running
  the benchmark script from the recorded task work with
  `UV_CACHE_DIR=/tmp/search-arpa-uv-cache`, its fixture path argument, and the
  pinned container named `search-arpa-benchmark-fixture`. The exact script was
  temporary and removed with the fixture; this report records its parameters
  and output, not a checked-in benchmark harness.

This small corpus and single query are useful only as a smoke baseline. The
paired difference includes app routing, authentication/session handling,
response normalization, and any additional requests; it is not a controlled
estimate of pure adapter cost. No cold-start, memory, thumbnail, batch, CLIP,
or larger-corpus measurements were made. Do not compare these values with the
specification targets as if they were release results.

## Measured build artifact

- Build command: `pnpm --dir frontend run build`
- Toolchain: Linux 7.3.5-2-cachyos x86_64, Node 24.16.0, pnpm 12.18.0,
  Vite 8.4.0
- Output: JavaScript 259.29 kB (79.44 kB gzip), CSS 9.79 kB (2.75 kB gzip),
  HTML 0.44 kB (0.28 kB gzip), **82.47 kB total gzip**.
- The production app does not import the local CLIP inference module yet; this
  is the lexical/gallery bundle only. The separately tested ONNX runtime smoke
  is not included in this production-size measurement.
- This measures generated asset size only. It is not a page-load or runtime
  performance measurement.

The browser inspection used Chromium 156.0.8078.79 at a 1280x900 viewport with
the three-document synthetic fixture. Home, lexical results, and the image
gallery rendered; the Playwright page reported no browser errors. No latency or
memory values were collected. The final source build was also served by the
app and exercised against the pinned disposable sist2 fixture with
`SEARCH_ARPA_APP_URL=http://127.0.0.1:18767 SEARCH_ARPA_TEST_SECRET_FILE=/tmp/search-arpa-wheel-run-w2qGXM/state/search.arpa/bootstrap-secret pnpm --dir frontend run test:e2e`;
result: `2 passed (1.7s)`. Chromium required running outside the default
sandbox because its crashpad socket setup was denied there. The tests covered
keyboard lexical search, the configured index filter, and the generated image
gallery.
