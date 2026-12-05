# Create and use named shared shopping lists

- Status: Draft
- Catalog capability ID: shopping-management
- Related issues/PRs: https://github.com/vypdev/domus/issues/167
- Selected base: develop `f0e6fe910102a39b7457c30b51bdcfca809b16fd`
- Date: 2026-12-03
- Last verified: not applicable to this prospective increment
- Owners: household product owner and Domus maintainers
- Scope: named ownership of manual Shopping requests over the existing aggregate
- Required review gates: product UX, architecture, testing, documentation, security/operations
- Open decisions blocking readiness: none identified

## 1. Executive summary

Household members can organize manual requests into durable named shared lists.
The initial Shopping view remains the complete household aggregate. A default
list owns historical manual requests and the existing automatic Pantry/task
requirements; additional lists own only explicitly targeted manual requests.
Creating, selecting, adding, inspecting sources, purchasing and deliberately
clearing the intended request must form one useful journey.

A list's identity remains independent of its visible label. Shopping managers
create and rename lists with revision checks and original-request recovery.
Existing request, purchase and clear permissions remain authoritative. Buying
never silently clears or transfers another list's request or creates list stock.

## 2. Problem, current behavior, and evidence

The retained Shopping owner requires multiple shared lists, but the inspected
application has a household-wide ShoppingExtra without a list owner. The current
SQLite candidate query merges products and free-text extras globally. Its pure
allocation first allocates stock/incoming supply to automatic Pantry/task needs,
then appends independent manual extras. Keep that ordering and arithmetic.

The inspected HA projection traverses all outstanding candidate pages and creates
external UIDs from installation/channel/product/extra. Preserve those fields for
existing identities; list labels must not enter that fingerprint. The Overview
projection likewise requires authoritative aggregate counts rather than first-page
inference. Earlier qualification remains evidence for its exact sources only.

The verified develop base includes the exact free-text units from PR188 and the
fixture corrections from PR190 and PR192. The base passed full CI and Branch Sync.
Its package matches the installed and accepted Edge.112 byte for byte. Edge.112
uses schema 40. Authentic synthetic input and the compiled previous-client journal
slice are available for the compatibility cases. The new named-list scenarios
are prospective until their own executable evidence is recorded.

The existing Shopping owner and annotation companion retain their case inventories.
The observed domain, application, adapter and client behavior at this base
defines the compatibility constraints for this extension.

## 3. Actors, surfaces, and terminology

- A household reader chooses Aggregate, Default or a named shared list and reads
  currently permitted rows and source details.
- A requester adds a manual extra under the existing request grant, with an explicit
  list target, canonical unit, amount, literal note and priority.
- A Shopping manager creates/renames lists and uses the existing purchase, session,
  receipt and clear workflows under their existing independent grants.

Aggregate is a view, not an extra mutable list. Default is one durable household
list identity with the automatic destination role. A named list is an additional
manual-source owner. A label is visible text, not an identity or authorization key.
All lists are shared within the current household; no list-private grant is added.

## 4. Goals, non-goals, and fixed invariants

| Requirement | Contract |
| --- | --- |
| shopping-named-lists-R01 | Durable household-scoped list identities, explicit default role and current revision independent of labels. |
| shopping-named-lists-R02 | Literal one-line labels up to160 Unicode codepoints; accepted equivalent-name rejection and exact no-op behavior. |
| shopping-named-lists-R03 | Authorized atomic create/rename with current revisions, immutable history, exact original replay and unchanged-key conflict. |
| shopping-named-lists-R04 | Explicit immutable owner of every manual extra, legacy omitted-target compatibility and authoritative foreign/missing rejection. |
| shopping-named-lists-R05 | Complete Aggregate/Default/named projections preserve single global automatic allocation, independent manual quantities and source identities. |
| shopping-named-lists-R06 | Existing household purchase/session/receipt/stock authority and product guard remain unchanged across lists. |
| shopping-named-lists-R07 | List/item/source pagination binds actual household, view target, query and current access; aggregate attention/HA remain complete. |
| shopping-named-lists-R08 | Draft and uncertain-operation ownership survives navigation without retargeting, payload rewriting or automatic resend. |
| shopping-named-lists-R09 | Published ha-ui flows support EN/ES, keyboard/touch, focus/error recovery, both themes and narrow layouts. |
| shopping-named-lists-R10 | Existing authorization, household/participant isolation and privacy retirement protect reads, writes and recovery. |
| shopping-named-lists-R11 | Genuine previous/schema20 migration, corruption/late-failure rollback, restart, restoration and compatible prior-pair recovery preserve old facts. |
| shopping-named-lists-R12 | Actual contracts, coverage, both CPU images, immutable installed Edge and exact-head/destination qualification establish delivery. |

