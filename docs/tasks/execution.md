# Task execution API

The development backend exposes the same task application services in the native HA app and
standalone Container composition. The product task interface and real domain
consumers remain incomplete. This API is not first-release acceptance or evidence of owner adoption.

Native access uses the existing trusted HA Ingress session. Standalone access uses its existing
Domus session after HA authorization. There is no additional task login. Every change requires fresh
HA proof, current local permissions, Origin, the session's `X-CSRF-Token` from `/api/v1/auth/csrf`
and an `Idempotency-Key`. Never copy transport credentials into a task body.

All routes below are under `/api/v1/tasks`. Both actual composed schemas are retained:
[standalone](../contracts/household-api.openapi.json) and
[native](../contracts/native-household-api.openapi.json).

## Create and read

POST `/definitions` accepts a title-only body:

```json
{"title": "Wipe table"}
```

Creation defaults to revision zero and active/available work. One transaction creates the definition,
first occurrence, any absent task defaults, original receipt, audit and source event. Optional content
fields are `description`, `priority`, `tags` and initial `state` (`draft` or `active`). Optional policy
values belong to `overrides`; supplying a real override also needs administrator configuration
authority. Household, account, member attribution for claims, installation and channel are server-bound.

GET `/definitions` and `/occurrences` return `items` and `next_cursor`, with 25 items by default and
at most 100. Use a canonical integer `limit` and return the cursor with the same filters and limit.
Definition lists accept `state`; occurrence lists additionally accept `assignee_id` and
`definition_id`. Unknown or duplicate query parameters fail. Cursors expire after five minutes by
default and can become invalid after a process restart. Pages are not a cross-page snapshot.

GET `/overview` returns `assigned` and `unclaimed` groups. Each has an exact `total` and up to
25 task summaries ordered by occurrence ID. The response includes each item's occurrence ID, title,
and state. Assigned work uses the verified member and the assigned, in-progress, and blocked
states. Unclaimed work uses the available state. Both groups use one protected household snapshot
and the current Tasks read grant. The route accepts an empty query and delegates item detail to
the existing occurrence route.

GET `/definitions/{id}` returns current definition facts. GET `/occurrences/{id}` returns its frozen
definition snapshot, current policy rules, required work, current cycle and action hints. Hints do
not authorize a later change; the command checks again. GET `/policy` returns defaults with revision
zero when absent and never initializes them.

GET `/definitions/{id}/template` is a separate selected-template projection under current
`tasks.read` and the verified `X-Domus-Context`. Its empty-query response contains `definition`
(the unchanged current-definition DTO), `recurring` (a current non-retired fixed or relative
association, including a paused schedule) and independent `can_manage`. One application read
transaction obtains these facts. List rows do not cause individual template reads. The existing
definition and occurrence response shapes and recurrence-review action enum remain unchanged.

Definition reads include frozen material binding/planned-quantity facts. A quantity is a canonical
decimal string such as `"0.25"`, never a floating-point number or an internal `{value: ...}` object.
Create/update now accept `materials`, a list of at most 32 unique selections such as
`{"reference_id": "inventory-reference", "planned_quantity": "0.25"}`. Only Inventory resolves
product, unit, location and current precision; clients cannot substitute those fields. Explicit
link/replacement/clear requires current task authority and inventory.manage, including receipt
replay. Omitted/null preserves the original canonical request; explicit `[]` remains distinct.
The default composition has no real Inventory provider yet: nonempty linking returns a safe 503
before any task/default/receipt is written. Fixtures do not supply a product catalog or stock ledger.

## Edit and assign

PUT `/policy` requires an expected revision and nested `rules`. Revision zero initializes absent
defaults. It is administrator-only. Rule defaults include eligible self-claim, role-default
verification, participant-adult approval, task-scoped materials and the performed prerequisite gate.
Material settings are policy facts; only an actual Inventory provider can confirm stock consumption.

