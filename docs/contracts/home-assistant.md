# Proposed Home Assistant entity and service contract

Status: Draft. Public identifiers below are proposals to review before implementation.
The existing Home Assistant gateway is already integrated. No gateway installation, code change,
MCP transport or MCP tool implementation belongs to this contract.

## Source of truth and identity

Domus owns its task, shopping, stock and points records. HA entities are derived views.
Existing unrelated native task/shopping lists remain untouched; future import would need its own reviewed policy.
Each installation/channel has a stable instance ID. Entity unique IDs include that ID and record identity,
so renaming an entity or co-installing Edge cannot alias Stable.
Services are registered once in HA under domus; selectors require a configured integration entry/instance,
and multi-instance calls must explicitly choose it. Names are stable English identifiers in every UI locale.

## Entities

| Proposed entity | State / semantics | Attributes or retrieval |
|---|---|---|
| sensor.domus_tasks_due | Count of pending due occurrences in household local day | freshness and bounded summary; detailed items via query_tasks |
| sensor.domus_tasks_overdue | Count of past-due incomplete occurrences | same count/filter semantics as UI |
| `sensor.domus_low_stock_products` | Implemented opt-in count of products with available stock below their replenishment minimum | Integer count only. Open Domus Overview for details. |
| `sensor.domus_weekly_family_points` | Opt-in posted earned points for one selected active member and the current household week | Numeric points only. Uses the work date for delayed postings and reversals. |
| `sensor.domus_posted_family_points_balance` | Opt-in posted ledger balance for one selected active member, possibly negative after reversal | Numeric points only. Uses the protected Family balance after posted reward spending. |
| `binary_sensor.domus_attention_required` | Opt-in indication of overdue tasks or products below their replenishment minimum | Up to two ordered reason codes. Open Domus for details. |
| calendar.domus_schedule | Planned occurrence windows and due-date markers | stable UID; actual completion is not substituted |
| `calendar.domus_completion_history` | Separate opt-in calendar of retained task performances | Recorded task title, actual performed time and one stable UID per completion cycle. |
| `todo.domus_tasks` | Implemented opt-in open household occurrences | Read-only titles, current task states and stable opaque occurrence identities. |
| `todo.domus_shopping` | Implemented opt-in outstanding purchasing lines | Read-only names, quantities, units and stable opaque item identities. |

Actual entity_ids are assigned by HA and may have channel/instance suffixes; clients discover them.
Availability is unavailable when authoritative data cannot be read; empty successful collections remain empty success.
State properties read cached projection data and do not perform blocking network calls.

[Completion history](../tasks/ha-completion-history.md) reads the same retained
performance cycles as the protected Domus calendar. A reopened task can have
multiple performances with distinct event identities. The calendar exposes each
recorded title and actual time through a grant dedicated to this projection,
installation and channel. Complete dated ranges can be read in Home Assistant.
An authorized empty range is available with no events. Denied, incomplete or
oversized ranges are unavailable. Plan and due events stay in the separately
configured Schedule calendar.

The [open-task list](../tasks/ha-open-tasks.md) reads the existing open-only
occurrence selection in one household transaction. It includes draft, available,
assigned, in-progress and blocked work. Completed, cancelled and skipped work
leaves the list. Reopening an occurrence restores its item identity. Each
occurrence retains its definition snapshot title through later definition edits.
A complete snapshot contains up to 1,000 occurrences, including work beyond the
first display page. A larger list is unavailable. A failed refresh hides cached
items. The separate installation, channel and task-purpose grant authorizes this
read. The entity advertises zero mutation features. Continue creating, assigning,
completing and reviewing work through Domus.

The [low-stock sensor](../tasks/ha-low-stock-sensor.md) shares the Overview total,
which subtracts reservations and includes all qualifying products beyond the display limit.
Its separate installation/channel grant authorizes only the bounded count.
The companion treats an unsuccessful refresh as unavailable and retains the entity
registry identity through a valid refresh or reconfiguration.

The [weekly Family points sensor](../tasks/ha-weekly-family-points.md) shares
the current household week and posted earned total from Overview. Its isolated
grant authorizes one active member and sends only the integer earned amount in
hundredths. Home Assistant displays the amount in points. A successful empty
week reads zero. If the member or grant becomes ineligible, the next failed
refresh marks the entity unavailable. The receiving Home Assistant instance
controls readership of the state and any retained history.