No list archive/delete/move, configurable automatic routing/default adoption,
shopper assignment, price/refund, package/lot or online lookup feature is added.
Renaming the existing default changes its label only; its identity and automatic
role remain fixed. Stable distribution still requires separate owner authority.
Do not claim the broader Shopping owner complete or display placeholder controls.

## 5. Current versus proposed product journey

Current: open the single aggregate -> add a product/free-text request -> inspect
sources -> buy/receive -> explicitly clear the request when appropriate.

Proposed: open the unchanged aggregate -> create a shared list if permitted ->
choose its view -> add a request with that explicit target -> inspect that list's
sources -> use the existing household purchase/session/receipt flow -> deliberately
clear that exact source. Return to Aggregate to see complete household work.

```mermaid
flowchart LR
    A[Open Shopping] --> B[Choose shared list]
    B --> C[Add an explicit manual request]
    C --> D[Inspect its sources]
    D --> E[Buy and receive]
    E --> F[Deliberately clear the request]
```

Text equivalent: open Shopping -> choose the list -> add the explicitly owned
request -> inspect its sources -> buy/receive -> clear only the intended request.

The selector distinguishes Aggregate from real list names and marks the durable
default role. A default label may be renamed under the same manager/revision rules
as another list, without adopting a new destination. Initial label General works
in both supported languages; store its visible text exactly and enforce the same
household uniqueness rule. Localized role labels remain separate from stored text.

## 6. Functional behavior and state model

### List identity and labels

Each household has exactly one durable default identity. Setup and migration create
it atomically; restart and restoration do not invent a replacement. A list has an
immutable household/identity/creation record, current visible label and revision.
Create begins revision1. A real accepted rename advances once and records history.

Restoring an older snapshot without list storage and migrating the same household
again must yield the same Default identity. Define and pin that identity derivation
or equivalent durable restoration mapping; a fresh random migration ID is insufficient.
Current-schema startup validates missing/corrupt Default ownership rather than silently
repairing it. Compare both revision and exact baseline label during conflict review,
including a restored different label with an equal revision number.

Reject malformed Unicode, forbidden controls and line separators, empty/equivalent-
empty labels and values longer than160 Unicode codepoints without truncation.
Preserve accepted spaces and valid text in the visible label. The accepted duplicate
key is outer Unicode whitespace trim -> NFC -> Unicode case-fold -> NFC. Enforce it
transactionally per household, excluding the current list during rename. Do not use
NFKC or silently replace the accepted comparison rule. The backend is authoritative;
the client must not claim equivalent-name availability from a partial catalog.

Exact visible no-op rename keeps Save disabled and creates no revision, receipt or
history. A case-only correction is a real rename. A new-key duplicate create is a
conflict, never a successful alias/reuse. Exact authorized original replay returns
the original receipt before considering a new no-op or newer current revision.

### Requests and projections

Every manual extra has one immutable list owner. An omitted old add-extra target
resolves to the durable household default while staying absent in its original
command/fingerprint. A supplied target is strict, non-null command intent. Resolve
the actual current household/list before admission; missing or foreign IDs never
fall back. Clearing still addresses the exact extra under existing authority.

Compute the existing product allocation once with current stock, reservations,
incoming supply and permitted automatic sources. Aggregate retains every source
once; Default retains automatic sources and its own manual extras; a named list
retains only its manual extras. Tracked manual quantities from different lists stay
independently attributable. Free-text requests retain separate IDs even when names
match. Names never move, merge, satisfy or authorize a request.

### Purchases and source selection

