# Editable product brand and description

- Status: Implemented candidate under maintainer-authorized recovery; acceptance is recorded in PR #184
- Date: 2026-11-29
- Catalog capability ID: household-inventory
- Owners: Domus maintainers and Inventory
- Scope: Optional brand and plain-text description on an existing Pantry product
- Source: accepted issue #159 and its owner-confirmed field and revision decisions
- Implementation baseline: accepted develop `14451c596ebe4d15ef902702c3005e5bbb851fd0`, immutable Edge.98, schema 38
- Required review gates: product UX, architecture, testing, documentation, security/operations
- Open product decisions blocking readiness: none
- Publication: the maintainer explicitly authorized branch feature/159-product-metadata from the accepted baseline and this bounded specification recovery; no native SDD admission or runtime acceptance is claimed

## 1. Executive summary

Open Product details from a Pantry product to read its brand and practical notes.
An Inventory manager can change either optional field without creating another
product or changing stock. Emptying a field clears it. Saving uses the current
metadata revision; a conflicting change retains the draft for deliberate review.

```text
Inventory product -> Product details -> Edit fields -> Save changes -> Saved details
                                             conflict -> Review current values
```

Text equivalent: select a product, read its current details, edit and save. If
another save changed those details, review the current values before confirming
the retained draft.

## 2. Problem, current behavior, and evidence

The accepted baseline registers products and manages stock, replenishment and
barcodes. It cannot retain a product's optional brand or usage description.
Shopping notes belong to requests and do not replace product facts.

Observed boundaries are the strict catalog/register contracts, the existing
Inventory command and original-operation owner, and schema-38 location history.
This is a prospective bounded addition to household-inventory requirements R1/R8.
It does not reconstruct an implemented metadata feature or complete the parent
capability's package, category, image, lot or barcode scope.

Native preparation run 46218231167 failed before publication after two drafts.
Its repository-path diagnostic withholds the rejected reference. This proposal
does not claim to identify or fix that defect. The issue's product decisions,
accepted base and exact paths remain the implementation inputs.

## 3. Actors, surfaces, and terminology

Household readers inspect permitted product details. A member with current
inventory management authority changes them. Product identity, name, reference
and base unit retain their existing meaning. Brand and description are literal
optional product facts. Metadata revision orders only changes to those facts;
it is independent of stock and replenishment revisions.

## 4. Goals, non-goals, and fixed invariants

The requirement and case prefixes below belong only to this proposed unit.
They do not rename, alias, copy or recount any existing owning inventory.

