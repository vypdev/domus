# Storage location lifecycle qualification

Issue #90 and PR #183 implement the eight `stock-location-lifecycle`
cases in the [owning specification](../../specs/household-inventory.md#manage-storage-location-names-and-archived-locations).
Acceptance is in progress. Native installed acceptance and substantive review
are recorded below; complete current-head image CI, standalone installed
acceptance and merge remain independent gates.

Named locations gain a revision and archived state in schema 38. Rename,
archive and restore use the existing protected command, receipt and transaction
boundary. Archive checks every directly bound balance and live effect, including
pending task material use. General product demand without a location and settled
history do not block an empty location. Archived names and identities remain
reserved. No background cancellation or stock adjustment is implied.

| Cases | Authored verification |
|---|---|
| C01, C02 | `tests/backend/test_storage_location_lifecycle.py`: real protected commands in both HTTP compositions, duplicate and no-op names, Pantry, complete physical/effect checks and the archived 32-location capacity. |
| C03 | The same module checks current grants, original recovery and household isolation; `frontend/tests/storage-locations.test.ts` checks current controls and scope retirement. |
| C04, C05 | Independent SQLite writer races, revision conflicts, failure after the actual metadata update, original receipt replay and rollback of state/receipt/audit/outbox in the backend module. |
| C06 | Genuine schema 37, schema 30 with a real paired transfer, and schema 20 are upgraded without replacing original rows. Restart, snapshot activation and historical restore recovery are covered by the backend module and the new installed-image fixture. |
| C07 | `frontend/tests/e2e/tasks.spec.ts` adds four keyboard/touch journeys across native/standalone and English/Spanish. They retain independent drafts, lose an actual successful reply, recover its original operation and archive/restore the same identity with retained movement history. All four source journeys and the complete 177-journey application suite pass with zero retries, skips, flaky or unexpected results; actual-image execution is pending. |
| C08 | Both architecture images and the exact installed Edge candidate remain acceptance gates. No Stable deployment is authorized by this increment. |

Local interface qualification currently passes 2,333 tests with 100% lines,
statements, functions and branches globally and in all 122 authored modules.
The independent source-inventory check also passes. All 70 catalog journeys pass. The backend campaign passes 6,125 tests with 100% lines and branches globally
and in all 251 authored modules, including its independent coverage audit.
The focused compatibility campaign also passes 137 tests. These are local source results, not substitute artifact or
deployment evidence.

The schema-37 SQL fixture and provenance were captured by the unchanged installed
Edge.95 wheel, after matching all 250 installed Python modules to accepted Git
blobs and the wheel digest to its artifact manifest. The fixture includes three
locations and four real paired transfers. Its generator, SQL and provenance live
under `tests/fixtures/sqlite/`. The barcode compatibility test also replaces its
old synthetic schema-34 downgrade with a fixture upgraded by unchanged historical
schema-34 source. Both captures preserve original business rows and verify the
SQL roundtrip. Neither is manufactured by removing schema-38 fields.

Published [standalone](../contracts/household-api.openapi.json) and
[native](../contracts/native-household-api.openapi.json) contracts include the
three strict lifecycle commands, string revisions, archive preconditions and
archived history rows. Original add-location receipts keep their existing two
fields; lifecycle receipts have only identity, name, revision and archived state.

The native Copilot SDD verification could not find its original publication
evidence after the earlier branch-admission failure. The owning SDD and branch
recovery were explicitly authorized; the diagnostic is recorded in
[Copilot #1005](https://github.com/vypdev/copilot/issues/1005#issuecomment-7241629733).
This exception does not remove product CI, review, migration or Edge gates.

The [prepared candidate receipt](storage-location-lifecycle.json) pins Edge.98
to source `2263646e179b493c7792b0e1e6378c9be3d7dfec`, schema 38 and wheel SHA-256
`3c39409543114a069c3c74499736441023cf3a4eb35d6cf4398b43468f188a90`. All 251 Python and four UI files
match the frozen published source and the qualified local build. Full same-head CI and both architecture image matrices remain required.
Edge.95 is retained with a complete compatible cold owned-data copy and a
separate business snapshot for rollback. The standalone owner was upgraded by Edge.96 with its original data retained
and remains on that installation while sign-in control is pending. Edge.98 has
a separate verified environment; its installed acceptance has not started.


## Original image failure and corrected-head review

The first final-pin [CI run](https://github.com/vypdev/domus/actions/runs/46168956312)
failed. Its five source artifacts independently qualify the complete 251-module
backend and 122-module frontend at 100% per-file/global coverage, all 177 source
and 70 catalog journeys exactly once, and a CI wheel byte-equal to Edge.96.
Those source results do not make the image jobs pass. The amd64 runner lost
communication before product tests. ARM64 selected all 68 container cases,
passed 64 and failed four variants of one compatible rollback fixture because
its current later/restored guard still expected schema 37 instead of 38.

Commit `ec29d95e558312ce152b853b8d3dba267220d164` corrects exactly that assertion.
Historical schema 9, every other assertion and every selected case are retained.
No runtime, candidate source, wheel or UI bytes changed. The complete normal CI
runs on the corrected head; no unchanged earlier run was retried.
Its [substantive review](https://github.com/vypdev/domus/actions/runs/46188920456)
completed all 9 partitions, 101 files and 121 diff fragments with complete
context and no omitted/truncated items, candidate findings or published findings.
This qualifies that head; later documentation commits still require current-head
review and CI. The known native SDD publication-evidence limitation is also
[recorded separately](https://github.com/vypdev/copilot/issues/1005#issuecomment-7245481788).

## Native installed Edge.96

The actual Supervisor installation reported `0.0.0-edge.96`, then opened through
Home Assistant Ingress using real authenticated access. In the English keyboard
journey, recording two pieces and transferring one to a named location established
real history. Renaming the populated location retained its stock and updated the
history name. A duplicate name was rejected with specific recovery guidance and
the rename draft retained. Archive was disabled until the stock was explicitly
moved back; settled transfer history did not prevent archiving the empty location.
The archived row received focus, its disclosure opened and it was absent from
new transfer choices.

At 390 by 844 pixels in Spanish, actual touch input confirmed restoration,
saved an 80-character location name and confirmed a new transfer into the
restored location. Long names and action labels wrapped within the 390-pixel
content width. A Supervisor restart followed by a fresh Open Web UI retained the
household, product, location metadata and seven ledger rows: one intake plus
three paired transfers. Stock remained two total, zero reserved, one in Pantry
and one in the restored location, with no duplicate movement. The temporary app
is stopped, with all four optional startup/watchdog/update/sidebar switches off.
Only its synthetic data and source are eligible for the requested scoped cleanup.

This journey complements the source and image cases for permissions,
concurrency, ambiguous-response recovery, migration, rollback and restoration;
it does not replace them. Standalone installed acceptance remains pending real
Home Assistant sign-in. Neither the whole increment nor Stable is accepted here.


## Corrected-head CI observation

On `ec29d95e558312ce152b853b8d3dba267220d164`, the complete source jobs pass
6,123 backend tests, 2,321 frontend tests, 177 application journeys and 70 catalog
journeys. Independent artifact checks match all 251 backend and 122 frontend
modules to the immutable tree and complete per-file/global coverage, and match
the CI wheel and all its Python/UI files to the installed candidate. No original
browser case is retried, skipped, flaky or unexpected.

The completed amd64 job passes all 68 container cases and 122 actual-image
journeys, including all four native/standalone and EN/ES lifecycle variants.
Their original attachments retain the same location identity, revision 4,
one lost-reply POST and no external request or page error. Native calendar
coverage is complete in all ten modules. ARM64 passed all 68 container cases, then its original browser inventory
passed 121 and failed one new standalone/English lifecycle journey. The initial
transfer saw zero stock: the original trace records no intake POST, retains the
two-piece intake review and correctly rejects a transfer of one piece. Its
confirmation keypress returned immediately before the test invoked Move stock.
The published shared button defers native form submission and rechecks current
availability; the exact timer ordering is not recorded by this trace. A
committed-intake assertion is a necessary missing test precondition. No runtime
change or unchanged retry is justified by this observation alone. Full corrected
CI remains required; the original failure, screenshot and trace are preserved.


The corrected source journey adds the localized recorded-intake receipt and exact
product balances (2 recorded, 0 reserved, 2 available) as explicit preconditions
before its first transfer. All four focused native/standalone and EN/ES journeys
pass exactly once. The original assertions, case inventories, zero retries and
deadlines remain intact. Edge.96 runtime, wheel, UI and package pins are unchanged;
the next complete current-head CI remains required.

## Review and focus corrections before the successor candidate

The review of `1b9b0534780e69145e0097f09b146a668958a3e9` completed all
103 files, nine partitions and 123 fragments with complete context. It raised
two valid findings, so workflow success is not an approval. Original regressions
reproduce both: JavaScript trimming rejected backend-valid U+FEFF location names,
and the catalog exposed task-derived archive hints without `tasks.read`.
The corrections preserve literal admitted names across catalog, commands and
original receipts, and scope task-derived read hints to current task authority.
Archive writes still check every directly bound effect under the writer lock.

Separate deterministic browser regressions reproduce delayed location feedback
taking focus from a later control and from the real outer document. Queued focus
now retires on later interaction, scope change or disconnection and cannot reclaim
focus after the app document loses it. A newer editor also supersedes older
feedback. These are production corrections and require a successor immutable
candidate; the earlier installed Edge.96 journey does not qualify changed bytes.

The corrected local interface passes 2,329 tests with complete coverage in all
122 authored modules and the independent inventory audit; all 70 built catalog
journeys pass exactly once. All 177 application source journeys also pass once.
The corrected backend passes 6,125 tests with 100% lines and branches in all
251 authored modules, including its independent source audit. Source and built
UI hashes remain unchanged throughout these campaigns. Edge.97 is now frozen from that qualified source, and its installed wheel passes
the genuine schema-20/30/37 migration, restart and snapshot/original-receipt
restoration checks. Current-head review and both image/installed entry-mode gates
remain pending.


## Historical capture integrity

The complete review of `225868cc3ce18783ee7a7a2370ebdd2e10f8b9f2` covers
103 files, ten partitions and 125 fragments with no omitted/truncated context.
It marks both earlier findings fixed and identifies one valid fixture-tooling
issue. An actual isolated Edge.95 capture under optimized Python reproduced
replacement of pre-existing synthetic output sentinels. Committed fixture inputs
were not touched by that reproduction.

Both new historical capture tools now reject optimized Python before input or
output work, keeping their own and imported historical runtime assertions active.
They explicitly reject existing fixture/provenance outputs and create each output
exclusively. Six CLI regressions cover normal existing outputs, the optimization
flag and the optimization environment variable across both tools. All 193 tooling
tests pass, retaining complete line/branch coverage in all five tooling modules.
Fresh ordinary captures through the unchanged schema-34 source and installed
Edge.95 wheel reproduce both committed SQL and provenance files byte for byte.
The immutable Edge.97 runtime, UI, package pins and earlier case assertions are
unchanged. Final correction-head CI/review and installed acceptance remain required.


## Catalog-read draft recovery

The review of `8587a8e3b79c8d8c503802fb5a1f14711a433470` completed all
103 files, ten partitions and 125 fragments with no omitted/truncated context.
It marks the three earlier findings fixed and identifies two valid findings:
a stale current-version sentence and location drafts lost on a failed current
catalog read. Workflow success is not approval.

The current-version sentence now points to the canonical artifact manifest.
The parent keeps the location draft owner mounted within the same verified scope
during unavailable catalog reads; its existing unavailable rendering exposes no
forms or retained location facts. Two regressions reproduce the original loss
through the real controller and Lit parent. Their correction preserves independent
add/rename drafts after retry, requires explicit review of a competing revision,
and still clears drafts when the verified scope changes or disappears.

Two further original regressions reproduce an earlier write rejection hiding
current catalog retry guidance. The correction prioritizes unavailable or denied
current-read guidance without replacing the original result. All 2,333 interface
tests pass, with all four coverage metrics complete globally and in every one of
the 122 authored modules; the independent inventory audit and all 70 built catalog
journeys pass. All 251 backend source modules remain unchanged from Edge.97.

The four existing lifecycle journeys now fail one actual catalog GET, check
localized retry guidance, restore both drafts and require zero inventory-command
POSTs during refresh before continuing the original lifecycle assertions. The
first expanded source campaign passes 173 and fails four: the newly added outage
correctly closes selected movement history, so the original history assertion
needs its public opening action again. All four original reports, screenshots
and traces are retained. The changed journey reopens history through that action
and preserves every original history, recovery, transfer, archive/restore, identity
and overflow assertion. The full corrected campaign passes all 177 journeys
exactly once, including all four expanded lifecycle attachments with one failed
catalog GET, both drafts retained and no inventory-command POST during refresh.
All 125 source/test inputs and all four compiled UI files remain unchanged during
execution. No timeout, retry policy or case inventory changed. Immutable Edge.98 preparation, complete
current-head CI/review and actual installed acceptance remain separate gates.


## Completed Edge.97 source and image CI

[Run 46201135222](https://github.com/vypdev/domus/actions/runs/46201135222)
completes successfully on `8587a8e3b79c8d8c503802fb5a1f14711a433470`.
All ten actual product jobs succeed on the `vypdev` self-hosted pool. Original
artifact digests and exact-head bindings independently qualify 6,125 backend
tests, 2,329 interface tests, all 177 source and 70 catalog journeys, and complete
global/per-file coverage. Its CI wheel is byte-equal to the frozen Edge.97 wheel
and matches all 251 Python and four UI files.

Both amd64 and ARM64 pass all 68 container cases and 122 actual-image journeys
exactly once. All four lifecycle attachments in each image retain the original
identity, revision 4 and original receipt with one lost-reply POST, no external
request and no page error. Native calendar line/branch coverage is complete in
all ten modules on both architectures. The known native SDD-evidence verification
exception remains recorded separately in Copilot #1005. These successful product
results qualify that unchanged Edge.97 runtime. They do not approve the two valid
review findings, the changed Edge.98 runtime or pending installed acceptance.


## Prepared Edge.98 successor

The exact published correction is frozen into a separate verified wheel; its
1,059 archived Git files match the published tree, and all 251 Python and four UI
files match the qualified local source/build. The frozen build reuses the existing
unchanged dependency SDK explicitly; it is not an independent dependency install.
The installed immutable wheel passes genuine schema-20, schema-30 and schema-37
upgrade, fresh-process original receipt replay, snapshot activation and historical
restore checks without replacing original business columns. The schema remains
38. Full current-pin CI, substantive review with no valid findings, and actual
native/standalone installed acceptance remain required. Historical Edge.97 image
results and the native Edge.96 observation do not qualify this changed UI.

All 11 package checks pass for the prepared Edge.98 pin. The current checkout
wheel is byte-equal to the independently built frozen wheel; historical image
recipes, schema-38 breaking warnings and the existing package constraints remain
intact. Documentation links also pass their required checks.


## Verify historical runtime before importing it

The review of `555b6284808ece717fe87a1a54441c4e36a528b7` completes all
103 files, ten partitions and 125 fragments with complete context. It marks both
previous findings fixed and identifies one valid tooling finding: the schema-37
capture imported the selected runtime before verifying its supplied wheel and
installed Python tree. Workflow success is not approval.

Two fresh-process negative cases reproduce execution of an unverified package
initializer before rejection, for a mismatched wheel and for mismatched installed
code despite matching wheel metadata. The correction first checks the pinned
wheel, resolves the top-level package without initializing it, and verifies all
250 selected Python files against accepted Git before any product import. The
imported package must still match that verified location and schema 37. Specific
provenance rejection messages replace accidental initializer execution; all
existing integrity assertions, optimization and overwrite guards remain intact.

All 195 tooling tests pass with 100% global/per-file lines and branches in all
five tooling modules. Both negative cases report the intended provenance rejection
without executing their initializer or creating output/work data. A fresh normal
capture through the unchanged, isolated Edge.95 wheel reproduces both the
committed schema-37 SQL and provenance byte for byte, including all four paired
transfers, original rows and the complete SQL roundtrip. The immutable Edge.98
source pin, wheel, all 251 production Python files, four UI files and 122 frontend
modules are unchanged. Current correction-head full CI, substantive review with
no valid findings and actual installed Edge.98 acceptance remain required.