The purchase/session/receipt ledger remains household-wide. Product units and the
single-outstanding-product guard remain global. Existing source selections retain
their exact extra or product identities and amounts; changing the visible list does
not replace them. Resolve any selected extra authoritatively, including its actual
owner. Neither recording a trip nor receiving/cancelling it clears manual sources,
introduces per-list stock or copies automatic needs. The existing Purchase does
not own a list or manual extra. A product selection identifies the household
product; a free-text session selection resolves its current extra before storing
the purchase facts. Opening a purchase from a named view must not imply that the
purchase fulfills or belongs to that list. Keep the existing purchase/session
commands and replies exact; explicit new target intent belongs on manual requests.

### Browsing and ownership

Aggregate creation shows an explicit request target, initially Default. Entering a
named view may initialize an empty form for that target, but cannot retarget an
existing draft or pending operation. Preserve independent household/participant/
target drafts and show the applicable target beside the form and recovery action.
Navigation to another list may retain a hidden draft with a deliberate return
action; it does not silently submit, clear or transfer it. Rejecting current access
retires private facts and recovery affordances according to existing privacy rules.

Use stable list ordering with immutable creation/identity tie-breakers. Pagination
must work beyond one page, preserve selected labels not yet present on that page
through an authorized identity read, and never turn missing lists into Default.

### State transitions

| State | Visible meaning | Allowed continuation | Owner |
| --- | --- | --- | --- |
| Reading | Current target/catalog access is being checked | Ready, unavailable or rejected access | Scoped application query |
| Ready/empty | Complete permitted current page, possibly with More | Choose, create, rename or request as permitted | Current read model |
| Draft | Exact label/target and unsaved content belong to this draft | Save, explicit discard or retained navigation | Scoped form owner |
| Submitting | One admitted intent has its original key and target | Confirmed, uncertain or rejected | One command/journal owner |
| Confirmed/read unavailable | The commit succeeded but current facts cannot be read | Refresh current facts without another save | Receipt plus read recovery |
| Uncertain | The original outcome is not established | Check original, then only an explicitly eligible retry | Original operation owner |
| Conflict | Current revision/name facts differ from reviewed intent | Deliberate current-state review preserving entered text | Current command authority |
| Historical | Restore removed a later effect | Inspect retained receipt; query current identity separately | Restoration/original policy |
| Access rejected | Private current context is unavailable or denied | Reverify current household access | Authentication/authorization boundary |

## 7. User-facing configuration

| Input | Default | Allowed values | Persistence/owner |
| --- | --- | --- | --- |
| Visible Shopping view | Aggregate | Aggregate, durable Default or accessible named identity | Navigation; never changes command intent |
| New/renamed label | Exact current label for rename | Accepted literal one-line Unicode,1..160 codepoints and nonempty duplicate key | Current list revision/history |
| New manual request target | Default in a fresh Aggregate form | One actual accessible list identity | Captured draft and original command |
| Amount/unit/note/priority | Existing request defaults | Existing exact quantities/units and annotation contract | Independent manual source |

Create/rename labels and choose the visible Shopping view or explicit manual-request
target. No new system-level, authentication, gateway, permission or network setting
is needed. No user has to calculate identifiers, normalization keys or paging tokens.
List rename does not alter automatic routing, current sources or purchase history.

Recommended example: keep automatic needs in Default and add a separate Camping
list for explicitly requested trip supplies. A meaningful alternative is to keep
all manual requests on Default and use Aggregate exactly as before. Unknown targets
reject rather than taking either example as fallback. No per-list stock, new grant
or automatic-routing preference is configurable here.

## 8. Clean Architecture design

- Domain owns label validation, equivalence and list value/revision semantics. The
  existing pure automatic allocation remains its sole policy owner.
- Application services own current grants, create/rename commands, original receipts,
  transactional list/extra changes and scoped projections. UI and HA adapters do not
  evaluate an alternative allocation or resolve ownership by a display name.
- Ports expose household-scoped lists, immutable extra ownership and paging. SQLite
  owns the corresponding constraints, history and atomic migration; native errors map
  to the existing public application error style without exposing other households.
- HTTP composes actual protected models in both modes; strict codecs preserve optional
  field presence and cursor binding. Regenerate actual OpenAPI compositions.
- Frontend keeps typed command/read/journal codecs and scoped draft state, using the
  exact published ha-ui cohort for selector, fields, actions and feedback. HA/Overview
  reuse aggregate application projections and existing external UID construction.

