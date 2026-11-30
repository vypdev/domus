# Household API checkpoint

Status: strict HTTP routes, local queries, standalone SQLite composition, manual snapshots, the
[native persistent runtime](native-household-api.md) and the household entry UI are implemented.
Earlier Edge.2/3 packaging and restoration results are historical checkpoints. Current immutable
package identities and observed owner installations are recorded in the
[entry implementation and evidence](household-entry-interface.md); the older retained app is not
the currently running preview. Full administration screens and complete deployment/live
household/recovery acceptance remain separate work.
[Console-approved recovery](administrator-recovery.md) shares the authenticated boundary.

## Run with persistent standalone data

Add `--database /owned/data/domus.sqlite3` to the [standalone command](configuration.md). The parent
directory must exist and be owned by the installation operator. Keep the same explicit installation
UUID and channel when restarting. SQLite initialization validates ownership/schema/channel before
opening or migrating the database; another channel cannot adopt it. Stable and Edge require separate
files and installation identities. No HA credential or session token enters these business tables.

Without this option the executable retains its authentication-preview behavior and opens no business
database. This is a development checkpoint, not the final deployment package. HA app installation
continues to use existing Ingress authentication without requiring standalone OAuth as a prerequisite.

Signing in, opening the authorization endpoint or starting with a new database does not initialize a
household or enroll anyone. Setup and enrollment are explicit commands. See
[the application rules](household-setup.md) and [the actual OpenAPI contract](contracts/household-api.openapi.json).
The live `/api/v1/openapi.json` includes the installation's own cookie namespace; the checked reference
uses the fixture namespace and contains schemas only, with no live credentials or account records.

## Routes and authority

