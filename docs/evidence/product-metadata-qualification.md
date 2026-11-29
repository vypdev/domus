# Product metadata qualification

Issue [#159](https://github.com/vypdev/domus/issues/159) and
[PR #184](https://github.com/vypdev/domus/pull/184) implement the twelve cases of
the [owning companion](../../specs/household-inventory-product-metadata.md).
Qualification is in progress. The implementation is not accepted until the
complete same-head CI, substantive review, both actual CPU images, immutable
installed Edge journeys, normal merge and destination checks are complete.

The maintainer explicitly authorized recovery of the exact branch from accepted
`develop` commit `14451c596ebe4d15ef902702c3005e5bbb851fd0` after native branch
preparation failed. The diagnostic is recorded in
[Copilot #1004](https://github.com/vypdev/copilot/issues/1004#issuecomment-7249843072).
This records a publication-method exception; it does not qualify product gates.

Metadata is separate from product identity and stock. Optional literal brand
and description use their own optimistic revision, with absent data at revision
zero and no default row. The existing Inventory dispatcher, journal and atomic
command owner handle writes and original recovery. No stock movement or demand
is created. The exact published `@vypdev/ha-ui` cohort remains `0.1.0-next.5`.

| Owning cases | Executable evidence |
|---|---|
| C01, C02 | `tests/backend/test_product_metadata.py` and `test_product_metadata_http.py` cover Unicode, literal bounds, controls, wrong types and both strict HTTP compositions. `frontend/tests/product-metadata.test.ts` covers correctable drafts, exact field presence and inert rendering. |
| C03, C04 | Backend real SQLite commands check absence without writes, changed-only/clear revisions and atomic receipt/audit/outbox effects. Eight injected failures follow actual new/existing metadata, receipt, audit or outbox writes; rollback restores all evidence. |
| C05, C06 | Independent writer connections race at one revision and original key. Replay preserves immutable results and presence fingerprints. The form requires deliberate review and keeps later input independent from recovered receipts. |
| C07, C08 | Current authorization and transaction-time revocation, household isolation, strict old DTOs and lazy selected reads are exercised in both HTTP adapters. Controller and page integration cases fence canceled reads, retired ownership and pending original commands. |
| C09 | Genuine schema-20/30/37/38 inputs preserve all original columns/rows, including previous location history. Migration failure restores original bytes. Restart and compatible snapshot activation retain metadata and historical original results without reenactment. |
| C10, C11 | `frontend/tests/e2e/product-metadata.spec.ts` adds four complete native/standalone and EN/ES source journeys, keyboard desktop and touch at 390px. They check maximum supplementary values, omitted CRLF description, independent product drafts, actual competing writes, lost successful replies, deliberate recovery, clear/no-op, both themes and restart. The built catalog adds fifteen state, keyboard and mobile journeys. |
| C12 | `tests/containers/test_product_metadata_image.py` selects genuine 20/30/37/38 inputs in each actual CPU image, with restart and snapshot/original recovery. Actual image execution and installed Edge acceptance remain pending. |

Local frontend validation passes 2,383 tests, retaining all prior scenarios, with
100% statements, branches, functions and lines globally and in every authored
runtime module. The four new source-browser journeys pass exactly once, with
zero skips, retries, unexpected or flaky results. Those observations qualify the
local built source, not a frozen installed candidate. All 181 complete source
journeys also pass exactly once with zero skips, retries, unexpected or flaky
results, retaining the original 177. Backend full coverage and both architecture
campaigns remain separate gates until their original reports are qualified.
All 85 built catalog journeys pass, retaining the original 70. The 201 tooling
tests retain complete line/branch coverage in all five tooling modules, and all
42 Node policy tests pass with complete coverage of both policy modules.

Edge.99 was frozen from published source `78acb422a09632294c71758d4bfa640f13a16df1`.
Its complete independent backend campaign passed 6,353 tests across all 252
Python files with 100% global and per-file line/branch coverage. All 1,081 frozen
source, test, pin and compiled UI hashes remained unchanged. An independent
source coverage audit passed. Both architecture checks also passed.

The actual native Edge.99 installation passed maximum supplementary values,
invalid-draft retention, plain-text rendering, brand-only preservation,
independent product drafts, clear/no-op, EN desktop keyboard and ES 390px actual
touch in both themes. Restart preserved both products, saved details and the
cleared second product. A read interrupted during an observed Home Assistant
restart retained the draft and recovered through explicit Refresh details.
That observation has no HTTP-level cause attribution. The stopped QA installation
is retained for the corrected successor; standalone acceptance remains pending.

Substantive review on `5280c95677ccf80356bf38c024456f791dd1fd5d` covered all 105
files in nine complete partitions and found two valid defects: brand admitted
Unicode line/paragraph separators, and the metadata revision schema admitted
strings above the runtime maximum. Original regressions reproduced 12 backend
failures, one frontend policy failure and one native/en built-browser failure.
The correction rejects U+2028/U+2029 only in Brand, preserves them in Description,
and reuses the exact HTTP revision-range generator without changing any legacy
schema. Published patterns also reject trailing line terminators under JSON
Schema search semantics. The focused correction campaign passes 265 backend
tests, including existing automation coverage; all 2,383 frontend tests pass.

Edge.100 is frozen from published source
`6b64fb779e241a278e18e64192b6ec46648ded4f`. Its archive matches all 1,077 Git
files. All 252 installed Python files and four compiled UI files match before
product import, and the UI is byte-equal to the qualified corrected workspace
build. The schema remains 39 and wheel SHA-256 is
`603ac3b6694050e45055af8cf5999d8c1397d23648d52b0885dd4d60d877b4ec`.
The installed immutable wheel also passes genuine schema-20/30/37/38 migration,
failed-migration rollback, actual write rollback, restart and compatible
snapshot/historical-original recovery. This qualifies the wheel, not either
actual image or the Home Assistant successor. Complete corrected-head backend/source/catalog CI,
review and installed native/standalone acceptance remain required.

The genuine schema-38 fixture was captured and reproduced byte for byte using
the unchanged installed Edge.98 wheel. Before any product import, its generator
checks the accepted wheel digest and all 251 installed Python files against the
accepted source. The public synthetic fixture retains three locations, four
paired transfers and six genuine schema-38 lifecycle operations. No current
schema was downgraded to manufacture this evidence. Existing schema-20/30/37
fixtures and older image recipes remain intact; a separate immutable schema-38
recipe pins the actual previous source and archive.

The first browser attempt exposed a real integration error: the editor listened
for `ha-value-changed` while the published controls emit `ha-value-request`.
Both fields now use the actual public event, and the complete four-way source
journey verifies native input reaches the protected command. Separate regressions
fence retained controls against a newly verified member or product, preserve
later focus and keep the selected product named during initial loading.

The [machine-readable record](product-metadata.json) keeps completed local
observations separate from pending image, review and installed evidence. No
Stable or distribution publication is claimed or authorized here.
