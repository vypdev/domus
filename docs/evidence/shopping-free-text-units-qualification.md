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

A separate native QA application is stopped on the genuine previous Edge.110
before upgrading. Its schema-39 baseline contains a zero-stock gram product with
saved multiline metadata, a three-piece manual request with a note, and a
four-piece untracked purchase with one physical piece received and three due.
The owned cold pre-update backup and post-upgrade values still require verification.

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
The final local frontend campaign passes 2,602 cases with 100% across 10,647
statements, 9,937 branches, 2,239 functions and 7,721 lines, globally and per file.
All eight new compiled journeys pass without retries within the complete
193-case source entry inventory. All 85 fictional catalog journeys pass, including
both selectors' typography and existing note contrast checks. Neither inventory
has skipped, flaky or unexpected cases. The CPU images and installed acceptance
have separate gates.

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