The [Family balance sensor](../tasks/ha-family-points-balance.md) uses a separate
member grant to read the posted balance from Family. It includes task awards,
linked reversals and posted reward spending. Reservations and pending points
remain separate amounts in Domus. Confirm the receiving Home Assistant audience
before enabling the balance projection.

The [household attention sensor](../tasks/ha-attention.md) reads Overview's overdue
rule and Pantry's available stock in one snapshot. Its dedicated grant returns
only `overdue_tasks` and `low_stock_products`, in that order when both apply.
An empty successful read turns it off. A failed read marks it unavailable and
hides the reason attribute until a complete refresh succeeds.

## Services

All services validate household/instance scope. Mutations accept an idempotency key and relevant expected revision.
Common responses are bounded and versioned. Query services return a response; native services only advertise features
whose semantics are supported. No arbitrary SQL, Python, URL proxy, shell or raw backend passthrough is exposed.

| Proposed service | Purpose / important fields | Result |
|---|---|---|
| domus.query_tasks | filters, range, page_size, cursor | authorized occurrence summaries |
| domus.get_task | occurrence_id | definition snapshot, state, requirements, dependency-attention conditions and revision |
| domus.create_task | title and optional advanced policy | definition_id and occurrence_id |
| domus.update_task | definition_id or occurrence_id, expected_revision, explicit change | revised record; no historic rewrite |
| domus.assign_task | occurrence_id, assignee_ids | assignment revision and actual unchanged facts |
| domus.start_task | occurrence_id | state transition |
| domus.complete_task | occurrence_id, performer_ids, optional explicit material_lines with stable line IDs, actual quantities, units and storage targets | completion_id, verification/award status and per-line posted/pending-regularization material outcomes |
| domus.verify_task | completion_id, decision, reason | authorized verification result |
| domus.reopen_task | occurrence_id, reason | reopening and linked compensation status; completed dependents retain facts with review conditions |
| domus.skip_task | occurrence_id, reason | retained recurring exception |
| domus.reschedule_task | occurrence_id, explicit local date/instant | new planned window preserving original history |
| domus.pause_task_schedule | definition_id, paused | rule state without deleting existing work |
| domus.query_calendar | bounded range and filters | typed scheduled, due and completion entries |
| domus.query_inventory | product/location/low-stock filters, pagination | physical, reserved and available quantities |
| domus.record_stock_movement | product_id, location_id, amount, unit, movement_type, reason | immutable movement; corrections need privilege |
| domus.query_material_consumptions | completion_id or pending status, bounded filters and pagination | linked material intents, actual quantities and posted/pending outcomes |
| domus.resolve_material_consumption | intent_id, expected_revision, explicit settlement/correction/dismissal and reason | retained intent and validated movement when applicable; authorized, duplicate-safe resolution |
| domus.create_shopping_demand | list_id, product_id or free_text, quantity, unit, semantics | attributable demand_id |
| domus.query_shopping | list/status/source filters, pagination | consolidated lines with demand origins |
| domus.record_purchase | selected demands, purchased quantities, optional session/prices | purchase_id; no implied physical receipt |
| domus.receive_purchase | purchase_id, actual quantities and storage target | receipt_id and stock-posting status |
| domus.query_members | active/member filters | role-appropriate member summaries |
| domus.query_points | member/work-period/range/pagination | ledger entries, work-period totals, pending points, balance/reservations/spendable amount and scoped redemption funding/approval status with explicit timestamps |
| domus.query_automation_rules | rule/status filters, pagination | permission-filtered rule summaries and pinned revisions |
| domus.query_automation_runs | rule_id, state/range filters, pagination | bounded run and per-step outcomes |
| domus.preview_automation_rule | stored rule_id/revision and bounded sample input | pure explanation and proposed effects; no mutations |
| domus.trigger_automation_rule | rule_id, expected_revision, trigger identity and command key | durable run_id and admission result under the rule's grants |
| domus.set_automation_enabled | rule_id, enabled, expected_revision | authorized enable/disable; durable admission/step fence and settling-command status with retained effects |
| domus.get_operation | operation_id or own idempotency key | committed, pending, failed or unknown receipt |

These cover initial HA consumer needs. The complete UI may use additional domain API operations;
no future service is claimed implemented by its appearance here.

## Example command and response

Illustrative request to complete a known occurrence; performer selection is a business target,
not the caller's identity:

```json
{
  "instance_id": "example-edge-instance",
  "occurrence_id": "example-occurrence",
  "performer_ids": ["example-member"],
  "material_lines": [
    {
      "line_id": "example-material-line",
      "product_id": "example-product",
      "location_id": "example-location",
      "quantity": "1",
      "unit": "piece"
    }
  ],
  "expected_revision": 7,
  "idempotency_key": "example-completion-request"
}
```