PUT `/definitions/{id}` replaces content/lifecycle fields at the expected positive revision.
Omitted or null `overrides` preserves existing values; an empty object resets inheritance and also
requires configuration authority. Existing occurrences and cycles keep their original snapshots.
Paused/archived definitions do not create new work.

The recurring editor uses this existing PUT with exact `expected_revision`, `title`, `description`,
`priority`, captured `tags` and captured definition `state`. It omits category, overrides and
materials, retaining their current values and any captured archived category without requiring
creation, configuration or material-link permission. The writer rechecks current `tasks.manage`
and revision atomically; the read affordance grants no write authority. Unchanged, archived and
exhausted-revision requests retain the existing rejection codes and validation order.

GET `/requests/task.definition.update/{key}` checks the caller's original definition update under
current read and management authority. Its result names a definition and its new revision, with
no occurrence ID or cycle. Exact key/body replay produces the original result; a changed body
conflicts. Restored-away receipts remain historical and cannot recreate the effect. The Tasks
journal preserves this typed original through reload, and older clients fail closed on unfamiliar
pending definition records without rewriting their bytes. Revoked management retires corresponding
browser proof while independently authorized Tasks reads remain available.

POST `/definitions/{id}/occurrences` creates work with optional `assignee_ids`, `prerequisite_ids`,
`required_subtask_ids` and UTC millisecond `due_at`. Each ID list is unique and bounded to 32.
PUT `/occurrences/{id}/assignment` replaces assignees; an empty list explicitly releases eligible
work. PUT `/occurrences/{id}/dependencies` replaces both required-work lists. Current management,
resource scope, revision, graph acyclicity and eligible lifecycle state are checked transactionally.

## Claim, perform and verify

POST `/occurrences/{id}/claim` accepts only the expected revision. It derives the sole claimant from
the verified actor. Eligible restricted members may claim available work by default; household/task
configuration may disable it. A claim does not waive adult verification.

POST `/occurrences/{id}/transition` accepts `expected_revision`, `target` and optional `reason`.
Block, cancel and skip decisions require a meaningful reason. Completion and reopening have dedicated
commands; a state setter cannot bypass them.

POST `/occurrences/{id}/complete` accepts:

```json
{
  "expected_revision": 2,
  "performer_ids": ["member-id"],
  "performed_at": 1793491200000
}
```

The example timestamp is a UTC millisecond instant, not a value to reuse for new work. Actual
performers, recording actor and assignees are distinct. Recording for others needs a separate grant.
A restricted actor must be assigned and include themselves. Completion snapshots performer profiles,
effective policy/revisions and actual work time. Future work time is invalid. Dependencies must be
performed by default; the configurable approved gate additionally waits for required verification.

Adult-only performance needs no verification by default. Any restricted performer requires a current
authorized adult. POST `/occurrences/{id}/verify` accepts revision, `cycle_id`, `decision`
(`approved`/`rejected`) and a nonblank reason for rejection. Participant-adult approval is allowed by
default; an independent-adult policy remains available. Approval does not close the cycle.

POST `/occurrences/{id}/reopen` requires revision, original current `cycle_id` and a meaningful reason.
It closes that cycle, preserves performed/verification facts and opens the occurrence without
automatically reopening completed dependents. Its source event is not proof of points compensation,
stock return or completed downstream processing.

Completion additionally accepts up to 32 unique `material_usages`, for example
`[{"line_id": "server-created-line", "quantity": "0.5"}]`. Use only frozen line IDs from the
occurrence. Identity, canonical quantity and unit precision are validated before work effects.
Missing actuals remain unknown; explicit zero requests no movement. Valid work survives ordinary
material denial, shortage or provider absence with a visible pending outcome. Separate recording
also waits for deliberate settlement. Approval, reopening, stock/grant changes and receipt replay
never retry consumption automatically.

GET `/occurrences/{id}` includes current-cycle `materials`. GET `/occurrences/{id}/materials`
requires the original `cycle_id` and returns current outcomes for that scoped open or closed cycle,
in frozen line order with at most 32 entries. Both reads recheck current task-read permission, use
one local read transaction and never contact Inventory. A cycle absent after restoration returns
404; its retained original operation remains historical evidence rather than current state.