| Requirement | Behavior |
|---|---|
| household-inventory-product-metadata-R01 | Brand is an optional literal string of at most 160 Unicode codepoints on one line. Reject malformed Unicode, HT, LF, CR, Unicode line/paragraph separators U+2028/U+2029, other C0 controls, DEL and C1 controls. Preserve admitted supplementary characters and literal text. |
| household-inventory-product-metadata-R02 | Description is optional plain text of at most 1,000 Unicode codepoints. Preserve admitted HT, LF and CR; reject malformed Unicode, other C0 controls, DEL and C1 controls. Render text without interpreting HTML, Markdown, commands or URLs. |
| household-inventory-product-metadata-R03 | Absent metadata reads as empty fields at revision 0 without inserting a default record. A genuinely changed save increments the revision, including a clear. Reject a new identical save without revision, receipt, audit, outbox or history effects. Keep Save disabled when unchanged. |
| household-inventory-product-metadata-R04 | Current household read access protects details. Current inventory management, household scope and expected metadata revision protect every new save and original-write recovery. Recheck authority and revision at the transaction boundary. Foreign identifiers disclose no product facts. |
| household-inventory-product-metadata-R05 | Exact original-key replay returns its immutable original result under current authority, including after later edits. Different content or field presence under that key conflicts. Recovery after restoration never reenacts an effect missing from the selected state and never clears a later unrelated draft. |
| household-inventory-product-metadata-R06 | Metadata, one durable receipt and the existing attributable audit/outbox effects commit atomically. Failure after the actual metadata write rolls all of them back. Concurrent independent writers cannot overwrite silently. Metadata editing creates no stock movement or demand. |
| household-inventory-product-metadata-R07 | Publish optional metadata change fields without default annotations, so omission cannot imply an explicit clear. Metadata product identifier schemas preserve the runtime boundary, including rejection of trailing line terminators. Preserve legacy catalog/register payloads, projections, receipts and command fingerprints exactly. Load protected details lazily for the selected product without per-row fan-out. Reuse the single Inventory dispatcher, pending-command exclusion and original-operation journal. |
| household-inventory-product-metadata-R08 | Retain independent field drafts during validation, read failure, conflict and recovery. Bind them to the verified household/member/product. Retire private views and detailed receipts on ownership or access loss. After a known newly committed save, access-denial guidance retains only a generic in-memory completion statement without product facts or identifiers; it never claims a historical effect is current. A newly admitted command or scope transition retires that statement. If the catalog read becomes unavailable, Refresh product details first recovers current Inventory and then rereads the selected product, retaining drafts and never resending a write. Disable original-write retry until current read/write eligibility is confirmed; retain the original request and explicit read recovery. Later input, outer navigation and a newer editor keep focus. |
| household-inventory-product-metadata-R09 | Upgrade genuine previous schema-38 data and retain schema-20/30/37 compatibility cases. Preserve product/reference identities, location revisions/archive state, balances, movements, barcodes, Shopping sources, task material snapshots and original operations. Restart and compatible snapshot activation retain the metadata contract. |
| household-inventory-product-metadata-R10 | Provide the complete localized keyboard/touch journey in Ingress and standalone, English and Spanish, desktop and 390px mobile, and both themes. Preserve an untouched literal CRLF description when only brand changes. Use the published ha-ui cohort, clear labels and bounded feedback. |
| household-inventory-product-metadata-R11 | Qualify the exact immutable Edge candidate and both actual CPU images with complete global/per-file coverage, substantive review and no valid findings. Document the delivered scope, recovery and migration. Stable/distribution publication remains separately authorized. |

Category, images, package conversion, product lifecycle, camera lookup, Shopping
annotation changes and general-purpose editing are outside this increment.
Text limits, authorization, atomicity and original-operation ownership are fixed.

## 5. Current versus proposed product journey

| Stage | Current | Proposed | User effect |
|---|---|---|---|
| Enter | Pantry product offers stock actions | Product details opens that product's protected facts | The selected product and permission are clear |
| Edit | No product metadata fields | Optional Brand and Description fields | Practical information stays with the product |
| Save | No metadata command | Save changes checks the current revision | Another member's work is not overwritten silently |
| Recover | Existing Inventory recovery | Check the original operation, then read current details | Saved facts and current facts remain distinct |

## 6. Functional behavior and state model

Use a separate metadata value and transaction-owned revision. A read of an
existing product without metadata returns known empty values and revision 0;
an unavailable read never masquerades as that default.

A save identifies the product, expected revision and exactly the fields being
changed. An omitted field is preserved; an explicitly empty string clears it.
Reject an empty change set, invalid types, unsupported keys and a new no-op.
Preserve field presence in the new command fingerprint. This narrow new contract
does not alter any earlier command or register-product receipt.

Check the original request before applying new-command no-op rules, preserving
existing current-authorization requirements. For a new command, obtain current
metadata under the writer transaction, compare the expected revision, merge the
explicit field changes and reject identical resulting values without effects.
After a clear, retain the incremented revision rather than reverting to absence.
The published decimal-string revision schema admits exactly zero through the signed-64-bit ceiling, with no trailing line terminator. Reuse the existing HTTP revision-pattern generator without changing the automation schemas. Metadata revision owns its explicit zero boundary; do not widen the shared
positive-only Revision parser or couple metadata to replenishment policy.