Illustrative result:

```json
{
  "contract_version": 1,
  "status": "completed",
  "operation_id": "example-operation",
  "data": {
    "occurrence_id": "example-occurrence",
    "revision": 8,
    "completion_id": "example-completion",
    "verification_status": "pending",
    "points_status": "not_awarded",
    "material_results": [
      {
        "line_id": "example-material-line",
        "intent_id": "example-material-intent",
        "status": "pending_regularization",
        "reason_code": "insufficient_stock"
      }
    ]
  },
  "pending": ["verification", "material_regularization", "home_assistant_projection"]
}
```

The occurrence result says the work was recorded, not that verification or rewards completed.
Material quantities are explicit actual usage, reviewed in the same submission by default or recorded separately according to the task setting. Per-line outcomes include posted, not_used for explicit zero usage, and pending_regularization. A pending_regularization intent is not a posted movement or negative stock, and its affected recorded quantity carries a discrepancy indicator. Later restocking alone does not settle it; an authorized reviewed action resolves the retained intent. Invalid or unauthorized material fields fail admission before new effects. Reopening or rejecting task verification does not fabricate a physical material return. Native to-do operations that cannot express required performer/material review are rejected with a supported UI/service path.
Points results expose base task points, the snapshotted allocation policy/version and precision, individual shares and actual total; rounded or full-performer policies may intentionally change the total. Ordinary completion callers cannot override that household/task policy. Completion data keeps actual completed_at distinct from verified_at so approval delay cannot move relative recurrence anchors.
Awards are unique per completion cycle independently of policy version, with all performer shares committed together. Reopening can leave a negative point balance when awards were already spent; new redemption remains blocked until affordability recovers, and fulfilled rewards remain fulfilled.
Reopening a prerequisite does not reopen completed dependents or reverse their awards. Task results retain completed state and expose dependency_attention with the prerequisite reference. An approved unfulfilled reward lacking backing enters funding_hold with approval/reservation retained; delivery remains blocked while unfunded, and recovery of credit does not assert physical delivery. Explicit authorized resolution is audited and cannot bypass affordability.
Work-period reporting uses actual completed_at in the household zone. A Sunday completion approved Monday contributes to Sunday's week only after approval; credit becomes available at ledger posting. verified_at and posted_at retain their actual timestamps. Linked reversals correct the original earned-work period without concealing when the correction occurred. Period earnings, pending points and spendable balance are separate response fields.
Statuses: completed, pending, invalid, denied, conflict, unavailable.
A successful empty query is completed with an empty items array, never unavailable.
Errors include a stable safe code, retryable flag, retained-state description and operation reference when known.
Examples are not live IDs or secrets.

## Bounds and retry behavior

Proposed defaults: 50 records per page, maximum 200; maximum response payload 256 KiB;
maximum 366-day calendar range. Cross-field validation rejects contradictory date forms and units.
Never silently truncate a record; return a cursor, a supported-limit error or a bounded unavailable result.
The final exact limits require acceptance review.

An identical key/payload returns its stored result. Same key/different payload is conflict.
A transport timeout can leave outcome unknown; look up/replay the original key instead of using a new one.
Schemas reject unknown mutation fields. Mutating a stale revision never overwrites newer household work.

## Protected Tasks material interface

The implemented Ingress and standalone HTTP compositions accept optional material selections
on ordinary, fixed and relative task creation. Each selection carries only a server-owned
`reference_id` and exact `planned_quantity`; the server resolves its unit, precision and Pantry
source. The workspace's `can_link_materials` is a current discovery hint, requiring both catalog
read access and the existing linking authority. It does not replace mutation authorization.

Task detail exposes authoritative material outcomes and the current `materials.settle` action
hint. `POST /api/v1/tasks/occurrences/{occurrence}/materials/{intent}/settlement` uses the retained
intent revision, cycle and original command key. The UI supports deliberate pending settlement
and the first recording of a missing actual quantity with a reason. Its receipt describes the
material result; it does not invent a new occurrence revision, completion cycle or point award.
`GET /api/v1/tasks/requests/task.material.settle/{key}` recovers the exact original without another
POST and rechecks current authority. Scheduled creation originals retain the material-linking
authorization required by the original durable request, including after a definition changes
or compatible state is restored. The generated [standalone](household-api.openapi.json) and
[Ingress](native-household-api.openapi.json) contracts describe the actual routes and schemas.