Each outcome distinguishes submitted quantity, desired `quantity`, state/pending reason and the
last `confirmed_quantity`, `confirmed_effect_revision`, `posted_at` and movement reference. A pending
correction cannot claim its desired total has already been consumed. Reopening removes the current
cycle projection but leaves its explicit original-cycle query available. Original receipt outcomes
stay unchanged. Decision A36 allows any currently authorized material participant to correct
confirmed consumption while preserving original facts and requiring Inventory confirmation.

## Dependency review

The internal source for future domain consumers is documented in
[development](../development.md#typed-lifecycle-event-source). It exposes original lifecycle facts
through both business runtimes without adding a human HTTP surface or claiming consumer delivery.

Reopening a prerequisite or required subtask preserves already-completed dependent work. Each
original dependent cycle exposes a distinct cause for each later source reopening in that cycle's
completion-to-reopening interval. Durable outbox positions determine order even when timestamps tie.
Overlapping prerequisite/subtask links share one cause with both relationships. Delivery
acknowledgement never hides a cause, and restored-away effects do not create current alerts.

GET `/occurrences/{id}/dependency-reviews` requires the original `cycle_id`, supports the same
bounded pagination, and optionally filters `state=pending|reviewed` (all by default). Use the same
cycle, state and page size with its next cursor. GET `/occurrences/{id}` previews pending causes
for its current completion cycle and exposes `dependency_review_required`. Explicit older-cycle
queries retain historical review facts. Current source state, verification and satisfaction of the
original cycle's dependency gate appear separately from review state. Completing a prerequisite
again never silently accepts the review.

Under A37, POST `/occurrences/{id}/dependency-reviews/{source_operation_id}/acknowledgement`
accepts the original `cycle_id`, cause `expected_revision` (1 while pending) and a meaningful `reason`
of at most 1000 characters. Current `tasks.manage` authority is required, including original receipt
recovery. The resulting review has revision 2 and records the manager's local member ID, time and
reason, even if the prerequisite is still pending. Its condition stays visible. Work/cycle revisions,
points and material facts remain unchanged; an older acceptance never clears a later reopening.

One writer commits the receipt, audit and outbox event together. The original key returns its
original outcome; a second acceptance under a new key conflicts. After restoration, a retained
historical acknowledgement can be inspected or recovered without changing restored review state.
New acceptance still requires a live cause. Missing work or revoked current authority cannot expose
an original operation. These are task review facts, not proof of real Points/Inventory delivery.

## Explicit material settlement

POST `/occurrences/{id}/materials/{intent_id}/settlement` accepts `cycle_id`, `expected_revision`,
`action` and optional `quantity`/`reason`. The revision belongs to the intent, not the work or cycle.
Use the original cycle even after reopening or a later performance. Actions are:

- `post`: explicitly retry known pending consumption, including separate recording.
- `correct`: supply a canonical new total and a nonblank reason of at most 1000 characters.
- `dismiss`: retain an unposted intent as dismissed, with a nonblank reason. Confirmed consumption
  cannot be erased by dismissal; use an authorized correction and actual Inventory confirmation.

Only correction accepts a nonnull quantity. Missing actual quantity must first be recorded with a
correction, including explicit zero when unused. A zero with no prior consumption requests no
movement. Returning a pending correction to the already confirmed total needs no new movement.
Ordinary invalid transitions return 409 (`material_actual_quantity_required`,
`material_already_settled`, `material_unchanged`); stale intent revisions also conflict. Work/cycle
revisions and verification are unchanged by settlement.

Every action obtains fresh human proof and checks current material authority. Server-recorded
original source selectors and performers are evidence, not grants. Original receipt disclosure
rechecks that scope against current work and current permissions. Correcting a desired total and
confirming it can advance the intent revision twice; both CAS steps, receipt, audit and source event
share one transaction. An unexpected consumer failure rolls back every step, including attached
fixture SQL. Actual Inventory remains responsible for ledger policy and effects.

During provider absence or shortage, a valid requested correction remains pending and retains the
last confirmed total/movement. Retry deliberately with the new current intent revision. Retrying
an original key recovers its original outcome after later corrections or restoration, without
calling Inventory again. A historical receipt can be recovered when its intent/cycle is absent,
provided current work and original-scope authority remain available; it cannot recreate the effect.
If current work is absent or access is revoked, disclosure is denied. History exposes the original
`material_action`, intent ID and reason independently from live material state.

## Recover a result and inspect history

Keep the original payload, key and operation ID. A stale revision/different key cannot replace an
uncertain result. If the response fails after commit, retry the same request/key. GET
`/operations/{id}` looks up only your own task operation and rechecks the original command's current
authority, including configuration and on-behalf grants. The common household operation endpoint
continues to own household administration; task receipts use this task-specific route.

GET `/occurrences/{id}/history` returns safe chronological pages. It exposes local member attribution
and selected task facts, without raw HA account identifiers or canonical internal requests. Restored
operations whose effects are absent are marked historical; current retained projections appear once.
An original historical receipt never authorizes replaying its effect. Review current state before
deliberately requesting fresh work with a new key.

Receipt results remain immutable. `delivery` concerns only generic outbox acknowledgement; it does
not confirm Inventory, Points or recurrence acceptance. A historical effect reports suppressed
delivery. Current task cycle/source results explicitly retain `consumer_delivery: "unconfirmed"`.

Existing valid sessions may read local tasks during temporary HA unavailability, subject to current
local permissions and the original session expiry. Changes remain blocked until HA can reverify the
actor. Explicit HA rejection removes access instead of opening an outage grace period.


## Task workspace access and original recovery

GET `/api/v1/tasks/access` requires current task-read authority and returns only the canonical `household_id`, current `member_id` and server-derived `can_create` affordance. It does not widen the separate household-administration permission scope and never accepts a client-selected principal. Task detail continues to supply current `allowed_actions`.

GET `/api/v1/tasks/requests/{action}/{key}` recovers the caller's original workspace request when its response and operation ID were lost. Supported actions are `task.create`, `task.claim`, `task.assign`, `task.transition`, `task.complete`, `task.verify` and `task.reopen`. Current task-read, exact own actor/action/key scope and recorded original command authority are checked before disclosure. This task-specific recovery does not require the separate operations.read browsing grant; the operation-by-ID query retains that grant. The response binds `action`, `command_key` and `operation_id`, and distinguishes pending/delivered current event evidence from suppressed historical evidence. A historical receipt does not recreate an absent task effect.

The UI retains at most eight originals and 65,536 UTF-8 bytes for one hour in its own `tasks` journal namespace, separated by installation, channel, HA subject, household and canonical membership. It stores no credentials. A write is prepared only after storage is confirmed. Lost replies are recovered by GET; the UI does not automatically resend a POST, mint a replacement key or evict unresolved work. Clock rollback, corrupt storage, an unconfirmed write or an external storage change blocks new effects while preserving the original bytes. Expired records are pruned without refreshing identity or renewing the session deadline.

Task forms enforce the same Unicode code-point limits as their command inputs: 160 for a title, 4,000 for a description and 1,000 for a review reason. An overlong draft stays visible with its field marked invalid and submission disabled until corrected. The native UTF-16 maxlength capacity permits astral characters without treating them as two business characters.

The task list uses bounded page navigation, not an accumulating feed. Next page replaces the displayed page with the next at-most-25 items using its opaque cursor; Refresh tasks returns to the first page. Every navigation rechecks current identity, household/member scope and local task grants. Earlier pages are not cached or appended, so an arbitrarily large household list cannot become an unbounded private browser collection.

Reject and reopen stay disabled until a nonblank reason is entered. Approval remains available without a reason; all three actions still enforce the shared 1,000-code-point maximum.
