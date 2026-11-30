# Benchmarks

No runtime latency, memory, or startup measurements have been performed. The
performance figures in [the implementation specification](IMPLEMENTATION_SPEC.md)
remain targets, not results or guarantees.

## Measured build artifact

- Build: `pnpm --dir frontend run build`
- Toolchain: Node 24.16.0, pnpm 12.18.0, Vite 8.4.0
- Output: JavaScript 232.88 kB (72.63 kB gzip), CSS 7.63 kB (2.36 kB gzip),
  HTML 0.44 kB (0.27 kB gzip)
- This is the frontend asset size only; it is not a page-load or performance
  measurement.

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