```mermaid
flowchart LR
    HTTP[Protected entrypoint] --> App[List use case]
    App --> Domain[Label and allocation policy]
    App --> Port[Household/list transaction port]
    SQLite[SQLite adapter] --> Port
    App --> View[Scoped presentation model]
```

Text equivalent: protected input enters the application; pure domain decisions and
semantic transaction ports produce a scoped view. The concrete SQLite adapter
implements the port. No domain module imports FastAPI, SQLite, Lit or ha-ui. Existing
import-linter/architecture tests and the typed frontend dependency policy must check
the new modules; actual HTTP schemas and database invariants are executable gates.

## 9. UI/UX and content contract

The view selector and explicit request target have different understandable labels.
Both selectors keep the current authorized option available across catalog pages.
Use localized option context to identify a real shared list even when its visible
name matches the Aggregate label. Keep the entered name verbatim in the editor
and in the selected-list heading. A finite set of options shows current results
and an explicit way to browse further when the server has more. It must not
silently make a valid later list or its retained draft unreachable.
Create list is visible only with current management authority. Rename identifies the
selected real list and its exact current label; no-op Save is disabled. A conflict
keeps entered text, displays permitted current values and requires deliberate review.

Use literal plain text for labels, notes and source names. Error messages explain
duplicate/equivalent names, bounds, missing targets, lost authority, stale revisions
and unavailable reads without leaking a foreign label. Focus the failing field or
the current recovery action unless newer user interaction has taken ownership.

Support complete EN desktop keyboard and ES390px browser-touch journeys, both themes,
long labels, visible focus, correct field associations, reachable primary actions,
selection popup scrolling and no horizontal document overflow. An unavailable or
partial read is never shown as an empty household list or a complete total.

Representative primary view:

```text
Shopping
View: Camping                    [New list]
Camping                          [Rename]
Add a request to: Camping
Item / amount / unit / optional note / priority
[Add manual request]
Current requests, exact sources and existing purchase actions
```

Concrete variants of this same owning view:

| State | Example visible content | Primary continuation |
| --- | --- | --- |
| Pending, no action required | Creating Camping… Your name and original request are retained. | Wait; competing Shopping writes stay unavailable. |
| Action required, duplicate | Camping was not created. A shared list already uses an equivalent name. Your entered name is still here. | Correct the focused name, then Create list. |
| Failed before commit, unavailable | Camping could not be saved because household storage is temporarily busy. Your name is retained. | Deliberate eligible retry with the original operation, never an automatic POST. |
| Partially complete, saved/read unavailable | Camping was created. Its current requests could not be loaded. | Refresh Camping; do not create it again. |
| Uncertain reply | The result of creating Camping has not been confirmed. Your original request is retained. | Check original operation; do not manufacture a new key. |
| Current rename conflict | Your name Camping supplies was not saved. This list is now called Weekend trip. Your entered text is retained. | Review the current name before submitting a distinct intent. |
| Completed | Camping · Shared list. No manual requests yet. | Add a request to Camping. |

These are product messages, not proof of executed states. Translate their meaning
into EN/ES and use the owning typed error/current-receipt facts to select them.

Pending disables only competing actions and identifies the original target. A
duplicate focuses the retained label with a corrective message. A stale revision
offers Review current name. A lost reply offers Check original operation. A saved
commit followed by a failed read shows the saved result and Refresh list. Completed
work displays authoritative current facts and its original receipt separately.

GitHub descriptions/qualification use one bounded PR and issue, exact source links
and retained concise diagnostics. Update rather than duplicate equivalent reports.
Only verified merge/destination evidence closes the issue; labels supplement facts.

## 10. Failure, recovery, and cleanup

| Failure | Retained facts | Automatic resend | Required action |
| --- | --- | --- | --- |
| Invalid/duplicate label | Exact entered text and target | No | Correct the focused label |
| Revision conflict | Draft, baseline and permitted current label | No | Explicitly review current values |
| Missing/foreign target | Original scoped draft; no foreign data | No | Verify/reopen the actual current list |
| Uncertain write | Exact key/payload/target and independent later draft | No | Check the original operation |
| Commit succeeded/read failed | Real saved receipt and retained independent input | No | Refresh current facts |
| Current access rejected | Durable household records/originals; private view retired | No | Reverify current access |
| Historical restored receipt | Actual historical outcome, current absence unchanged | No | Review current records; never recreate automatically |