On a conflict, retain the entered fields and require explicit review of current
values before admitting a fresh request. Untouched fields remain untouched.
Current brand or description differing from a dirty draft's baseline requires
that review even when a restored generation reuses the same revision. A clean
editor adopts the fresh values without manufacturing a change.
Never silently update an expected revision and resend an older full product.

| State | Meaning | Primary next action |
|---|---|---|
| Loading | Current details are not established | No action required |
| Readable | Current brand/description, including known absence | Edit if currently permitted |
| Editing | A scoped local draft differs from current values | Save changes |
| Invalid | Entered text violates a field rule | Correct the retained field |
| Conflict | Another save changed the metadata revision | Review current values |
| Unconfirmed | The write reply was not confirmed | Check original operation |
| Saved, read unavailable | The save completed; current details could not reload | Refresh product details |
| Access unavailable/denied | Current facts cannot be shown or changed | Retry the read or contact an administrator |

## 7. User-facing configuration

| Input | Type/default | Allowed values | Scope/persistence |
|---|---|---|---|
| Brand | Optional string, empty | Literal single line, at most 160 codepoints | Product metadata, revisioned |
| Description | Optional string, empty | Literal text, at most 1,000 codepoints; HT/LF/CR admitted | Product metadata, revisioned |
| Language | Existing household/browser choice | English or Spanish with existing fallback | Existing presentation preference |

Recommended: leave either field empty when unnecessary. A meaningful alternative
is a brand plus a multiline storage or usage description. Emptying a previously
saved field is an explicit clear. Do not add trimming, Unicode normalization,
secret inputs, executable content or a configurable permission bypass.

## 8. Clean Architecture design

| Boundary | Responsibility | Forbidden dependency |
|---|---|---|
| Domain | Literal text admission, zero/default revision, changed-value rules | HTTP, SQL, HA and UI frameworks |
| Application | Scoped query, authorized change, replay, atomic orchestration | Concrete persistence or presentation adapters |
| Semantic ports / SQLite | Read and compare/save the metadata through the existing unit of work | An alternative journal or authorization policy |
| HTTP | Strict new projection/command mapping and public schemas | Client-only authority or old DTO expansion |
| Presentation / composition | Selected-product state, public ha-ui controls, messages and focus | Database access or direct mutation policy |

```text
Product details -> Inventory query/command owner -> pure metadata rules
                                      -> existing transaction port -> SQLite
```

Text equivalent: the existing Inventory application owner calls pure metadata
policy and its existing transactional port; adapters supply HTTP and SQLite.
Keep dependency/cycle checks, typed boundaries and exact API schema snapshots.
The read/form controller may own scoped presentation state; it is not a second
write owner. Existing pending commands across Stock and Shopping retain priority.

## 9. UI/UX and content contract

The primary product action is **Product details / Detalles del producto**.
Show the product name, current brand and description, then permitted editing.
Known empty fields are distinguishable from loading or unavailable facts.

| State | Representative content | Primary action |
|---|---|---|
| Pending | Loading product details. | None |
| Editing | QA Pantry Soap — Brand; Description (optional). | Save changes / Guardar cambios |
| Invalid | The brand is too long. Use up to 160 characters on one line. Your text is retained. | Correct Brand |
| Conflict | This product changed. Review the current details before saving your changes. Your draft is retained. | Review current values |
| Unconfirmed | The save reply was not confirmed. Check the original operation before another save. | Check original operation |
| Partial | Product details were saved. Current details could not reload. Your later draft is retained. | Refresh product details |
| Complete | Product details saved. | Continue reviewing this product |

Use exact published @vypdev/ha-ui@0.1.0-next.5 controls. Keep their broad input
safety caps while Domus enforces the narrower codepoint rules, so admitted emoji
and a correctable overlong draft are not clipped. Preserve the textarea's literal
model when the description was not edited; its native display may normalize LF.
Do not read that display back as a changed CRLF description after a brand edit.

Keep labels, error associations, logical headings, keyboard focus and touch
targets readable in both themes. Long words, supplementary characters and
multiline descriptions stay within the narrow view. Render plain text without
activating embedded markup or URLs. One routine result replaces the prior result;
operation identifiers remain progressively disclosed. No background polling,
automatic save, new notification stream or workflow UI is introduced.