## Family allocation

Ingress and standalone use the same protected Family routes. The current
session selects the household and member. `GET /api/v1/family` returns the
selected period, separate pending totals, up to four recent pending
allocations, and a cursor for posted movements. Posted and pending entries
include their retained allocation policy, revision, base, exact shares, and
total. A reversal links to the original posting and leaves its allocation
evidence intact.

`GET /api/v1/family/allocation` reads settings. An optional `definition_id`
selects a task override. `PUT /api/v1/family/allocation` uses current
`points.manage` authority, the expected revision, and an idempotency key.
A null policy clears a task override while retaining its revision. A missing
setting has expected revision zero. An uncertain change can be recovered at
`GET /api/v1/family/allocation/requests/{key}` by the original actor.

`POST /api/v1/family/allocation/preview` checks the task revision and actual
participants without writing a completion. It requires the same context and
CSRF protection as the task form. Only actors with `points.manage` may supply
manual amounts. The completion request can include the returned
`allocation_fingerprint` to reject changes to the reviewed allocation. The
server chooses and freezes the effective policy when it records the task cycle.
All point amounts use integer minor units.

## Family rewards

`GET /api/v1/family/rewards` returns the current member's reward catalog, own
requests, and bounded cursor. The verified context selects the member. The
request schema has no member selector. The Family report gives posted, reserved,
and available balances and distinguishes reward spending in the posting period
from points earned in the work period.

`POST /api/v1/family/rewards/commands` accepts closed configuration, offer,
request, approval, delivery, and cancellation shapes. Current `points.manage`
authority is required for configuration, offers, approval, and delivery.
Approval and delivery use a member-shared redemption code and return only the
record identifier, stage, and revision. Members request and cancel their own
redemptions. Prices and reservations are resolved by Domus.

A lost response is recoverable through
`GET /api/v1/family/rewards/requests/{action}/{key}` by the original actor
under current authority. Commands use the same context, CSRF, and idempotency
requirements on both deployment targets.

## Authorization and automation

A proven HA human context resolves the linked active member role. An automation or missing human context
uses only configured technical grants. A service field cannot assert that the caller is another person.
Administrator mapping defaults to all proven HA administrators and may instead select the verified setup administrator or an explicitly chosen HA user. Resolve that policy and current household-profile/member exceptions on the backend; an administrator-capable transport credential is still a technical principal, not a human mapping claim. Ordinary unlinked users and first-arriving browsers gain no privilege from timing. Revoked inherited grants and known suspensions cannot be revived by a cached context or receipt.
Domus remains an independent authorization boundary; consuming a service through MCP does not bypass it.
No gateway-client token or per-agent administration is implemented here.

HA can trigger maintenance and replenishment through these commands with stable trigger identity,
cooldown, correlation and loop suppression. Domain effects are deterministic and audited.
Household settings currently use the protected Ingress and standalone HTTP
contracts for manual runs. Configuration pins a saved rule revision and advances
its control revision. A run confirms both revisions and persists one result with
any ordinary task-creation receipt. The original request endpoint recovers the same
outcome under the invoking member's current grants. See the
[manual execution evidence](../evidence/automation-execution-qualification.md) for
the supported paths and exact behavior.

The in-app simple/default and optional advanced editors share one Domus engine. HA rule entrypoints delegate to that engine; its schema and run policy remain authoritative. External HA automations can still call ordinary typed Domus actions, with command receipts and backend permissions intact. No HA automation YAML or gateway code is rewritten.
Disablement stops new runs and later steps, lets an already-started atomic command finish and preserves its actual receipt/effects. A response distinguishes authoritative disabled state from results still settling. Durable control revisions fence old workers, queues and waits; restart/re-enable does not silently resume cancelled runs, and no automatic rollback is claimed.
Events such as domus_task_completed, domus_inventory_low and domus_operation_updated contain
bounded IDs/revisions and safe metadata, not full private records. Projection updates never retrigger
the same causal automation indefinitely.

## Contract verification

Disposable HA tests verify registration, selectors, response support, UID stability, context mapping,
unload/reconnect and both deployment targets. Native task operations route through the same policies.
The [native shopping list](../tasks/ha-shopping-list.md) uses a grant dedicated to the
installation, channel and shopping purpose. It publishes up to 1,000 outstanding
lines from a single household snapshot. Empty reads report zero. A denied,
malformed or oversize read makes the entity unavailable and clears its items.
Record purchases and receipts in Domus.
Local Chrome dogfooding verifies discoverability and real user flows without changing the gateway.