Validation and duplicate/conflict failures retain the draft and produce no partial
list/source/history/receipt. Late SQL uniqueness/history/receipt/FK failures roll
back the complete transaction. Concurrent writers have one valid winner rather
than duplicate list identities or silently rebased labels.

Before a write, retain its original key, exact payload and target. An uncertain
result offers an explicit original check; navigation or read retry does not resend.
Changed intent uses its own reviewed operation rather than changing the pending
packet. Preserve a later unrelated draft through historical-result recovery.

Restoration may remove a later list even if a historical operation remains readable.
Show the historical result honestly; do not recreate the list, move its old source,
fall back to Default or present the rolled-away record as currently available.
Clean only owned synthetic QA installations, data, sources and unused artifacts.

## 11. Security, permissions, and privacy

Use existing current household read, Shopping management, request, purchase and clear
policy checks independently. List creation does not grant request authority and a
selector is not an authorization boundary. Current scope/actor/CSRF/origin checks
and original-operation ownership remain mandatory in both compositions.

Bind every list lookup and cursor to its actual household and current access. Avoid
foreign-ID existence or label disclosure. Task-derived source details still require
task read permission. Reject current authentication/household access by retiring
private list facts, drafts and protected recovery continuations according to the
existing policy. No parent DOM, private HA storage, external lookup or new credential
is required. Render all user text inertly and reject malformed/control input.

## 12. Observability and operational UX

Members see saved/current conflicts, original-operation recovery and actionable read
failures in the owning workflow. Detailed source, schema and image diagnostics stay
secondary. Existing correlation IDs and exact source/artifact identities support
operators without exposing credentials, private records or raw production databases.
Keep build, synthetic source tests, real CPU images and installed observations distinct.

## 13. Compatibility, migration, rollout, and rollback

Recheck the actual previous schema when this increment starts. Produce authentic
synthetic data with that accepted runtime, not a relabeled current database. Include
unit-bearing/manual annotated sources, product metadata, automatic demand, mixed
sessions, partial receipts, original operations and representative multiple-household
integrity where supported. Schema20 remains an independent genuine migration input.

Migration creates durable Default ownership and new list storage without changing old
extra IDs, notes, priorities, source/HA UIDs, purchases, receipt chronology or original
replies. Validate historical SQL, data and referential integrity before adopting the
new schema. Late DDL/FK failures roll back schema, records and version. Reject forged
current or unsupported future schemas. Fresh and migrated schemas must agree.

Freeze a genuine accepted previous journal slice to prove legacy packets stay intact
and unsupported new list-bearing requests fail closed on an older client. Whole-app
rollback requires the prior runtime paired with its compatible cold data; an older
app must refuse upgraded storage. Test restart and actual snapshot activation, then
both real CPU images and an immutable Edge upgrade. Stable distribution is separate.

## 14. Testing strategy and numeric budget

Minimum budget:32 fresh distinct scenarios in section16. Repeating rows, modes,
locales, architectures or build variants does not increase this count. Earlier
Shopping cases and aliases remain references, not new reservations or execution
credit. Refine the budget upward if implementation reveals independent risks.

| Category | Fresh scenarios |
| --- | ---: |
| Domain/configuration/pure planning | 4 |
| State/application/idempotency/races | 7 |
| Adapters/provider contracts | 4 |
| Workflows/setup/schema | 5 |
| UI/UX/localization/sanitization | 5 |
| Integration/security/migration | 7 |
| Total | 32 |

Preserve100% global/per-file supported coverage and independent authored-source
inventories. Retain the expected full compiled browser inventories with zero hidden
skips/retries. Product CI and substantive review qualify the same final commit;
record Copilot tooling exceptions separately without inferring product approval.

## 15. Documentation and discoverability

Publish the companion in the existing Shopping capability and generate its affected
catalog row/evidence block with unchanged repository tooling. Preserve the parent
prefix and all published IDs. Update user guidance for Aggregate/Default/named views,
create/rename, explicit targets, source attribution and original recovery. Record
qualification, actual migration input provenance, Edge pins and compatible rollback.
Keep roadmap claims bounded to this increment rather than completing all Shopping.