## 10. Failure, recovery, and cleanup

| Failure | Retained facts | Automatic write retry | Next action |
|---|---|---|---|
| Invalid text or new unchanged save | Current metadata and entered draft; no new effects | No | Correct fields or leave unchanged |
| Temporary read failure | Scoped independent drafts and earlier receipt; no current-facts claim | No | Refresh product details |
| Competing revision | Both current server facts and retained local change, clearly distinguished | No | Review deliberately |
| Lost successful reply | Original request key, fingerprint and durable result | No replacement key | Recover original operation |
| Revoked/foreign scope | Retire private facts, drafts and receipt details. A newly committed save may retain only generic completion wording in the same scoped view; no IDs, content or current historical-effect claim. A newly admitted command or scope retires it. | No | Restore legitimate access |
| Transaction failure | Prior metadata/revision/receipt/audit/outbox state | No hidden resend | Retry explicitly after recovery |
| Historical result after restore | Original operation remains historical | Never reenact | Read the selected current product |

User-facing errors explain impact, cause, action and retained state. A saved
receipt is not changed into a failed save because a subsequent read failed.
After actual acceptance, stop owned QA runtimes and clean only owned synthetic
records and temporary sources using the applicable confirmation requirements.

## 11. Security, permissions, and privacy

Every current read and write uses existing verified household/member ownership.
An identifier or client-supplied grant is not authority. Recheck current grants
for writes and original-write recovery, including revocation between read/review
and commit. Close private views on verified ownership loss; do not adopt another
product's draft. A read failure is not proof that old private facts remain allowed.

Treat text and wire input as untrusted. Bound parsing and values, reject malformed
Unicode/control characters and unsupported keys, and keep text inert. Use the
existing protected request owner and audit records. Do not send descriptions,
household facts or identifiers to external services or add secrets to logs.

## 12. Observability and operational UX

The existing operation result explains saved, rejected, unconfirmed and historical
outcomes. Persist one attributable receipt/audit/outbox set for a changed save;
no-op rejection produces none. Current details show their own revision without
confusing it with an earlier result. Technical diagnostics contain correlation
and typed error information, not description text or credentials. No new external
provider, log stream, metric service or notification budget is required.

## 13. Compatibility, migration, rollout, and rollback

The previous accepted runtime is immutable Edge.98, source
`2263646e179b493c7792b0e1e6378c9be3d7dfec`, schema 38. Its source archive SHA-256 is
`1b8c9b23de5b7ed29d915d7a425b8d9ff5c5fa7aefae84218327d1df92ce6744`; wheel SHA-256 is
`3c39409543114a069c3c74499736441023cf3a4eb35d6cf4398b43468f188a90`.
Qualify the installed producer before importing it for historical captures.

Create the next schema transactionally with absent metadata at revision 0.
Preserve every original column/row outside the new owner. Capture a separate
representative genuine schema-38 fixture using unchanged accepted code and
synthetic principals, with location revisions/archive/history/receipts and an
exact SQL round trip. Do not export the private installed QA owner's data.
Retain the committed genuine schema-20/30/37 fixtures, their real provenance and
previous image recipes unchanged. Test migration failure rollback as well as
success, restart and snapshot activation.

Qualify a new immutable Edge source/archive/wheel pin after implementation. Keep
a compatible previous application and cold data pair before upgrading. Restoring
the prior binary requires restoring compatible data; never point an old binary
at an unsupported newer schema. No Stable or distribution deployment is included.

## 14. Testing strategy and numeric budget

Proposed minimum: **12 new distinct owning cases**, derived below. They are a
floor for this delta, not executed results or native admission. Repeated runs and
deployment parameters do not increase the count. Preserve every existing case,
alias, assertion, reciprocal mapping, workflow rule, deadline and coverage floor.

