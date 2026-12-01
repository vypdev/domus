# Exact free-text Shopping units qualification

Issue [#168](https://github.com/vypdev/domus/issues/168) implements the additive
`shopping-free-text-units` companion in the existing
[Shopping owner](../../specs/shopping-management.md). The broader Shopping
capability remains proposed. This checkpoint is local implementation evidence;
final CI, both CPU images, immutable installed Edge, substantive review, merge
and destination qualification are still required.

## Source contract and evidence

Free-text requests and direct purchases accept pieces, grams or millilitres.
The published ha-ui `0.1.0-next.5` select also offers kilograms and litres as
input scales. Integer arithmetic converts up to nine input decimal places into
six canonical places without floating-point rounding. Zero, out-of-range,
grouped/exponential, excessive-precision and fractional-piece amounts reject
while retaining the entered form and focusing the amount. Product units and
the unit of a selected durable extra remain authoritative.

The optional non-null API field has no schema default. Omitted legacy fields
stay omitted through command parsing, journaling and request fingerprints.
Explicit presence, including `piece`, binds the original command. Both actual
OpenAPI compositions are regenerated from their real models. Current grants
are checked for writes and original-result recovery.

Schema 40 rebuilds only the two Shopping tables and their existing indexes,
retaining exact columns, row order, constraints unrelated to free-text units,
notes, priorities and old receipts. The genuine
[schema-39 input](../../tests/fixtures/sqlite/v39-shopping-source.provenance.json)
was produced by the accepted Edge.105 application, whose schema matches the
immediately previous accepted Edge.110. Its portable producer reproduces the
SQL and provenance byte for byte. The SQL contains literal CRLF, tabs and emoji;
its scoped Git attribute and byte-preserving importer retain those values.
Schema 20 is an independent genuine migration input. Both migrations preserve
all original columns and facts. Old SQL/integrity validation precedes widening;
late DDL/FK failures roll back schema, data and version. A forged version 40
on historical SQL is rejected before adopting it.

The [frozen Edge.110 journal/controller](../../frontend/tests/fixtures/edge110-inventory-journal.provenance.json)
is built from the actual accepted source. It reads legacy packets, retains new
unit-bearing packets it cannot understand and blocks another write. The new
client checks that original without sending another POST. This fixture
qualifies the actual older client slice, not whole-application rollback.

## Case mapping

The immutable Edge.111 candidate pins source
`16e38b1c626201c5494ed271b609b430b89e0cd7`, archive SHA256
`a6fc93be7caa4cd9393146bc9baf928315aea331c8f5834d4cd392a391be5dad`
and wheel SHA256
`b1a916d82b17fa8dc0f1edc31a3ee623d3c602bf3f392518cd0b3f28ae4b2c15`.
All 252 installed Python modules and four UI files match the qualified workspace
before product import. Both actual composed OpenAPI documents match the snapshots;
installed-wheel migration, restart, original recovery and activated restoration
pass for genuine schemas 20 and 39. This isolates an installed wheel with synthetic
transports; it does not establish Docker-image or real Home Assistant acceptance.

The separate native QA application began on the genuine previous Edge.110.
Its schema-39 baseline contains a zero-stock gram product with
saved multiline metadata, a three-piece manual request with a note, and a
four-piece untracked purchase with one physical piece received and three due.
The update enabled the owned cold backup option; the preserved values and actual
restart are recorded below. The backup identifier has not been independently
verified, and no whole-application rollback is inferred.

All IDs below have prefix `shopping-free-text-units-`; earlier owner cases and
their historical evidence retain their original identities and outcomes.

| Case | Executable evidence |
| --- | --- |
| C01 | [Pure exact quantities and strict decoding](../../frontend/tests/shopping-free-units.test.ts); [both HTTP compositions](../../tests/backend/test_shopping_free_units.py). |
| C02 | Pure kg/litre minimum, magnitude and upper-bound conversion; [compiled journeys](../../frontend/tests/e2e/shopping-free-units.spec.ts). |
| C03 | Pure grammar/precision/bounds and both form rejection/focus cases; compiled Spanish micro-gram correction. |
| C04 | Backend selected-extra/product authority and same-name isolation; [component tests](../../frontend/tests/shopping-free-units-view.test.ts); mixed-unit compiled session. |
| C05 | Legacy omitted-unit versus explicit-presence idempotency in both HTTP compositions. |
| C06 | Exact original replay, changed-unit conflict and independent real writer races. |
| C07 | Actual lost committed reply, reload and original GET in both compiled compositions; controller current-proof retirement tests. |
| C08 | Mixed-unit session resolution and atomic rejection of an incompatible selected unit. |
| C09 | Component raw-unit generation/fingerprint fencing, replacement/scope/form ownership and original-only outcomes. |
| C10 | Both protected HTTP compositions, actual DTO absence and both OpenAPI snapshots. |
| C11 | Strict command/journal presence tests and genuine frozen Edge.110 compatibility. |
| C12 | Strict read decoders preserve canonical units, source identities and untracked zero-pending-stock invariants. |
| C13 | [Genuine schema-39 migration](../../tests/backend/test_shopping_unit_migration.py), all original columns and literal metadata/annotations. |
| C14 | Independent genuine schema-20 migration and preserved original facts. |
| C15 | Old unit/piece/FK corruption, forged current version, late DDL and late FK failure with full rollback. |
| C16 | Fresh/migrated SQL equality and re-open; [schema-39 image fixture](../../tests/fixtures/schema39-app/Dockerfile) and [older image refusal/compatible-pair tests](../../tests/containers/test_app_compatibility.py) await final image execution. |
| C17 | Both published-component forms, exact scale selection and localized help; eight compiled journeys. |
| C18 | Both form errors preserve name/unit/amount, extra note/priority and focused recovery. |
| C19 | Compiled source/session/purchase/partial-receipt amounts and strict read projections. |
| C20 | Eight compiled Ingress/standalone journeys: English desktop keyboard, Spanish 390 px touch, light/dark screenshots and no overflow; real installed Edge remains required. |
| C21 | Both HTTP compositions test partial mass/volume receipt and cancellation without stock; compiled direct purchase lifecycle. |
| C22 | Untracked void/correction/return rejection and existing tracked lifecycle regression suites. |
| C23 | Current-grant revocation, original recovery denial, existing household/CSRF boundaries and outstanding tracked purchase guards. |
| C24 | Real restart/checkpoint activation and historical original recovery; [packaged runtime](../../tests/containers/shopping_free_units_runtime.py) with [both genuine inputs](../../tests/containers/test_shopping_free_units_image.py); final CPU and installed Edge results remain pending. |

The first full backend campaign reached 100% across 19,600 statements and 5,270
branches, with 6,435 passing cases and one obsolete current-schema expectation.
That assertion is corrected and the forged-version regression passes. The final
local inventory has 6,437 unique passing cases: 6,357 pass in the full sandbox
campaign, while 80 local socket tests fail with EPERM before their server setup.
All 80 pass outside the sandbox, together with the 23 inspected migration/source
cases. Runtime source hashes are unchanged; the combined 100% report passes the
independent complete-source audit. Original failure reports are retained. This
is not claimed as a single successful full run; final CI remains required.
The initial qualified frontend campaign passes 2,602 cases with 100% across 10,647
statements, 9,937 branches, 2,239 functions and 7,721 lines, globally and per file.
All eight new compiled journeys pass without retries within the complete
193-case source entry inventory. All 85 fictional catalog journeys pass, including
both selectors' typography and existing note contrast checks. Neither inventory
has skipped, flaky or unexpected cases. The CPU images and installed acceptance
have separate gates.

## Review correction and Edge.111 observations

Complete review of packaging head `aa212f5` found one valid compatibility issue:
an unresolved free-text request from an older client omitted `base_unit`, so its
original name and amount were absent from the recovery summary. Two regressions
using the genuine Edge.110 journal fail before the correction. The current
controller now displays the historical default of pieces without changing the
stored packet, key or payload, and still requires current authority. Both variants
recover exactly one original and send no new command.

The corrected frontend passes all 2,604 cases with 100% across 10,647 statements,
9,938 branches, 2,239 functions and 7,721 lines, globally and per file; its independent
audit passes. All 34 affected Shopping/navigation/annotation/restart/restore journeys
pass. The eight unit journeys also pass with an additional genuine old-journal
reopen: a legacy extra in Ingress and a legacy purchase in standalone. Their original
server commits are seeded separately through the protected fixture API. The actual
compiled UI displays the original two pieces before checking, preserves the exact
old packet and recovers the original operation without a second browser POST.

Real Home Assistant Edge.111 upgrades the isolated schema-39 baseline with its cold
backup option enabled. The old three-piece request/note, four-piece purchase with
one received/three due, gram product with zero stock and multiline metadata remain
exact. English keyboard correction rejects excess precision, retains the complete
draft and focused amount, then records 2 kg as 2,000 grams with its urgent priority
and note. Spanish 390 px browser touch records 1.5 litres as 1,500 millilitres,
receives 500.125 and cancels exactly 999.875 with zero pending posting. An independent
mixed session retains one piece and 500.25 grams while the original requests remain
three pieces and 2,000 grams. Product units are fixed; stock remains zero. Light/dark
screenshots are readable with no horizontal overflow. Actual browser touch events
were dispatched; this is not physical-device acceptance.

A real app restart and fresh reopen preserve those old and new quantities, notes
and priorities. Edge.111 is stopped and all temporary viewport/touch/media overrides
are reset. Its standalone instance was never authenticated: the owned login tab was
closed without requesting human credentials, the process was stopped gracefully and
its four cold data files were sealed byte-exactly for the successor. The live Edge.105
demo was untouched. Edge.111 observations retain their original source/artifact
identity above; corrected Edge.112, exact-head review, both CPU images, standalone
acceptance and destination verification remain required.

## Native workflow recovery

The original Action failed before publishing #168's branch because its native
case-identity diagnostics reported three conflicts without identifying the
candidate mappings. The owner-authorized recovery is recorded on
[#168](https://github.com/vypdev/domus/issues/168#issuecomment-7293859510) and the
diagnostic is recorded in
[Copilot #1005](https://github.com/vypdev/copilot/issues/1005#issuecomment-7286655292).
The SDD was published first from the fully qualified `c331d1a` destination.
No native admission/reservation or substantive review is inferred from draft
workflow success. Installed Copilot resources and validators remain unchanged.

The available local SDK's unchanged catalog validator accepts all eleven
capability objects. Shopping's table row and evidence block are regenerated
byte-exactly from that renderer; other capability metadata and generated blocks
remain unchanged. Its global renderer still differs from preexisting repository
guidance about absent script aliases and companion plural grammar. No global
`main()` validation or absent alias execution is claimed for that SDK snapshot.

## Corrected immutable Edge.112 checkpoint

The successor pins runtime `b9f1a40379091393929ef80eaba28bb62188b4c4`, archive SHA256
`5d17265530437b03aca25d92d0ad6eb0e1ddddd77e0eff594c3bc3207f93dee3` and wheel SHA256
`8991e2dfcc47ba2b9a8f26583f76d7958378e78c9fc35b8a6415981ce02017ac`. All 252 installed Python modules
and four UI files match before product import; both actual composed OpenAPI
documents and installed-wheel migration, restart, original recovery and activated
restoration pass for genuine schemas 20 and 39. The current compiled UI hashes
refer to this corrected artifact; the original Edge.111 snapshot is retained
separately. The schema remains 40, so the existing Edge.111 breaking boundary
is retained. Actual Edge.112 CPU images, installed native/standalone acceptance,
substantive exact-head review and destination verification remain pending.

The intermediate `aa212f5` AMD64 job passed all 80 container cases, then the
browser runner rejected an occupied fixture port before executing a journey.
The concurrent local 34-case source campaign used that host port without the
CI host lock. Future local campaigns must acquire the same lock; the final
exact-head CI must run normally with server reuse disabled.
