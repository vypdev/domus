# Product metadata qualification

Issue [#159](https://github.com/vypdev/domus/issues/159) and
[PR #184](https://github.com/vypdev/domus/pull/184) implement the twelve cases of
the [owning companion](../../specs/household-inventory-product-metadata.md).
This record separates measured local and installed observations from the
required merge gates. [PR #184](https://github.com/vypdev/domus/pull/184) records
the final exact-head CI, substantive review, actual CPU images, installed
standalone journey and destination results. Acceptance requires all those gates;
local coverage or native UI success alone does not establish them.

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
| C12 | `tests/containers/test_product_metadata_image.py` selects genuine 20/30/37/38 inputs in each actual CPU image, with restart and snapshot/original recovery. Final actual image reports and installed acceptance are recorded separately in PR #184. |

The Edge.100 source passes all 2,383 frontend tests, retaining every prior
scenario, with 100% statements, branches, functions and lines globally and in
every authored runtime module. The independent source audit passes. All 181
complete source-browser journeys pass exactly once with zero skips, retries,
unexpected or flaky results, retaining the original 177. These source journeys
are separate from immutable wheel, image and Home Assistant observations.

The complete Edge.100 backend campaign passes **6,367 tests** across all **252**
authored Python files with **100% global and per-file line/branch coverage**.
Its dedicated coverage data contains 19,550 statements and 5,256 branches, none
missing. All 1,081 frozen source, test, pin and compiled UI hashes remain unchanged;
the independent source coverage audit passes. All 51 Python architecture cases,
import boundaries and typing checks pass. The earlier candidate baseline also
passed all 85 built catalog journeys, retaining the original 70, all 201 tooling
tests with complete coverage of five modules, and all 42 Node policy tests with
complete coverage of both policy modules. The final CI reports in PR #184 qualify
the current catalog and both actual CPU image inventories.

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
That observation has no HTTP-level cause attribution. The same QA installation
was updated to the corrected Edge.100 successor; no duplicate installation was
created. The obsolete local Edge.99 runnable payload was retired after its
necessary original qualification records were retained.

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

Edge.100 was frozen from published source
`6b64fb779e241a278e18e64192b6ec46648ded4f`. Its archive matches all 1,077 Git
files. All 252 installed Python files and four compiled UI files match before
product import, and the UI is byte-equal to the qualified corrected workspace
build. The schema remains 39 and wheel SHA-256 is
`603ac3b6694050e45055af8cf5999d8c1397d23648d52b0885dd4d60d877b4ec`.
The installed immutable wheel also passes genuine schema-20/30/37/38 migration,
failed-migration rollback, actual write rollback, restart and compatible
snapshot/historical-original recovery. These wheel results are distinct from
actual CPU image execution.

The actual native **Edge.100** update preserves the two original product
identities and details. Both U+2028/U+2029 brand failures retain the text and
focus Brand; overlong 161/1,001-codepoint drafts remain correctable. Exact
160/1,000-codepoint supplementary values save and reopen, including a literal
description with LF, HT, Unicode line/paragraph separators and markup. A brand-only
save preserves that description. Independent product drafts, explicit clear and
unchanged Save behavior pass. The native journey uses English desktop keyboard
and Spanish actual touch at 390px in both themes, with a 44px save target and
390px document/scroll width. Restart preserves both product identities, the
saved description and the second product's cleared fields. Both products retain
zero recorded/reserved/available stock. The app is stopped and temporary browser
overrides are reset; no task, movement, intake or Shopping work was created.

The actual immutable standalone Edge.100 wheel starts against the existing
schema-38 QA owner and upgrades to 39 while preserving every original column and
row in all 56 user tables, installation identity and generation selection.
Metadata remains absent without a default row. A verified byte-equal cold copy
and the exact compatible Edge.98 wheel form the rollback pair. The real HA login,
standalone browser journey and restart are separate required acceptance evidence
recorded in PR #184, not inferred from this startup or synthetic fixtures.

Edge.101 corrects a further substantive review finding on `aeb4fb98adba6f1106bd6414a1acca0f8f565ffb`:
optional metadata change fields advertised empty-string defaults even though
omission preserves the saved value. Two original HTTP regressions fail before
the correction. Optional non-nullable fields now have no published default;
explicit empty strings still clear, and omitted values remain untouched. The
corrected campaign passes **269 tests**, including both generated contract
snapshots and existing omission/clear/replay/authorization cases. Both real
compositions change only those two default annotations; every legacy schema
and path remains unchanged.

The Edge.101 immutable runtime source is `1397b674adb8e7a96e8ed043b32cf05c276ec935`,
archive SHA-256 `ae1d412dde074b9a798fc5e77bfe89f5fb1cec043bbdf6ea29a627b1b7feeac4`,
and wheel SHA-256 `ca1d97fefa8aaf7946e954bba463b90f3bf18822afff652293e15402e6fd5102`.
All 1,077 archived Git files and all 252 installed Python files match before
product import. Only the metadata HTTP module differs from Edge.100; all four
compiled UI files are byte-equal. The actual installed wheel's native and
standalone schemas match their generated contracts with synthetic fixture
transports. Genuine schema-20/30/37/38 migration, rollback, restart and snapshot
recovery pass through that installed wheel. These observations do not establish
actual image execution or real HA browser acceptance. Edge.100's installed UI
observations above remain historical. Edge.101 was superseded before real HA
UI acceptance; final Edge.105 acceptance is required separately in PR #184.

Edge.102 corrects two further valid findings from the complete 108-file,
nine-partition review of `cea50585bb0d8449b54aa238f9e67c087699bfe4`. Metadata
product identifier schemas now reject trailing line terminators exactly like
runtime validation; legacy schemas remain unchanged. Original-save retry is
disabled until current management access is confirmed, retaining the request
and explicit read recovery. The original failures are reproduced by two HTTP
cases and three Chromium renderer cases. The correction passes **248 backend
cases**, all **2,387 frontend tests** with complete global/per-file coverage,
and all four enhanced native/standalone EN/ES source journeys exactly once.
Those journeys preserve the draft through a failed current catalog read and
verify that only an explicit eligible retry resends the exact original key/body.

The complete preceding Edge.101 backend campaign passes **6,369 tests**, with
all 252 Python files at 100% line/branch coverage and all 1,081 frozen inputs
unchanged. Edge.102 full backend/source/catalog/CI qualification remains
a separate final gate; the preceding campaign does not qualify new code.

The Edge.102 runtime source is `953b84f30edc193258006bfdb614c5b65ef5ba90`,
archive SHA-256 `97ee15b854c96c7ab0dc60a86cfdd1f539ea4b69243712b41558423fb9987e6a`,
and wheel SHA-256 `47d69c0675f991a3ec0985d3fca01c4801c6f425eefd4275da417ca4e874946e`.
All 1,077 archive files and 252 installed Python files match their declarations
before product import. Its four UI files match the corrected qualified build;
they differ from Edge.101. Both installed composed schemas and genuine
schema-20/30/37/38 migration, rollback, restart and snapshot/original recovery
pass. Actual CPU images, full same-head CI/review and real installed
native/standalone journeys were superseded by Edge.103 before real HA acceptance.

Edge.103 addresses the valid restoration finding from the complete 108-file,
ten-partition, 127-fragment review of `aae38596acc95bbc8f475136af7d35606237acb5`.
A dirty draft now requires explicit review if current brand or description
differs from its baseline, even at the same revision. Clean editors still adopt
fresh values; later edits and untouched fields remain distinct. Three original
Chromium regressions reproduce the defect. A genuine two-snapshot/two-activation
SQLite scenario demonstrates divergent metadata at revision 1 and a historical
later receipt without reenactment; no private owner or HA installation is used.

The correction passes **249 focused backend cases**, all **2,390 frontend tests**
with 100% global/per-file statements, branches, functions and lines plus the
independent audit, and all four enhanced native/standalone EN/ES source journeys
exactly once. The Edge.103 immutable runtime source is `ab79853bea7c3b5d17959d296d672819c0337af3`,
archive SHA-256 `037d80ae42c469f1a46023b437589c9879df44ee82e0d15be7e36970f2882916`,
and wheel SHA-256 `20d2796b94d5676edb0a69f4491f2e6bf37ffb03a7334c38524839fbacaa0d30`.
All 1,077 archive files and all 252 installed Python plus four UI files match.
The Python bytes equal Edge.102; compiled UI bytes change. Both installed
composed schemas and genuine schema-20/30/37/38 migration, rollback, restart
and snapshot/original recovery pass. Full same-head CI, both actual CPU images,
substantive review and real installed native/standalone Edge.103 acceptance
were superseded by Edge.104 before real HA acceptance.

Edge.104 addresses the valid denied-read completion finding from the complete
108-file, ten-partition, 128-fragment review of
`756adbca0c1b2f52b96a692fa5b2033c8247458f`. A newly completed metadata save now
retains only generic in-memory completion wording if protected reads are denied.
All product projections, drafts and detailed private receipts still retire;
no product facts or operation identifiers are retained for that wording. A new
admitted command or scope change retires it. Historical results never claim a
current completed effect. Four original Chromium controller/renderer cases and
one valid-denial browser regression through the installed Edge.103 wheel
reproduce the defect; a historical-result counterexample already passed.

All **2,395 frontend tests** pass with 100% global/per-file statements, branches,
functions and lines and the independent audit. All **58 metadata tests** and
four complete native/standalone EN/ES source journeys pass once. Those journeys
confirm a real successful write, simulate only its following browser read with
a valid protected-API 403 envelope, check generic confirmation and private-data
retirement, and recover through explicit reading without another write. This
wire fault does not claim an actual grant revocation; real backend permission
cases remain separate. The initial malformed-envelope browser attempts are
retained as harness failures and excluded from authorization evidence.

The Edge.104 immutable runtime source is `262b952a2de644cb0f4e49871c0f684ab6cc1954`,
archive SHA-256 `65bac6ed55ff09aa4b2d4b4894f6e87af5b18489caf09db5fde5f5ece7d40998`,
and wheel SHA-256 `d6eed570746fd250b1c42e81255c68588924635150406f3feb29fc7ab26b5d30`.
All 1,077 archive files and all 252 installed Python plus four UI files match
before product import. Python bytes equal Edge.103; compiled UI bytes change.
Both installed composed schemas and genuine schema-20/30/37/38 migration,
rollback, restart and snapshot/original recovery pass. Ten manifest/package
checks and one actual built-wheel/UI/notices check pass. Full same-head CI,
both actual CPU images, substantive review without valid findings and real
installed native/standalone Edge.104 acceptance were superseded by the Edge.105
correction before real HA acceptance. No final gate is inferred from preceding candidates.

The first full CI attempt on `c8c29e261e1cdb1f115e2756788b6b2cc4638693`
passes the 6,372 backend tests, 2,395 frontend tests, 181 complete source
journeys, 85 catalog journeys and amd64's 75 container/126 image journeys.
ARM64 passes its 75 container cases, but one of its 126 browser journeys fails
when Playwright cannot retrieve a completed browser response body. Its original
trace and screenshot retain the expected denial/completion view; that failed
case does not prove the remaining persistence/recovery assertions. The other
125 journeys pass, without skips or retries. This attempt is not a passing CI.

The observer now reads the admitted save through its protected durable original
key, asserting the committed values, revision and operation ID before checking
private-data retirement and explicit read recovery. All existing assertions and
14 observed POSTs remain. All four native/standalone EN/ES journeys pass once
against the unchanged installed Edge.104 wheel with synthetic transports.
That observer correction changes no product code, wheel bytes or runtime pins.
Its follow-up CI is superseded by the Edge.105 product correction below. No actual
HA acceptance or unobserved protocol-error root cause is inferred here.

Edge.105 addresses a further valid recovery finding from the complete 108-file,
ten-partition, 128-fragment review of
`6aec7cf6a1a2dabe2c43f673558a60053024e113`. That review confirms the preceding
eight findings fixed, but correctly identifies an enabled product-details
refresh that does nothing after the catalog becomes unavailable. One original
controller regression and one installed Edge.104 standalone/en journey reproduce
it. The retained panel now recovers current Inventory and then rereads the same
selected product. Current access remains necessary for writes. Repeated read
failures remain retryable deliberately, denial retires private selection, and a
new verified owner fences the old recovery. No write is admitted or resent.

All **63 metadata tests** and **2,400 frontend tests** pass with 100% global and
per-file statements, branches, functions and lines and the independent audit.
All four native/standalone EN/ES source journeys pass once. They recover the
catalog using **Refresh product details**, retain the draft and pending original,
require current management eligibility before retry, and preserve the same
14 observed POSTs. The durable-original receipt observation correction remains.
The preceding 6aec CI was cancelled after this valid product finding; it does not
qualify the corrected candidate. Edge.104 was superseded before real HA acceptance.

The current immutable runtime source is `4986c6b4155bbc280e68e15e38c87e29a09d32ec`,
archive SHA-256 `bba9a48d3f05585058e48d56526d435088e0cb6665884f9899a12bea317425c6`,
and wheel SHA-256 `4e0d2eba897a7508360017ac5d4b67bce91a344c2793c303e5ebbc9786fe5412`.
All 1,077 archive files and all 252 installed Python plus four UI files match
before product import. Python bytes equal Edge.104; compiled UI bytes change.
Both installed composed schemas and genuine schema-20/30/37/38 migration,
rollback, restart and snapshot/original recovery pass. Ten manifest/package
checks and the actual built-wheel/UI/notices check pass. Final same-head CI,
complete review without valid findings, both actual CPU images and real
installed native/standalone Edge.105 acceptance remain required in PR #184.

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
observations separate from the final image, review, installed and merge evidence
linked from PR #184. No
Stable or distribution publication is claimed or authorized here.