| Area | Minimum distinct cases | Risks |
|---|---:|---|
| Literal text policy | 2 | Brand/description boundaries and malformed or inert input |
| State/application | 2 | Absent/default/clear/no-op and atomic effects |
| Replay/concurrency | 2 | Original operation identity, conflicts and independent writers |
| Authorization/adapters | 2 | Current scoped authority and strict lazy projections |
| Compatibility/migration | 1 | Genuine old data, failure rollback, restart and restore |
| Presentation | 2 | Draft/focus ownership and localized accessible control behavior |
| Installed/image delivery | 1 | Exact artifact, both CPUs and actual deployment acceptance |
| Total | 12 | Distinct scenarios below, without recounting retained cases |

| Case ID | Area | Requirements | Scenario |
|---|---|---|---|
| household-inventory-product-metadata-C01 | Literal text policy | household-inventory-product-metadata-R01 | Admit literal single-line brand boundaries and supplementary characters; reject 161 codepoints, malformed Unicode, line breaks and prohibited controls without clipping the correctable draft. |
| household-inventory-product-metadata-C02 | Literal text policy | household-inventory-product-metadata-R02 | Admit 1,000-codepoint literal descriptions with HT/LF/CR; reject excess, malformed/control input and wrong types. Render hostile-looking markup as inert text. |
| household-inventory-product-metadata-C03 | State/application | household-inventory-product-metadata-R03 | Read absent metadata without writes at revision 0; change, clear and change again with monotonic revisions. New identical saves and empty change sets produce no receipt, audit, outbox or history. |
| household-inventory-product-metadata-C04 | State/application | household-inventory-product-metadata-R06 | Commit exactly one changed metadata result with its receipt/audit/outbox and no stock/demand effect. Inject failure after the real metadata write and verify complete rollback. |
| household-inventory-product-metadata-C05 | Replay/concurrency | household-inventory-product-metadata-R05 | Lose a successful reply and recover its exact original key/result, including after a later edit. Changed content or changed field presence under that key conflicts; recovery preserves a later unrelated draft. |
| household-inventory-product-metadata-C06 | Replay/concurrency | household-inventory-product-metadata-R03, household-inventory-product-metadata-R04, household-inventory-product-metadata-R06 | Race independent connections at one revision: one save succeeds and the stale writer retains its draft for explicit review. Omitted fields and their literal content remain intact. |
| household-inventory-product-metadata-C07 | Authorization/adapters | household-inventory-product-metadata-R04, household-inventory-product-metadata-R08 | Deny foreign identifiers, insufficient current read/write/recovery authority and revocation at commit. Verified ownership changes retire prior private fields and pending ownership safely. |
| household-inventory-product-metadata-C08 | Authorization/adapters | household-inventory-product-metadata-R07 | Preserve strict legacy catalog/register/receipt shapes and material/Shopping facts. Load only selected details, reject unsupported new wire fields and use one existing command/recovery owner across workspaces. |
| household-inventory-product-metadata-C09 | Compatibility/migration | household-inventory-product-metadata-R05, household-inventory-product-metadata-R09 | Upgrade genuine schema 38 and retained 20/30/37 inputs without changing original business data. Verify failed-migration rollback, restart, activated compatible snapshots and historical original recovery without reenactment. |
| household-inventory-product-metadata-C10 | Presentation | household-inventory-product-metadata-R08, household-inventory-product-metadata-R10 | English keyboard in both compositions covers loading/read/edit/invalid/conflict/unconfirmed/saved/read-failed/denied states. Independent field/product drafts and later user focus survive reads and original recovery. |
| household-inventory-product-metadata-C11 | Presentation | household-inventory-product-metadata-R01, household-inventory-product-metadata-R02, household-inventory-product-metadata-R10 | Spanish touch at 390px in both compositions/themes keeps long literal text, labels, feedback and controls legible. A brand-only save preserves an untouched CRLF description and ordinary cross-workspace work. |
| household-inventory-product-metadata-C12 | Installed/image delivery | household-inventory-product-metadata-R09, household-inventory-product-metadata-R10, household-inventory-product-metadata-R11 | Qualify both actual CPU images and the exact installed native/standalone Edge candidate with real synthetic product edits, original results, restarts, compatible rollback evidence and scoped QA cleanup. |

