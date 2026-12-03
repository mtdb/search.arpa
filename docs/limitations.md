# Current limitations

Implementation status is M4 partial after the M0 compatibility gate, M1
read-only vertical slice, M3 Trash integration, and manual reconciliation on a
disposable fixture.
The lexical image gallery is usable; the M2 semantic acceptance gate remains
unmet.

- Compatibility is verified for sist2 `4.1.2` and `4.2.1`, SQLite.
  Elasticsearch is not implemented. The app disables search for other
  versions/backends.
- Text search, SQLite MIME/tag facets, one-page cursors, document metadata,
  bounded text preview, downloads, and image thumbnails are implemented. PDFs
  can show the first-page thumbnail when sist2 has generated one; availability
  and image quality depend on the index configuration. PDFs without a
  thumbnail remain downloadable.
- The filter panel exposes index, MIME, tag, relative path, byte-size range,
  and modified-date range controls. Path/size/date backend semantics were
  verified against the pinned SQLite fixture. Date-only inputs map to inclusive
  UTC-day Unix-second bounds; generic tags work through the adapter, but no
  real PII-tag plugin data was available.
- Search results expose the fixture-verified relevance, name, newest-first
  modified-time, and largest-first size sorts. Sort state is reflected in the
  URL and changing it clears selection. The tested 4.1.2 and 4.2.1 releases omit
  `mtime` from the normal search source; the app displays a modified date only
  when the verified `mtime` cursor value is available in modified-time sort mode.
- Images use lexical filtering and a gallery. Visual mode is disabled because
  the fixture reported `models: []`; no encoder or tokenizer was verified.
  Capability discovery now mirrors upstream's `/i` `indices[].models` list,
  de-duplicates by ID, and reports model names and encoder-registration status
  without returning model URLs. Synthetic tests cover populated metadata, URL
  redaction, duplicate/invalid entries, and keeping visual search disabled.
  The pinned `onnxruntime-web@1.27.0` dependency is installed. Synthetic unit
  tests cover tokenization, construction of the `[1, 77]` input tensor, and a
  mocked inference session's 512-value output. The adapter is not connected to
  the app's search flow or validated against compatible sist2 model assets;
  numerical parity and end-to-end semantic search are unverified.
  A separate Chromium smoke test executes the actual ONNX Runtime WASM backend
  with a generated synthetic constant-output graph while external origins are
  blocked. It verifies runtime loading and a 512-value result only; the graph
  is not CLIP and does not verify model compatibility or ranking.
  Upstream's CLIP user-script points to `ViT-B/32`, but it reads and writes
  sist2 index data directly, so it was not run under the database-isolation
  requirement. The upstream OpenAI model card advises against constrained
  image-search deployment without thorough in-domain evaluation; that review
  has not been completed. The exact quantized ONNX asset's provenance and
  redistribution terms also remain unverified. See the evidence and sources in
  [upstream-contract](upstream-contract.md#m2-model-evidence-and-blocker).
- sist2 4.1.2 and 4.2.1 `/status` returned 500 on SQLite in the tested
  fixtures. The app uses `/i` for capabilities instead of presenting that route
  as health.
- The tested thumbnail endpoint returned WebP bytes with a JPEG content type.
  The adapter checks the magic bytes and returns `image/webp` to the browser.
- The pinned fixture verified ZIP-member detection through sist2's `#` path
  marker even when `_source.parent` was absent; preview, download, thumbnail and
  Trash preparation refuse that record. A synthetic API test also verifies that
  a non-empty `/i` `rewriteUrl` refuses local Trash mapping. Actual rewritten
  media responses, nested archives, and other archive formats remain
  unverified. Upstream redirects are refused.
- Trash is opt-in through an explicit writable index mapping and requires the
  app to run unprivileged with GIO available. M3 passed for the tested pinned
  4.1.2 SQLite contract and synthetic filesystem cases; the mutation workflow
  has not been re-run against 4.2.1, and real cross-device mounts, unsupported
  filesystems, and the documented concurrent-rename window remain unverified.
  There is no permanent-delete endpoint.
- Manual reconciliation is implemented for stale records with stored document
  IDs. It performs bounded read-only `/fts/d/{sid}` lookups after the operator
  runs the usual refresh workflow. An authenticated `/api/index/status`
  endpoint reports the pending count and whether a fixed refresh command is
  available; the Status panel displays the count. An optional button can execute
  only a fixed operator-configured local wrapper; none is configured by default.
  The app checks `/i` compatibility after the wrapper exits, but cannot prove
  scan coverage or that the configured workflow updated the intended index.
  Native open/reveal and a real PII plugin fixture are not implemented.
- The configured compatibility versions and default endpoint are examples
  only. The owner's service has not been accessed.
- A 200-file synthetic warm lexical-search smoke benchmark is recorded in
  [benchmarks](benchmarks.md). It does not establish the spec's performance
  targets; cold start, memory, representative corpus, thumbnails, batch, and
  visual-search measurements remain outstanding.
- No project license has been selected; independent distribution still needs a
  licensing decision and review.

M3 is partially implemented. The app has a two-step session-bound prepare and
commit API, explicit selection and review UI, per-item outcomes, an owner-only
operation journal, conservative startup recovery, identity revalidation, and
stale-result suppression. Shift-click selects an eligible page range. A file
reappears when its original path exists again, including after a test restore.
The real isolated integration test used sist2
4.1.2, a configured synthetic host mapping, a synthetic file, and a private
`XDG_DATA_HOME`; GIO moved the file into Trash and the app hid the stale hit.
The integration test now runs the pinned fixture's incremental `scan`,
`sqlite-index`, and service restart after the Trash operation. It verifies that
reconciliation retains the stale entry before refresh and clears it only after
the real `/fts/d/{sid}` route returns 404. This does not verify every
FreeDesktop Trash implementation or M3's full A13–A22 acceptance set. A22
terminates an isolated child app process on both sides of the GIO boundary and
verifies conservative restart recovery. Power loss, kernel or storage failures,
and hostile concurrent writers remain untested. Path-based GIO retains a
documented rename race.

The app cannot verify a scan's coverage. The example unit passed install/enable,
service lifecycle, and auto-start after a private user-manager restart using
isolated config and state. The host's actual user manager and login session were
not modified or tested. The read-only
`doctor` command checks configuration, `/i`
compatibility, mappings, and local GIO availability; it cannot prove model
compatibility or a specific mount's Trash behavior. M4 and M5 are partial.