## 16. Acceptance scenarios

The [qualification record](../docs/evidence/shopping-named-lists-qualification.md)
links each case to its executable evidence.

| Case | Observable behavior |
| --- | --- |
| shopping-named-lists-C01 | Literal one-line Unicode labels accept exactly at160 codepoints; empty/control/malformed/over-limit values reject without truncation. |
| shopping-named-lists-C02 | Outer Unicode whitespace/NFC/case-fold/NFC equivalent labels conflict across distinct household list identities. |
| shopping-named-lists-C03 | Case-only own rename advances once; exact visible no-op creates no revision/receipt/history and disables Save. |
| shopping-named-lists-C04 | Each household has one stable Default identity across setup, migration, restart and restore; renaming its label preserves that role. |
| shopping-named-lists-C05 | Create/rename exact original replay, same-key changed intent and current revision conflicts preserve immutable results. |
| shopping-named-lists-C06 | Competing equivalent creates admit one list and one receipt; the losing unique-constraint path has no partial effect. |
| shopping-named-lists-C07 | Competing renames and late history/receipt failures retain the correct prior/current revision atomically. |
| shopping-named-lists-C08 | Existing manager, requester, purchaser, clearer and reader grants remain independent, including revocation before recovery. |
| shopping-named-lists-C09 | Foreign/missing list IDs and unrelated household/participant contexts reject without label disclosure or default fallback. |
| shopping-named-lists-C10 | An omitted legacy extra target retains its old fingerprint and defaults correctly; supplied non-null target binds exact intent. |
| shopping-named-lists-C11 | The same tracked product requested on two lists retains each source identity, amount, annotation and attribution. |
| shopping-named-lists-C12 | Matching list/item/product text never merges, moves, satisfies or changes ownership of a free-text request. |
| shopping-named-lists-C13 | Aggregate, Default and named projections preserve the single existing global automatic stock/incoming allocation. |
| shopping-named-lists-C14 | Source details and explicit clear preserve literal notes/priorities/canonical units and affect only the intended extra. |
| shopping-named-lists-C15 | Catalog/item/source pagination beyond one page rejects cross-view/list/query/actor cursor reuse without omissions. |
| shopping-named-lists-C16 | Complete Overview aggregation counts every outstanding source appropriately without first-page inference or duplicate product rows. |
| shopping-named-lists-C17 | Existing HA UID construction survives names/renames and complete traversal or capacity failure stays honest. |
| shopping-named-lists-C18 | The global outstanding-product guard and authoritative selected-source/session identities remain valid across lists. |
| shopping-named-lists-C19 | Purchase, partial receipt/cancel and Pantry posting do not clear another independent manual request or manufacture list stock. |
| shopping-named-lists-C20 | Draft and selected-source ownership survives view/participant/revision changes, newer typing and a later unrelated draft. |
| shopping-named-lists-C21 | Uncertain create/rename/extra/clear recovery checks the exact original target without another POST or automatic resend. |
| shopping-named-lists-C22 | Genuine old browser packets remain intact; an older client retains unsupported new list-bearing packets and fails closed. |
| shopping-named-lists-C23 | Genuine immediately previous runtime data migrates with all original columns, receipts, source and default identities preserved. |
| shopping-named-lists-C24 | Genuine schema20 data independently migrates with all old facts and original operations preserved. |
| shopping-named-lists-C25 | Historical corruption, forged/future schema and late DDL/FK failure reject or roll back the entire migration. |
| shopping-named-lists-C26 | Real restart and activated historical restoration preserve current facts and never recreate a rolled-away list from an old receipt. |
| shopping-named-lists-C27 | Both protected HTTP compositions enforce strict field presence and the actual generated OpenAPI snapshots. |
| shopping-named-lists-C28 | EN desktop keyboard and ES390px browser touch complete create/select/add/source/purchase/clear with reachable actions. |
| shopping-named-lists-C29 | Rename conflict/no-op/error recovery retains long literal text, visible focus, both themes and no document overflow. |
| shopping-named-lists-C30 | Exact published ha-ui consumption and authored-source coverage retain global/per-file100% with meaningful independent inventories. |
| shopping-named-lists-C31 | Actual amd64/ARM64 images prove prior-pair refusal/rollback, migration and the complete compiled native/standalone journeys. |
| shopping-named-lists-C32 | The exact immutable Edge passes installed HA upgrade/native/standalone/reopen acceptance with owned QA cleanup and separate destination proof. |