Keep 100% global and per-file supported coverage for every authored backend,
frontend, tooling and calendar module, including independent source inventories.
Use meaningful policy, HTTP, persistence, replay, race and component checks;
assert semantics and side effects rather than only snapshots or declarations.
Use controlled fixture clocks/IDs and real independent SQLite transactions.
Source and actual-image browser journeys retain zero retries and their existing
complete inventories. Human installed observations supplement these checks and
must name their actual artifact, input, results and limitations.

## 15. Documentation and discoverability

Register this companion under the existing household-inventory capability and
link it reciprocally from the parent without replacing its retained inventory.
Update the generated catalog through the actual installed SDK entrypoint; the
README's named package aliases are absent at this baseline, so record the real
unmodified invocation rather than claiming an alias ran.

Update the user guide, household API and both generated API snapshots with the
normal details/edit journey, current permissions, explicit clear, conflict and
original-operation recovery. Explain migration, compatible rollback and the
remaining broader Product scope. The qualification record maps every new case
to actual evidence; it distinguishes source, image, installed and human claims.

### Planned artifact changes

The following table distinguishes existing files from proposed creations. API
field names, permission strings, package coordinates and commit identities in
this document are typed contract/provenance examples, not repository file paths.
All actual source references must resolve at the accepted base or be declared.