Shopping commands share the exact optional-unit contract documented in
[operations](operations.md#shopping-purchases-and-receipts). The actual OpenAPI
models expose optional non-null `base_unit` without a schema default for free-text
purchases/extras and each purchase-session selection. Canonical values are `piece`,
`gram` and `millilitre`; omission and explicit `piece` have distinct idempotency
fingerprints. Product and selected-extra units remain server-owned. Untracked
mass/volume receipts settle without Inventory movements; tracked-only void,
correction, return and posting rules retain their existing restrictions.

All routes use the validated server-owned session. Forwarding/Ingress identity headers are rejected
by the standalone listener. These routes do not accept an actor, installation ID or household selector.

Both business compositions include nonsecret context in GET /api/v1/session: installation_id, channel,
deployment, application_base, household_api_available, server_time and expires_at. Standalone base
is always /. Time uses a single UTC/monotonic process anchor, preserving the original session
deadline through fresh/grace reads and wall-clock changes. These are the shared runtime contract;
current package and owner-adoption evidence is linked above. Authentication-preview compositions
report household_api_available=false.

The entry UI sends one X-Domus-Context assertion on bound personal requests, encoded as
v1:installation:channel:subject from verified session metadata. Both server compositions compare
it with the actual installation/channel/human before protected work. Wrong, duplicated, empty,
non-ASCII or oversized assertions fail with a safe rejection; they never select an actor or grant
authority. Legacy raw API callers may omit this optional assertion. Current authentication,
authorization, Origin, CSRF and idempotency rules still apply independently. See
[entry context](household-entry-interface.md) and the updated OpenAPI snapshots.

| Route | Meaning | Current local authority |
|---|---|---|
| GET /api/v1/authorization | Own setup/enrollment/member state and M1 permission view | Verified human or an original unexpired read-grace session |
| GET /api/v1/household | Household name, timezone and revision | Household read |
| GET /api/v1/members | Bounded roster, at most 256 records | Member read; other people's HA linkage/exceptions need member-management permission |
| GET /api/v1/policy | Current mapping, adjustments and revision | Policy management; this is a read and may use valid outage grace |
| GET /api/v1/operations/{operation_id} | Own original committed result and observed event-delivery state | Own operation read plus the original command permission |
| POST /api/v1/household | Explicit setup, expected revision zero | Fresh HA administrator before setup; current household administrator for privileged replay |
| PUT /api/v1/household | Name/timezone edit | Fresh human and current household management |
| POST /api/v1/members/enrollment | Explicit own enrollment, expected revision zero | Fresh eligible human and current enrollment rules |
| PUT /api/v1/members/{member_id} | Profile/status/ordinary exception replacement | Fresh human and current member management; last-administrator safeguard |
| PUT /api/v1/policy | Mapping/profile-adjustment replacement | Fresh human and current policy management; provenance and last-administrator safeguards |

The persistent native and standalone compositions additionally expose these administration routes.
The full administration UI and its separate browser journal remain under development.

| Route | Meaning | Current local authority |
|---|---|---|
| GET /api/v1/administration/capabilities | Wired action/revision/journal contract | Verified context; availability is not a caller permission |
| GET /api/v1/administration/roster | Current masked membership, public alias/revision and verified name/source state | Member read before and after bounded source I/O |
| GET /api/v1/administration/directory | Complete bounded source state and eligible account choices | Current policy management before and after source I/O |
| GET /api/v1/administration/members/{member_id}/presentation | Public alias and its independent revision | Member read, or current owner preference read for their own member only |
| PUT /api/v1/administration/members/{member_id}/presentation | Set literal alias, or explicitly clear with null | Fresh human and current member management or applicable own preference write |
| GET /api/v1/administration/preferences | Own locale, summary choice and independent revision | Current owner-scoped preference read |
| PUT /api/v1/administration/preferences | Replace own locale and summary choice | Fresh human and current owner-scoped preference write |
| GET /api/v1/administration/requests/{action}/{key} | Recover own original result when the operation ID was lost | Own operation read and current original-action authority |

Preference bodies require `expected_revision`, `locale` (null, `en` or `es`) and the strict boolean
`routine_participation_summaries`. They accept no member/actor selector. Alias bodies require
`expected_revision` and `alias`; null alone clears, text trims to 1–80 Unicode code points, and
controls/invalid UTF-8 are rejected. Revision values are exact JSON integers from 1 through
9,223,372,036,854,775,807. A browser must preserve them exactly; unsafe numeric rounding is not a
supported representation. Each aggregate has its own revision.

The original-request route admits only `household.update`, `member.update`, `policy.update`,
`member.presentation.update` and `member.preferences.update`. A missing request returns 404 with
no effect; the caller must not automatically resend or replace its key. Another administrator
cannot read an owner's original private preferences. Current original-action permission is checked
before replay or disclosure; changing a revision or payload under the same key remains a conflict.
Both lookup routes are protected reads without a mutation-only CSRF/revision requirement.

Roster metadata has only `state`, nullable `name` and `avatar_state: "unavailable"`. States distinguish
available, confirmed absence, denied and unavailable source facts. A verified account without a name
has an unavailable label. Actual membership survives source failure. Other people's HA linkage and
ordinary exceptions retain the existing roster masking; source metadata cannot reveal those fields.
The directory contains at most 256 complete source facts before eligible-account filtering, with
nullable bounded literal names. A denied/unavailable directory returns no choices and an explicit
state, and does not certify an empty verified directory. Neither read initializes or changes records.
Both reject actor/subject query selectors. A changed membership/policy snapshot returns a conflict
requiring a fresh view; lost authority is checked before disclosure.

Profile results explicitly report `notification_delivery: "unavailable"`. Administration lookups
separately report `event_delivery` as pending, delivered or suppressed. A delivered technical event
does not prove a notification was sent. Historical results retain their absent-current-effect
warning. The capability response specifies the separate version-1 administration journal limit
(eight records, 65,536 bytes, one hour); this advertises a contract rather than a completed UI.

Capability contract version 2 adds the server-owned `household_id` routing scope. It binds
household/policy facts and original receipts even when current aggregate reads are unavailable or
not permitted. The identifier is neither a household-existence assertion nor a client selector or
authority grant. The current administration client rejects legacy unbound capability version 1 and
unknown versions. Original GET recovery still requires current original-action/operation authority,
without an aggregate-read permission, expected revision or mutation CSRF precondition. Journal
version 1 and all five command payload shapes remain unchanged.

The authorization permission list is explicitly scoped to `household_administration`. It is not a
global authorization answer for tasks, inventory or another member's preferences. Later domain APIs
must derive assignment/ownership facts on the server. A member's roster profile is the explicit base
profile, not a claim of another person's currently inherited HA administrator source. The own access
view separately reports effective_role from that person's verified source and the current mapping.

The typed policy permission enum also accepts tasks.read, tasks.claim, tasks.manage,
tasks.record_for_others and tasks.material_use alongside the earlier task permissions. Both published
OpenAPI references include these exact identifiers. The M1 authorization list remains scoped to
household administration. The [task API](tasks/execution.md) rechecks its own scoped authority;
a permission name or generic receipt does not prove material posting. See the
[task companion](../specs/task-execution-foundation.md).

Source authorization responses also include `message` and `action_required`: pending membership
states that the verified account was linked, access is not active, and an administrator must review
it. Enrollment receipts describe what the original operation did; replay after later activation
does not describe the old pending state as current. Historical receipts retain their absent-current-effect
warning. These contract explanations are tested in both HTTP compositions and the built entry UI.
The [acceptance audit](m1-acceptance-audit.md) retains the earlier M1 checkpoint separately.

Pending/unlinked people can see their own access state without gaining household reads. Suspended
or archived members cannot self-reactivate. Active members may see their own linkage/exceptions;
ordinary roster reads omit those fields for everyone else. Policy and operation queries reread local
authority in the same read transaction; an old service instance is not a permission cache.

## Write and retry contract

Every write requires one `Origin` matching the configured public origin, one session-bound
`X-CSRF-Token`, and one `Idempotency-Key`. Obtain CSRF from `/api/v1/auth/csrf`. Keys are 1–128
characters, start with an ASCII letter/digit and otherwise use letters/digits, underscore, dot,
colon or hyphen. Missing, duplicate and malformed keys are rejected. Revisioned commands include their reviewed concurrency precondition. Invalid types, unknown fields and protected permission overrides are rejected.

Bodies must be UTF-8 JSON objects with `application/json` (optionally `charset=utf-8`). Duplicate JSON
keys, nonfinite values, malformed encoding and excessive nesting cannot be silently normalized into a
different command. Query parameters are empty for this checkpoint, including writes. Shared transport
bounds remain 65,536 body bytes, 100 headers/16,384 bytes and a five-second body-receiving deadline.

Current authorization precedes receipt disclosure. The same key and canonical payload return the
original result even after restart, before stale-revision handling. A changed payload returns 409;
a stale new write or inventory changed during proof also returns 409. There is no automatic rebase
or retry under a new key. A busy writer returns `storage_busy`/503 with `Retry-After: 1`; retry only
the identical request/key. Rejected transitions never append partial state, receipt, audit or outbox
evidence. An unexpected 500 cannot prove that a change was not committed: its message preserves that
uncertainty and instructs the client to retry the original payload/key or inspect the operation.
An injected failure after commit verifies that this retry returns one original effect and receipt.

A new successful write returns `state=committed`, operation ID, original result and UTC creation time.
It does not claim that outbox delivery has completed. The operation query observes pending/delivered
from the exact event record, without guessing from a limited queue page. Missing/corrupt atomic
records fail safely. Another actor's operation returns a scoped 404 after current authorization;
unlinked or suspended actors cannot probe its existence. Privilege loss also blocks disclosure of
old privileged results. HTTP has no recovery-approval endpoint.

After a verified history import, replay of rolled-away work instead returns state=historical and
archived_by with the original result/time. Its message explicitly says the effect is absent from
current state; it does not execute the change again. Current authority and payload equality still
apply. Operation queries report delivery=suppressed for historical undelivered events, or delivered
if acknowledgement genuinely occurred. Current operations retain pending/delivered and may include
first archive provenance when selected again. Historical setup does not create a household, and
consumed/canceled recovery cannot reuse an old approval under a new key. These are exercised with
both synthetic fixtures and real offline activations in both HTTP compositions. The installation
console exposes restore preparation/activation/resume; local Edge.3 image cases pass. Complete
deployment and live acceptance remain pending.

## Selected product metadata

The [product metadata companion](../specs/household-inventory-product-metadata.md)
adds one protected selected read and one action to the existing Inventory
command endpoint. Legacy catalog, product registration, stock and receipt shapes
are unchanged; listing products does not query metadata per row.

`GET /api/v1/inventory/products/{product_id}/metadata` requires current
`household.read`. Its closed response contains `product_id`, `product_name`,
`may_manage`, `brand`, `description` and string `revision`. A product without a
metadata record returns empty strings and revision `"0"` without inserting a row.
Foreign identifiers disclose no product facts.

`POST /api/v1/inventory/commands` accepts this strict new variant, with the
existing verified context, origin, CSRF and idempotency protections:

```json
{
  "action": "inventory.update-product-metadata",
  "product_id": "existing-household-product",
  "expected_revision": "0",
  "changes": {"brand": "Example brand"}
}
```

`changes` is a nonempty closed object containing `brand`, `description`, or both.
An omitted field is preserved; an explicit empty string clears it. These optional
string fields deliberately advertise no default in OpenAPI. Explicit
nulls and unknown fields are rejected. Brand admits at most 160 Unicode
codepoints on one line; description admits at most 1,000 and preserves HT, LF
and CR. Brand also rejects Unicode line and paragraph separators U+2028/U+2029; description preserves them. Both reject malformed Unicode and other C0, DEL and C1 controls.
No trimming, Unicode normalization or markup interpretation occurs.
The metadata body and path identifier schemas reject trailing line terminators,
matching the runtime identifier validation without changing legacy schemas.

Current `inventory.manage`, household scope and expected metadata revision are
rechecked in the writer transaction. Revisions range from `"0"` through the
shared signed-64-bit ceiling, with each real change adding one. A stale writer
receives `revision_conflict`. A new identical save receives
`inventory_product_metadata_unchanged`; it creates no revision, receipt, audit,
outbox entry or stock effect. An exhausted changed revision receives
`inventory_product_metadata_revision_exhausted`.

The original receipt result contains only `product_id`, `brand`, `description`
and the new string `revision`. Field presence is part of the command fingerprint.
Exact original-key replay returns that immutable result under current authority,
even after later edits. Different content or field presence conflicts. Query
`GET /api/v1/inventory/requests/inventory.update-product-metadata/{key}` before
explicitly retrying an unconfirmed save; a missing original never causes an
automatic resend. A restored historical original is reported without reenacting
the change. A result is not a substitute for a fresh protected details read.
The UI keeps original-write retry disabled while current management eligibility
is unavailable, revoked or read-only; explicit read recovery retains the request.

Schema 39 stores nondefault metadata separately from product identity and stock.
The migration preserves every original column and row from genuine schema
38, 37, 30 and 20 fixtures. The [qualification record](evidence/product-metadata-qualification.md)
distinguishes local source checks from immutable image and installed Edge gates.

## Manual local barcode lookup

Inventory accepts manually entered ASCII GTIN-8, GTIN-12, GTIN-13 and GTIN-14
numbers under the [local barcode companion](../specs/stock-local-barcode.md).
Validate the original length and GS1 check digit before padding the identity to
14 characters. Preserve leading zeroes. GTIN-8 uses its printed GS1 identity.
Queries and association commands resolve that canonical key within the verified
current household.

| Route or action | Result | Current authority |
|---|---|---|
| `GET /api/v1/inventory/barcode?barcode=036000291452` | Canonical barcode, management hint and nullable association/product | Household read |
| `inventory.link-barcode` through `POST /api/v1/inventory/commands` | Canonical barcode, association ID and product ID | Inventory management |
| `inventory.remove-barcode` through the same command route | Original removed association | Inventory management |
| `GET /api/v1/inventory/requests/{action}/{key}` | Original own command receipt | Original action's current authority |

A valid unlinked query succeeds with both `association` and `product` set to
`null`. A found result includes the stable catalog product ID, reference ID,
name and base unit, together with the association's own ID. Invalid text returns
422. A service, storage or reachability failure is an unavailable read. The
browser retains the entered text, retires previous match facts and offers an
explicit read retry. Requests remain installation-local, including when external
internet connectivity is absent.

A link body contains `action`, `barcode` and `product_id`. Its product must belong
to the current household. One canonical code can identify one product in that
household. Competing links serialize through the existing atomic writer and
household/code uniqueness constraint. An occupied code returns
`inventory_barcode_linked`. The manager reviews and removes its current
association before linking the code again.

A removal body additionally contains `association_id` from the reviewed lookup.
The write matches the household, canonical code, product and exact association
ID. Every successful link receives a fresh association ID, including a link back
to the same product. A stale removal returns `inventory_barcode_changed` and
preserves the later association. The browser refreshes the current match for
another deliberate review.

Both writes use the existing origin, CSRF, idempotency, audit and outbox boundary.
The canonical command payload binds the barcode and product, plus the reviewed
association ID for removal. An equivalent printed form uses the same canonical
payload. A lost successful reply can recover the original receipt. Current
management authority is checked again for receipt access. Association changes
and their receipts commit atomically, and a late failure rolls back both.
Product IDs, quantities, reservations and movement history retain their domain
identities.

SQLite schema 35 adds an initially empty local association index. Upgrade
qualification includes representative schema 34, 30 and 20 inventory. Compatible
checkpoint activation preserves the index and its original receipts. Historical
receipts retain the existing restoration warning, and current queries establish
the association visible after restoration.

The regression inventory maps `stock-local-barcode-C01` through
`stock-local-barcode-C06` to the domain, HTTP and real SQLite migration,
contention, rollback and activation cases in
[`test_inventory_barcodes.py`](../tests/backend/test_inventory_barcodes.py) and
[`test_inventory_barcode_http.py`](../tests/backend/test_inventory_barcode_http.py).
Client command validation, protected response binding, journal replay, read retry
and scope retirement are covered in
[`inventory.test.ts`](../frontend/tests/inventory.test.ts) and the normal
[`page composition`](../frontend/tests/page.test.ts). Browser and installed
acceptance follow `stock-local-barcode-C07` and `stock-local-barcode-C08`.

## HA availability and remaining deployment work

Reads may use the original unexpired lease during a bounded HA availability failure; current local
policy still applies. Writes always reprove the exact human. Rejection, identity mismatch, expiry
or logout cannot become read grace or revive an old credential. Directory lookup serializes use of
private delegated material, checks the session before and after I/O and preserves the absolute lease
deadline. Source/directory permission failure never promotes a transport account or permits a guessed identity.

The standalone directory currently uses the requesting person's delegated HA grant. HA may deny
directory access to an ordinary HA account even when that person has a deliberate Domus administrator
profile. Changes requiring other people's source proof then fail closed. Complete first-release
standalone authority needs the planned companion/installation wiring; this checkpoint does not claim
that capability complete. Native Ingress uses its existing private Core transport authority while
preserving the separate exact-human command actor. The existing gateway is unchanged.

See [checkpoint evidence](evidence/m1-household-api.json), [identity](identity-household.md),
[operations](operations-identity-storage.md) and [native installation](installation-home-assistant.md).

## Named storage location lifecycle

The same protected Inventory command route accepts these closed bodies. Each
requires current inventory management authority and the reviewed positive
`expected_revision` as a decimal string, together with the normal original
request key, verified context and CSRF proof.

| Action | Other required fields |
|---|---|
| `inventory.rename-location` | `location_id`, `name`, `expected_revision` |
| `inventory.archive-location` | `location_id`, `expected_revision` |
| `inventory.restore-location` | `location_id`, `expected_revision` |

Pantry is immutable. Names retain the existing 80-codepoint validation and
household case-insensitive uniqueness. Archived names remain reserved and count
towards the 32 named locations. A real change returns only `location_id`, `name`,
`revision` and `archived`, with the next revision as a string. The old
`inventory.add-location` result remains exactly `location_id` and `name`.

Catalog location rows additionally expose `archive_blocked_reason`, either
`null`, `inventory_location_not_empty` or `inventory_location_pending_effects`.
This hint covers all directly bound stock and live effects, including pending
task-material effects permitted by current task-read access, regardless of the
current product page. Without `tasks.read`, task-derived pending status is omitted
from this read hint. The archive transaction checks every directly bound effect
again under the writer lock, independently of task-read access. General unlocated
product demand and settled historical bindings do not block an empty location.
Archiving never cancels anything automatically.

Missing scoped locations return 404; stale revisions and invalid lifecycle
transitions return 409. Exact no-op renames create no revision, receipt or
history. New transfer endpoints and other new location-bound work must be
active. History keeps archived rows and resolves their current names.
Original recovery still uses `GET /api/v1/inventory/requests/{action}/{key}`
under that action's current authority. A historical receipt after compatible
restoration does not reenact its old write. See the
[qualification record](evidence/storage-location-lifecycle-qualification.md).