## 17. Requirements traceability

| Requirement suffix | Policy/use case/adapter/presentation owner | Scenario suffixes / required evidence | Documentation |
| --- | --- | --- | --- |
| R01 | List domain, household setup, SQLite migration | C04, C07, C23, C26 | Default role and migration guide |
| R02 | Label value policy, unique key, name form | C01, C02, C03, C06, C29 | Name validation and conflict recovery |
| R03 | List commands, AtomicCommands, history adapter | C03, C05, C06, C07, C21 | Create/rename and original recovery |
| R04 | Manual request use case and ownership port | C09, C10, C11, C12, C14 | Explicit request targets and sources |
| R05 | Existing allocation policy and scoped projections | C11, C12, C13, C14, C16, C17 | Aggregate/Default/named semantics |
| R06 | Existing household purchase/session/receipt owner | C18, C19, C28 | Buying versus deliberate clear |
| R07 | Catalog/item/source query and cursor adapters | C09, C15, C16, C17 | Paging and missing-target recovery |
| R08 | Inventory journal, list commands and scoped draft state | C05, C20, C21, C22, C26 | Retained drafts and uncertain originals |
| R09 | Published ha-ui presentation and localization | C20, C28, C29, C30, C32 | Accessible EN/ES complete journey |
| R10 | Existing authorization and protected HTTP compositions | C08, C09, C15, C21, C27 | Existing independent grants and privacy |
| R11 | Schema adapter, authentic previous producer and activation | C04, C22, C23, C24, C25, C26, C31 | Upgrade, restore and prior-pair rollback |
| R12 | Exact source/coverage, CPU images, Edge and destination gates | C27, C28, C29, C30, C31, C32 | Catalog and bounded qualification evidence |

Suffixes refer only to this companion's declared namespace. They are references,
not additional case definitions or permission to reserve another capability's IDs.

## 18. Implementation sequence

1. Qualify the final168 destination after the fixture follow-ups and recheck167's native form/gate/branch/base facts. Publish
   the owning SDD before implementation, recording any owner-authorized recovery.
2. Prove label/default/domain and atomic schema contracts with genuine previous inputs.
3. Implement scoped commands/projections/cursors and both actual protected compositions.
4. Add exact typed client/journal state and the complete published-component workflow.
5. Qualify complete source/coverage, both CPU images, immutable installed Edge and review.
6. Merge the reviewed same head, qualify destination/Branch Sync, close167 and retire
   only owned unused QA while retaining the current compatible rollback pair.

## 19. Definition of Done

Every declared scenario has executable evidence at its proper layer and honest
limitations. Both compositions/languages and real CPU images pass; runtime/artifact
pins and genuine migration inputs are immutable and verified. Coverage remains100%
globally/per file; substantive review has no valid active findings. Installed Edge,
merge, exact destination CI/Branch Sync and issue closure are verified separately.
Verify the canonical section structure, unique new case definitions, reciprocal
catalog entries and preserved owner inventories. Check local document links with
`uv run --no-dev domus-check docs`. Keep specification checks, implemented scenario
evidence and Stable distribution separate.

## 20. References and decisions

- Existing Shopping owner and annotation companion, preserved without rewriting.
- docs/roadmap.md, application experience, current Shopping application/SQLite/HTTP
  adapters and the actual published ha-ui cohort.
- Owner Q1: https://github.com/vypdev/domus/issues/167#issuecomment-7089951606
- Native gate: https://github.com/vypdev/domus/issues/167#issuecomment-7089819936
- Withheld case-identity diagnosis: https://github.com/vypdev/domus/issues/167#issuecomment-7090401124
- Qualified develop [CI](https://github.com/vypdev/domus/actions/runs/47106464735)
  and [Branch Sync](https://github.com/vypdev/domus/actions/runs/47106464793).
- [Accepted Edge.112](https://github.com/vypdev/domus/pull/188#issuecomment-7304485911)
  and [migration provenance](https://github.com/vypdev/domus/issues/167#issuecomment-7381183744).