| Path | Change |
|---|---|
| specs/household-inventory.md | update |
| specs/catalog.json | update |
| specs/CATALOG.md | update |
| docs/roadmap.md | update |
| docs/user-guide.md | update |
| docs/household-api.md | update |
| docs/installation-home-assistant.md | update |
| addon-edge/Dockerfile | update |
| addon-edge/config.yaml | update |
| addon-edge/artifact.json | update |
| addon-edge/CHANGELOG.md | update |
| addon-edge/README.md | update |
| addon-edge/DOCS.md | update |
| tests/backend/test_app_package.py | update |
| docs/contracts/native-household-api.openapi.json | update |
| docs/contracts/household-api.openapi.json | update |
| backend/src/domus/application/inventory.py | update |
| backend/src/domus/application/inventory_ports.py | update |
| backend/src/domus/application/inventory_queries.py | update |
| backend/src/domus/infrastructure/sqlite.py | update |
| backend/src/domus/infrastructure/sqlite_inventory.py | update |
| backend/src/domus/infrastructure/sqlite_snapshots.py | update |
| backend/src/domus/entrypoints/inventory_http.py | update |
| backend/src/domus/entrypoints/http_contract.py | update |
| backend/src/domus/entrypoints/automation_http.py | update |
| backend/src/domus/entrypoints/http_errors.py | update |
| backend/src/domus/entrypoints/http.py | update |
| backend/src/domus/entrypoints/native_http.py | update |
| frontend/src/domain/inventory.ts | update |
| frontend/src/adapters/inventory-http.ts | update |
| frontend/src/adapters/inventory-journal.ts | update |
| frontend/src/application/inventory-controller.ts | update |
| frontend/src/presentation/domus-inventory.ts | update |
| frontend/src/presentation/inventory-messages.ts | update |
| frontend/src/presentation/inventory-operation-feedback.ts | update |
| frontend/src/composition/entry-runtime.ts | update |
| frontend/src/composition/entry-page.ts | update |
| frontend/playwright.entry.config.ts | update |
| frontend/tests/inventory.test.ts | update |
| frontend/tests/page.test.ts | update |
| frontend/tests/shopping-annotations.test.ts | update |
| frontend/tests/e2e/catalog.spec.ts | update |
| tests/containers/test_storage_locations_image.py | update |
| tests/containers/storage_locations_runtime.py | update |
| tests/containers/daily_runtime.py | update |
| tests/containers/shopping_annotations_runtime.py | update |
| tests/containers/restore_fixture.py | update |
| tests/containers/test_recurrence_image.py | update |
| tests/containers/administration_rollback_fixture.py | update |
| tests/containers/test_shopping_annotations_image.py | update |
| tests/containers/test_app_compatibility.py | update |
| tests/containers/test_relative_recurrence_image.py | update |
| tests/containers/test_app_image.py | update |
| tests/containers/test_administration_image.py | update |
| tests/backend/test_inventory_catalog_http.py | update |
| tests/backend/test_inventory_catalog_storage.py | update |
| tests/backend/test_activation_compatibility.py | update |
| tests/backend/test_automation_draft_storage.py | update |
| tests/backend/test_daily_automation_execution.py | update |
| tests/backend/test_inventory_barcodes.py | update |
| tests/backend/test_inventory_movements.py | update |
| tests/backend/test_inventory_recurrence.py | update |
| tests/backend/test_pantry_replenishment.py | update |
| tests/backend/test_physical_receipt_return.py | update |
| tests/backend/test_physical_receipt_void.py | update |
| tests/backend/test_point_allocation_storage.py | update |
| tests/backend/test_posted_receipt_correction.py | update |
| tests/backend/test_purchase_balance.py | update |
| tests/backend/test_purchase_sessions.py | update |
| tests/backend/test_recurrence_frontier.py | update |
| tests/backend/test_recurrence_lifecycle_migration.py | update |
| tests/backend/test_restore_source.py | update |
| tests/backend/test_rewards_storage.py | update |
| tests/backend/test_scheduled_automation_cancellation.py | update |
| tests/backend/test_scheduled_automation_storage.py | update |
| tests/backend/test_shared_shopping.py | update |
| tests/backend/test_shopping_annotations.py | update |
| tests/backend/test_shopping_storage.py | update |
| tests/backend/test_sqlite_history.py | update |
| tests/backend/test_sqlite_identity.py | update |
| tests/backend/test_sqlite_member_profiles.py | update |
| tests/backend/test_sqlite_recovery.py | update |
| tests/backend/test_sqlite_recurrence.py | update |
| tests/backend/test_sqlite_recurrence_integrity.py | update |
| tests/backend/test_sqlite_snapshots.py | update |
| tests/backend/test_sqlite_task_integrity.py | update |
| tests/backend/test_sqlite_task_materials.py | update |
| tests/backend/test_sqlite_task_reviews.py | update |
| tests/backend/test_storage_location_lifecycle.py | update |
| tests/backend/test_task_categories.py | update |
| tests/backend/test_task_restoration.py | update |
| .github/workflows/ci_check.yml | update |
| .github/workflows/actions.lock | update |
| tests/python/test_ci_contract.py | update |
| specs/household-inventory-product-metadata.md | create |
| backend/src/domus/domain/product_metadata.py | create |
| frontend/src/domain/product-metadata.ts | create |
| frontend/src/application/product-metadata-controller.ts | create |
| frontend/src/presentation/domus-product-metadata.ts | create |
| frontend/stories/product-metadata.stories.ts | create |
| tests/backend/test_product_metadata.py | create |
| tests/backend/test_product_metadata_http.py | create |
| frontend/tests/product-metadata.test.ts | create |
| frontend/tests/e2e/product-metadata.spec.ts | create |
| tests/containers/test_product_metadata_image.py | create |
| tests/containers/product_metadata_runtime.py | create |
| tests/fixtures/sqlite/v38-storage-location-source.sql | create |
| tests/fixtures/sqlite/v38-storage-location-source.provenance.json | create |
| tests/fixtures/sqlite/generate_v38_storage_location_source.py | create |
| tests/fixtures/schema38-app/Dockerfile | create |
| docs/evidence/product-metadata-qualification.md | create |
| docs/evidence/product-metadata.json | create |


Additional necessary artifacts must be declared explicitly before publication.
Preserve existing historical fixtures and image recipes rather than rewriting
their producer lineage. Metadata implementation may update their callers to add
the new current-schema check while retaining every older compatibility case.

## 16. Acceptance scenarios

Execute all twelve owning scenarios with current facts and observable effects.
A reader can inspect known metadata, a manager can save real changes, conflicts
are reviewable and original operation recovery is distinct from a new save.
Legacy catalog, stock, task and Shopping workflows remain qualified. Every
normative behavior maps to a case and to concrete tests or installed evidence.

## 17. Requirements traceability

| Requirement | Cases |
|---|---|
| household-inventory-product-metadata-R01 | household-inventory-product-metadata-C01, household-inventory-product-metadata-C11 |
| household-inventory-product-metadata-R02 | household-inventory-product-metadata-C02, household-inventory-product-metadata-C11 |
| household-inventory-product-metadata-R03 | household-inventory-product-metadata-C03, household-inventory-product-metadata-C06 |
| household-inventory-product-metadata-R04 | household-inventory-product-metadata-C06, household-inventory-product-metadata-C07 |
| household-inventory-product-metadata-R05 | household-inventory-product-metadata-C05, household-inventory-product-metadata-C09 |
| household-inventory-product-metadata-R06 | household-inventory-product-metadata-C04, household-inventory-product-metadata-C06 |
| household-inventory-product-metadata-R07 | household-inventory-product-metadata-C08 |
| household-inventory-product-metadata-R08 | household-inventory-product-metadata-C07, household-inventory-product-metadata-C10 |
| household-inventory-product-metadata-R09 | household-inventory-product-metadata-C09, household-inventory-product-metadata-C12 |
| household-inventory-product-metadata-R10 | household-inventory-product-metadata-C10, household-inventory-product-metadata-C11, household-inventory-product-metadata-C12 |
| household-inventory-product-metadata-R11 | household-inventory-product-metadata-C12 |


Domain policy and Inventory use cases own text, revision, authority and replay;
SQLite owns atomic persistence; HTTP owns strict mapping; the selected-product
presentation owns draft/focus behavior. The user/API/evidence documentation in
section 15 records their measured acceptance without promoting the parent scope.

## 18. Implementation sequence

Publish this bounded specification with its catalog/backlink on the explicitly
authorized branch from the exact accepted base. Then add pure metadata policy, transaction/HTTP contracts and
meaningful negative/race/replay checks. Add the selected-product read/form using
the existing command owner and public ha-ui controls. Capture genuine previous
data and qualify migration/restoration, documentation and schema snapshots.
Complete full same-head CI, substantive review and actual immutable Edge UX before
the normal merge; then verify destination CI, Branch Sync and native issue closure.

## 19. Definition of Done

- Every requirement and all twelve distinct cases have meaningful traceable evidence.
- Current grants, transaction/revision rules, original-key and historical recovery pass.
- All retained identities, fixtures, cases, deadlines, generated contracts and source inventories remain intact.
- Global/per-file coverage and architecture checks pass on the exact implemented head.
- Keyboard/touch, EN/ES, desktop/mobile and both themes pass in both entry modes.
- Both actual CPU images and the exact installed Edge candidate pass; owned QA cleanup is recorded.
- User, API, migration, recovery, scope and qualification documentation are current and discoverable.
- No valid substantive review finding remains, and normal merge/destination/issue closure are verified.
- This increment does not claim the broader Inventory or M5 roadmap is complete and does not publish Stable.

## 20. References and decisions

The [parent Inventory contract](household-inventory.md) and [accepted issue #159](https://github.com/vypdev/domus/issues/159) own the product scope.
The owner confirmed 160/1,000-codepoint literal fields, allowed description
whitespace, prohibited controls, initial revision 0 and changed-only saves in
[comment 7075458500](https://github.com/vypdev/domus/issues/159#issuecomment-7075458500). Existing original-operation and protected-owner rules remain.
The new command's explicit field presence protects untouched literal values;
it is independent of old command contracts. [Copilot #1004](https://github.com/vypdev/copilot/issues/1004#issuecomment-7249843072) records the withheld
native path diagnostic, including the fresh run/reference; this proposal claims
no native publication or underlying-cause diagnosis.
