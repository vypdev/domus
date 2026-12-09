# Run task automation sequences with durable waits

- Status: Draft
- Date: 2026-12-05
- Catalog capability ID: household-automation
- Last verified: not applicable to this prospective increment
- Owners: Domus household product and engineering maintainers
- Scope: Typed task, wait and Shopping request steps in the durable sequence engine
- Related issues/PRs: [Domus #164](https://github.com/vypdev/domus/issues/164) and [Domus #199](https://github.com/vypdev/domus/issues/199)
- Required review gates: product UX, architecture, testing, documentation, security/operations
- Open decisions blocking readiness: none identified in the adopted issue scope

## 1. Executive summary

A household can create a task, wait until a saved deadline, and create its follow-up automatically. An authorized member can preview the sequence, save an inactive revision, and explicitly enable and run it or schedule it daily. The run survives a browser close or service restart and shows the outcome of each step. Stopping a run preserves work already committed and prevents later effects.

## 2. Problem, current behavior, and evidence

At merged develop `039a12ab3701e67b84fc369ad284631ceb34ea86`, legacy Manual execution uses one pinned rule and one task-creation intent. The Daily worker admits durable single-effect runs and executes them with rule-owned authority. Grouped conditions, draft and control revisions, approved local timing, scheduling suppression and original results already exist.

The schema-41 Edge.118 fixture uses the exact wheel pinned by the merged develop tree. It preserves 38 original receipts and the legacy automation records. The installed worker preserved one admitted Daily effect and skipped missed unadmitted times on restart. An exact Edge.118 legacy client slice retains the three previous journal decoders and their request/replay semantics. These artifacts are the current migration and client inputs. Earlier Edge.112 and schema-37 cases remain historical compatibility evidence.

The local Edge.112 schema 40 compatibility capture preserved 14 original automation receipts from genuine schema 37 data. An old enabled Manual revision still executed with its later Daily draft present. In a disposable roundtrip, the legacy queued Daily original settled once and terminal replay left the receipts unchanged. The retained predecessor client uses three canonical 4,096-character journals. It recovered a known Draft original on one lookup and used the exact saved request when the old origin was absent. Its unsupported sequence probe retained the journal bytes and generated zero requests.

## 3. Actors, surfaces, and terminology

- The member with automation administration previews, edits and enables the rule within current permissions.
- An authorized member manually admits execution against a reviewed enabled revision.
- The scheduler admits a due Daily occurrence according to its approved policy. The worker advances both trigger types.
- The installation-scoped rule grant authorizes the worker's individual task effects. The initiating member remains attributable to the admission.

A definition is a saved immutable revision. The control identifies the enabled revision and stop boundary. A run pins the enabled definition and trigger identity. A step is one indexed task or wait within that run.

## 4. Goals, non-goals, and fixed invariants

| Requirement | Behavior |
|---|---|
| automation-task-sequences-R01 | Validate a versioned flat ordered plan with Manual and Daily triggers and an exact typed condition tree and step list. Preserve v1 and v2 definitions and fingerprints. |
| automation-task-sequences-R02 | Enforce the adopted node, depth, task, wait, execution and queue limits before accepting a definition or run. Preserve a correct saved definition after an invalid edit. |
| automation-task-sequences-R03 | Preview without effects. For a sequence, evaluate conditions once at its first execution checkpoint and persist the result. |
| automation-task-sequences-R04 | Admit each trigger once, pin its revision and binding, and preserve the original request, receipt and stable step identities through retry and restart. Preserve the existing future-only Daily policy. |
| automation-task-sequences-R05 | Bind deferred task effects to current narrow rule-owned authority and the correct installation, channel, household, rule and enabled grant. |
| automation-task-sequences-R06 | Record one absolute deadline on wait entry and continue once when eligible. Preserve serial execution per rule and bounded, fair progress. |
| automation-task-sequences-R07 | Call the owning task use case and durably retain the actual outcome. Resolve ambiguous commits by original keys before further effects. |
| automation-task-sequences-R08 | Serialize disable, revocation, replacement and cancellation with step admission. Preserve committed work and prevent re-enable from reviving stopped runs. |
| automation-task-sequences-R09 | Expose current status, retained effects, bounded step history and deliberate recovery with authorization and explicit unavailable states. |
| automation-task-sequences-R10 | Preserve exact legacy pending originals and use a separately versioned compatible protocol for larger plans, with one application owner for pending writes. |
| automation-task-sequences-R11 | Provide accessible simple authoring, review, controls and run history with the published components in both languages and deployment targets. |
| automation-task-sequences-R12 | Migrate and restore predecessor data and retain historic originals, cancellation and rollback safety. |
| automation-task-sequences-R13 | Verify supported coverage, both actual CPU images, the installed immutable Edge candidate, substantive review and the qualified destination. |
| automation-task-sequences-R14 | An authorized author selects an existing Pantry product and named Shopping list, provides an exact positive quantity in the saved base unit and reviews the immutable action with no preview effects. |
| automation-task-sequences-R15 | The current automation and Shopping request permissions are required to grant the operation. Worker admission checks the active rule scope, pinned plan, exact run and target. |
| automation-task-sequences-R16 | The Shopping request and advancement commit atomically with an attributable receipt. Ordinary Buying and Inventory behavior remain governed by their owning commands. |
| automation-task-sequences-R17 | Concurrent and repeated advancement recover one result. A distinct authorized run uses a distinct effect identity. A failed transaction cannot leave an effect or settled step. |
| automation-task-sequences-R18 | Serialize stopping and revoking with admission of the next Shopping effect. Retain committed work and require deliberate activation for later runs. |
| automation-task-sequences-R19 | Report an invalid target with retained prior effects and show links according to current Shopping and automation read permissions. |
| automation-task-sequences-R20 | Display automation origin, retain prior manual authorship and support the existing authorized purchase and clear flows for the resulting demand. |
| automation-task-sequences-R21 | Exercise both migration inputs, restoration and compatible rollback, installed Edge and both image architectures, languages and modes. Preserve required coverage, review and destination verification. |

Issue #164 introduced task creation and waits in one flat sequence. Issue #199 adds tracked product demand in a named Shopping list. Nested branches, repetition, parallel actions, other action kinds, advanced editing and broader native HA exposure remain separate M4 increments.

## 5. Current versus proposed product journey

| Stage | Current | Proposed |
|---|---|---|
| Build and preview | One task with optional conditions and a Manual or Daily trigger | An ordered list of task and wait steps with meaningful controls and a side-effect-free plan preview |
| Save and activate | Independent saved and enabled immutable revisions | The same lifecycle with an explicit summary of the prior work that stops if enabled authority changes |
| Run and wait | Single explicit or scheduled task operation | An admitted sequence whose next eligible step runs without the browser |
| Inspect and recover | One recorded run and optional linked task | A bounded ordered trace, known retained tasks, the pending deadline or stop reason, and a permitted next action |

Example journey: a Manual rule creates a maintenance task, waits two hours and creates a follow-up. The member closes the browser before the wait and reopens the run after the server restarts. The saved deadline and both task references remain observable.

## 6. Functional behavior and state model

- A new explicit rule version carries a flat nonempty step list, a Manual or Daily trigger and the existing all/any/not condition tree. A step is a valid task creation proposal, an integer wait or a tracked product request using the rules in the Shopping request action section. An all-wait sequence may finish with no task created.
- Saving a new draft leaves the enabled revision, current grant and admitted plans intact. Replacing the enabled revision explicitly retires its previous binding and stops its pending later work. Retain the old definition for history and original recovery.
- Manual admission uses a current authenticated request and explicit run authority. Daily admission pins its exact nominal identity and approved timing policy. Accept a request once under its original operation key or Daily trigger identity. Serialize admission and count unfinished work against both queue caps.
- The worker advances at most the earliest unfinished run per rule. It records the initial condition outcome once. A false condition is terminal no-action. Current scope and authorization still apply to every eligible new effect.
- A wait transition stores one absolute timestamp and its step identity atomically. Use a checked deadline calculation from the committed wait-entry time. When the current clock reaches the deadline, the step can advance once. A restart, retry or clock jump leaves the stored timestamp intact. Zero-duration waits consume a step and the worker's bounded tick budget.
- Run states include queued, running, waiting and terminal outcomes completed, no-action, denied, failed and cancelled. A terminal result with committed effects carries the corresponding partial-work summary and its original reason. Run reads retain step ordering, original receipts, actual task references and the deadline when waiting.
- An eligible retry first verifies the exact persisted operation and current authority. Confirmed receipts settle the corresponding step. A fully stopped run stays terminal. The engine does not undo earlier tasks as compensation.

## 7. User-facing configuration

| Field | Accepted contract |
|---|---|
| Trigger | Manual or Daily with reviewed local timing and existing policy adoption |
| Steps | Ordered task creation and wait steps, validated atomically as one definition |
| Plan size | At most 64 semantic nodes including exactly one trigger, each group and predicate, and each task or wait step |
| Depth and executable steps | Condition depth at most 8, at most 63 executable steps and at most 32 task creations |
| Wait | Whole seconds from 0 to 2,592,000 inclusive, with explicit editable units and a readable duration |
| Unfinished work | At most 100 per rule and 1,000 globally, including queued, running and waiting runs |
| Rule-owned task grant | Explicit enablement and revocation. Current automation-administration and task-creation permission are required to grant creation. |

Wrapper structures and scalars do not count as semantic nodes. Replays consume the already admitted work. The versioned transport and journal need a reviewed finite payload size that accommodates the full valid plan envelope. Legacy payload limits and parsers remain unchanged.

## 8. Clean Architecture design

The domain owns closed rule and step types, exact accounting, condition inputs, transition invariants and step identity. The application owns the initial preview, admission, per-rule ordering, one-time condition decision, transaction boundaries, original receipt reconciliation and current grant checks. Browser, scheduler and HA composition call the same application use cases.

The durable run record binds accepted definition revision, installation, channel, household, enabled/stop revision, rule grant, trigger identity, initial condition decision, cursor and terminal state. Indexed step records carry exact operation keys, deadline and outcome data. A step key derives from the admitted run and immutable step index, with command-purpose separation. Stable keys do not depend on clock readings or current labels.

Reuse the existing authorized task-creation application boundary and unit-of-work receipt, audit and outbox ownership. When the task write and cursor can share a transaction, commit them together. Any recoverable gap between a durable task result and cursor advancement must settle by original receipt lookup. The next step waits until that authoritative result is known.

SQLite owns constraints, bounded queue scans, atomic change and the adapter's migration. Compose the existing worker with one advancement policy for Manual and Daily sequence work. Each tick has a finite number of lookups and transitions. Transactions end before time waits. The old v1/v2 app and storage paths retain their existing preview and execution semantics.

## 9. UI/UX and content contract

Use the reviewed published component cohort for fields, buttons, dialogs, status and lists. The simple editor gives each row a textual step type, ordered position and labeled controls. Add, remove and move controls work with keyboard and touch, retain useful focus, and keep the label and current duration visible at 390 px.

Show the latest saved draft separately from the enabled revision. Show the actionable stop consequence before replacing or disabling the current binding. The initial preview describes the task effects, known wait durations and inputs used for its condition estimate. Later run views show the actual condition decision and deadline.

| State | English | Español |
|---|---|---|
| Waiting | Waiting until the saved deadline | En espera hasta la hora guardada |
| Cancelled with work | Stopped. The tasks already created are still available. | Se detuvo. Las tareas ya creadas siguen disponibles. |
| History unavailable | Could not load the run history. Retry. | No se pudo cargar el historial. Reintenta. |
| Confirm replacement | Enable this revision and stop pending work from the previous revision? | ¿Activar esta revisión y detener el trabajo pendiente de la anterior? |

Retain unsaved payloads after validation or a current revision conflict. Reopening an older original result keeps an unrelated later edit and the current selection. Recheck access after identity or permission changes and retire private facts when denied. Test English and Spanish, narrow touch, keyboard, light/dark and both Ingress and standalone.

## 10. Failure, recovery, and cleanup

If a write is uncertain, reveal the original-operation recovery action and use its stored key. A valid committed task is still committed when a following read fails. Show an honest unavailable state until the projection can reload. Preserve any exact original and its pending intent while that outcome is unknown.

An eligible retry rechecks the current control and grant. A known lost reply reads the saved original. If the original is authoritatively absent and the operation remains eligible, retry the same immutable input and key. A disabled or cancelled run retains its terminal decision. Stop collisions record which side won, and commit and display effects that settled before the stop. Cleanup targets only owned generated QA artifacts and preserves original evidence and rollback.

## 11. Security, permissions, and privacy

Saving, previewing, enabling, admitting Manual work, cancelling and reading run history each enforce the owning application permission and household scope. Granting creation requires the current permissions for administration and creation. A later departure by the activating member leaves the rule-owned binding in force until its own control or grant is revoked.

The runtime binds each effect to the exact installation, channel, household, rule, enabled revision and grant. Validate current task scope and capability before a new side effect. A stale enabled binding, cross-household request or revoked permission fails closed. Keep human provenance separate from technical authority. Journal recovery and response cursors must revalidate current scope and keep private facts out of unavailable or denied views.

## 12. Observability and operational UX

Record a bounded, paginated trace keyed by run and step, with admitted revision, condition outcome, deadline, completion time, terminal reason and safe operation references. Link permitted tasks through ordinary Domus routes. Use one durable fact per accepted transition and separate current read failure from a failed effect. Keep diagnostics free of credentials and routine duplicate notifications.

## 13. Compatibility, migration, rollout, and rollback

Keep v1/v2 stored definitions, fingerprints, receipt results and legacy journal bytes unchanged. Write sequence documents only through the explicit new version. Keep one owner for pending writes and arbitrate legacy and new journal state before accepting another write. A compatible new client recovers authentic legacy bytes, and unsupported records remain preserved and unavailable rather than becoming editable under an older decoder.

Use the actual predecessor schema at implementation time and the independent genuine schema 20 fixture. The qualified predecessor input is the reproducible Edge.118 schema 41 automation fixture. Retain the Edge.112 schema 40 and schema 37 fixtures as historical regression evidence. Requalify the predecessor if the base advances. Verify migration atomicity, interrupted reopen, supported restore, preservation of old results and cancellation, and incompatible-reader refusal before mutation. For rollback use the compatible prior image and its matching database snapshot.

## 14. Testing strategy and numeric budget

Minimum: 36 distinct behavioral cases. Language, theme, deployment mode and CPU repeats do not add to the count.

| Area | Minimum distinct cases | Behaviors/risks covered |
|---|---:|---|
| Domain and policy | 6 | Strict versions, exact limits, existing conditions and side-effect-free preview |
| Admission and advancement | 8 | Duplicate runs, version pinning, original timing, serial queues, wait and retry fairness |
| Durability and recovery | 7 | Crash windows, task effects, restart, restoration and compatible rollback |
| Authorization and stopping | 5 | Rule grants, scope, disable, replacement and cancellation races |
| Contracts and client ownership | 4 | Bounded APIs, old and new packets, replay and privacy |
| Household UX | 3 | Authoring and focus, activation, honest run recovery |
| Delivery and installed acceptance | 3 | Full coverage, both architectures/compositions and installed Edge |
| Total | 36 | Distinct behavioral risks |

## 15. Documentation and discoverability

Register this companion under the existing household automation catalog owner. Update the household guide for simple authoring, run history, permission and stopping. Document installation operation, compatibility and recovery in the operations guide. Publish both generated protected API contracts when transport work lands. Record case-to-assertion evidence in the planned task-sequence qualification artifacts.

## 16. Acceptance scenarios

| Case ID | Area | Requirements | Scenario |
|---|---|---|---|
| automation-task-sequences-C01 | Domain | R01 | Roundtrip supported versioned Manual and Daily plans. Reject unknown versions, action types, extra executable fields and malformed definitions while preserving saved content. |
| automation-task-sequences-C02 | Domain | R02 | Exercise exact and excess node/depth limits including group, predicate and zero-duration step accounting. |
| automation-task-sequences-C03 | Domain | R02 | Exercise 0 and 2,592,000 seconds and reject negative, fractional or larger waits, and the 33rd task or excess executable budget. |
| automation-task-sequences-C04 | Domain | R02, R10 | Encode titles and conditions at allowed Unicode and byte limits through the new protocol. Reject oversize and malformed canonical input without truncation. |
| automation-task-sequences-C05 | Domain | R01, R03 | Preview grouped conditions and ordered waits with unchanged task, receipt, audit, outbox and run stores. |
| automation-task-sequences-C06 | Domain | R03, R09 | A false condition yields no-action at the first checkpoint; later inventory changes cannot rerun that decision. |
| automation-task-sequences-C07 | Admission | R04 | Concurrent same Manual request and replay admit one run. A changed intent under the same key conflicts. |
| automation-task-sequences-C08 | Admission | R04 | Duplicate and concurrent Daily admission retain one nominal trigger, approved time policy and run. |
| automation-task-sequences-C09 | Admission | R04 | Startup skips never-admitted offline Daily times. Adopt a changed timing policy deliberately for future Daily admissions. |
| automation-task-sequences-C10 | Admission | R04, R08 | A later saved draft leaves the enabled plan, pending draft input and admitted definition intact. |
| automation-task-sequences-C11 | Admission | R02, R06 | Race admissions at exactly 100 unfinished runs per rule and 1,000 globally. Waiting counts and a terminal slot is reusable. |
| automation-task-sequences-C12 | Advancement | R06 | A later same-rule run cannot pass an unfinished wait. Independent rules retain bounded advancement. |
| automation-task-sequences-C13 | Advancement | R06 | Enter a wait once and exercise tick repetition, forward and backward clock movement, deadline overflow and zero-duration fairness. |
| automation-task-sequences-C14 | Advancement | R03, R06 | Change inventory after the first task and during a wait. The next task rechecks its authority without reevaluating initial conditions. |
| automation-task-sequences-C15 | Durability | R07 | Start equivalent worker transitions concurrently. One task, receipt and matching audit/outbox fact exist. |
| automation-task-sequences-C16 | Durability | R04, R07 | Crash after commit before cursor or reply. Recover the exact task original and advance once. |
| automation-task-sequences-C17 | Durability | R06 | Restart before and after a wait deadline with a closed browser. Preserve deadline and resume eligibility once. |
| automation-task-sequences-C18 | Durability | R07, R09 | Preserve a committed task and its known result when the following fetch fails. Show bounded recovery and the actual retained effect. |
| automation-task-sequences-C19 | Durability | R12 | Migrate the genuine immediately preceding data and schema 20 independently, preserving v1/v2 records and exact legacy originals across restart. |
| automation-task-sequences-C20 | Durability | R08, R12 | Activate a real snapshot containing waits, committed effects and stop receipts. Preserve authoritative historical results and current references. |
| automation-task-sequences-C21 | Durability | R12 | Reject an incompatible reader before mutation. Exercise rollback with the compatible previous artifact/database pair and a faulted migration. |
| automation-task-sequences-C22 | Authority | R05 | Grant task creation only with current automation and task-creation authority. Retain the rule-owned grant when the activating member leaves. |
| automation-task-sequences-C23 | Authority | R05, R07 | Reject stale or foreign installation, channel, household, grant or target at effect admission. Do not impersonate a human. |
| automation-task-sequences-C24 | Authority | R08 | Race disable or revocation and a new effect. Verify the winner, terminal stop reason and any already-settled receipt. |
| automation-task-sequences-C25 | Authority | R08 | Replace an enabled revision and re-enable deliberately. Retire queued or waiting work and admit only future new work. |
| automation-task-sequences-C26 | Authority | R08, R09 | Cancel against a competing worker or retry. Keep earlier task references and deny revival through a stale or fresh request. |
| automation-task-sequences-C27 | Contract | R09 | Validate protected paginated history, safe status and current-authorization denial in both protected compositions. |
| automation-task-sequences-C28 | Contract | R01, R10 | Reopen and replay authentic prior Draft, Manual and Daily commands with unchanged keys and historical result semantics. |
| automation-task-sequences-C29 | Contract | R07, R10 | Under lost replies, recover a new versioned original with its pinned scope and exact bytes. Keep one pending owner across views. |
| automation-task-sequences-C30 | Contract | R10 | Keep unsupported pending bytes safely unavailable to the previous client and protect reads and retries after a scope or identity change. |
| automation-task-sequences-C31 | UX | R11 | Author, add, remove and reorder typed steps in keyboard and 390 px touch flows in English and Spanish with useful focus and exact units. |
| automation-task-sequences-C32 | UX | R08, R11 | Review the saved and enabled revision and explicit stop consequence. Inspect waiting time, partial outcome and available next action in both themes. |
| automation-task-sequences-C33 | UX | R09, R10, R11 | Preserve later edits and current selection when an earlier lost reply or historical original resolves. Retain invalid input on a conflict. |
| automation-task-sequences-C34 | Delivery | R13 | Pass full source, architecture, global and per-authored-file coverage, contracts and catalog/link verification with case traceability. |
| automation-task-sequences-C35 | Delivery | R07, R11, R13 | Exercise actual amd64 and ARM64 images and both compositions with English and Spanish browsing, an original-key recovery and a resumed wait. |
| automation-task-sequences-C36 | Delivery | R12, R13 | Accept the exact installed Edge candidate in Home Assistant and the standalone composition, verify review, qualified develop destination and owned QA cleanup. |
| automation-task-sequences-C37 | Typed action and preview | automation-task-sequences-R14 | Author, preview and enable a tracked Pantry product request with an eligible named list and exact quantity in the saved base unit. Retain all three fields through recoverable input and access errors in English and Spanish. |
| automation-task-sequences-C38 | Effect authority | automation-task-sequences-R15 | Require current automation and Shopping request permissions to grant the effect. A queued step uses only the household rule's live grant and the pinned product, list and amount. A stale grant or mismatched scope cannot write. |
| automation-task-sequences-C39 | Durable demand | automation-task-sequences-R16 | After a durable wait and restart, create one request in the intended list and retain explicit rule, revision, run, step and operation attribution. The purchase and stock ledgers retain their prior facts. |
| automation-task-sequences-C40 | Original-operation recovery | automation-task-sequences-R17 | Concurrent advancement and original-operation recovery produce one request and receipt. A distinct authorized run can create another request. A failed storage transaction leaves neither an effect nor a settled step. |
| automation-task-sequences-C41 | Stop and revoke | automation-task-sequences-R18 | Revocation or stop prevents the next effect when it wins serialization. A committed request remains visible. Re-enablement allows a future run with explicit approval. |
| automation-task-sequences-C42 | Outcome and navigation | automation-task-sequences-R19 | Missing or invalid product or destination yields a visible terminal reason with any earlier settled steps retained. Current Shopping permissions govern links from run history. |
| automation-task-sequences-C43 | Shopping lifecycle | automation-task-sequences-R20 | A household member can purchase or clear automation demand using existing checks. Manual requests keep member attribution and continue through the existing controls. |
| automation-task-sequences-C44 | Qualification | automation-task-sequences-R21 | Upgrade from the previous schema and schema 20, restore both pre-effect and committed snapshots and exercise the compatible rollback path. Verify the pinned Edge image in both modes, languages and architectures with all required coverage and review gates. |

## 17. Requirements traceability

| Requirement | Cases | Implementation and evidence |
|---|---|---|
| R01 | automation-task-sequences-C01, automation-task-sequences-C05, automation-task-sequences-C28 | Rule model, protected codecs and historical command fixtures |
| R02 | automation-task-sequences-C02, automation-task-sequences-C03, automation-task-sequences-C04, automation-task-sequences-C11 | Domain budgets and serialized bounded admission |
| R03 | automation-task-sequences-C05, automation-task-sequences-C06, automation-task-sequences-C14 | Shared preview and persisted condition checkpoint |
| R04 | automation-task-sequences-C07, automation-task-sequences-C08, automation-task-sequences-C09, automation-task-sequences-C10, automation-task-sequences-C16 | Manual/Daily admission, revision, timing and original recovery |
| R05 | automation-task-sequences-C22, automation-task-sequences-C23 | Scoped control and current effect authority |
| R06 | automation-task-sequences-C11, automation-task-sequences-C12, automation-task-sequences-C13, automation-task-sequences-C14, automation-task-sequences-C17 | Run and wait persistence and worker scheduler |
| R07 | automation-task-sequences-C15, automation-task-sequences-C16, automation-task-sequences-C18, automation-task-sequences-C23, automation-task-sequences-C29, automation-task-sequences-C35 | Owning task use case, transactional result and recovery |
| R08 | automation-task-sequences-C10, automation-task-sequences-C20, automation-task-sequences-C24, automation-task-sequences-C25, automation-task-sequences-C26, automation-task-sequences-C32 | Enabled binding, cancellation and stop transaction |
| R09 | automation-task-sequences-C06, automation-task-sequences-C18, automation-task-sequences-C26, automation-task-sequences-C27, automation-task-sequences-C33 | Run and step history, permission and original-result affordance |
| R10 | automation-task-sequences-C04, automation-task-sequences-C28, automation-task-sequences-C29, automation-task-sequences-C30, automation-task-sequences-C33 | Versioned journal/transport, historical compatibility and draft retention |
| R11 | automation-task-sequences-C31, automation-task-sequences-C32, automation-task-sequences-C33, automation-task-sequences-C35 | Member guide, published controls and bilingual real journeys |
| R12 | automation-task-sequences-C19, automation-task-sequences-C20, automation-task-sequences-C21, automation-task-sequences-C36 | Migration, activated restore, rollback and operations evidence |
| R13 | automation-task-sequences-C34, automation-task-sequences-C35, automation-task-sequences-C36 | Original CI artifacts, compiled images, installed acceptance and destination |
| automation-task-sequences-R14 | automation-task-sequences-C37 | Shopping request sequence verification |
| automation-task-sequences-R15 | automation-task-sequences-C38 | Shopping request sequence verification |
| automation-task-sequences-R16 | automation-task-sequences-C39 | Shopping request sequence verification |
| automation-task-sequences-R17 | automation-task-sequences-C40 | Shopping request sequence verification |
| automation-task-sequences-R18 | automation-task-sequences-C41 | Shopping request sequence verification |
| automation-task-sequences-R19 | automation-task-sequences-C42 | Shopping request sequence verification |
| automation-task-sequences-R20 | automation-task-sequences-C43 | Shopping request sequence verification |
| automation-task-sequences-R21 | automation-task-sequences-C44 | Shopping request sequence verification |

Case references use their immutable, fully qualified identifiers from this companion. Map each executed case to source assertions or installed evidence in the qualification record.

## 18. Implementation sequence

1. Establish versioned domain validation, typed transport and distinct legacy compatibility cases.
2. Extend the existing application engine and SQLite adapter with exact run, step, grant and deadline ownership and genuine migration.
3. Compose both triggers into bounded shared advancement, transactional task effects, explicit stop and recoverable history.
4. Wire versioned browser ownership and published components. Exercise the full bilingual author, enable, wait, inspect and recovery journey.
5. Qualify source, actual images, installed Edge and review on one exact candidate. Merge normally and confirm the exact destination and issue closure.

## 19. Definition of Done

Verify canonical structure, fresh case definitions and reciprocal catalog ownership. Run local document link checks with `uv run --no-dev domus-check docs`. Keep application and authored-file coverage at 100 percent, exercise concurrency and failures with authoritative results, and qualify the immutable Edge candidate in both compositions and languages. Substantive review, full product CI, exact destination CI and Branch Sync must pass for their applicable reviewed and merged revisions. Preserve required installation rollback and remove owned temporary test state.

## Shopping request action from an automation sequence

Domus #199 extends the existing flat sequence engine and supported triggers. The owning contract uses the command lifecycle in this specification and the existing [Shopping management](./shopping-management.md) and [named lists](./shopping-named-lists.md) specifications. The base is the validated merge of [Domus #198](https://github.com/vypdev/domus/pull/198). [CI attempt 2](https://github.com/vypdev/domus/actions/runs/48038262011/attempts/2) and [Branch Sync](https://github.com/vypdev/domus/actions/runs/48038262269) passed for that exact commit.

### Authoring and authorization

- Add a typed shopping request action to the sequence domain and its canonical transport. The product and named list remain household-scoped references. General can be selected explicitly. The exact stored base unit and positive quantity are part of the review and pinned effect. Keep existing task and wait documents byte-compatible.
- Preview reads the product and list using existing Shopping access and reports any missing target before enablement. The editor uses published fields and buttons, the same authorized product/list options as Shopping and a localized quantity field. Choosing a different product updates its unit. Recover a failed read without discarding the entered plan.
- Enabling a revision checks the automation permission and the existing `shopping.request` permission. A mixed revision additionally checks the permission for every other effect. Persist the grant scope with the approved revision and bind execution to the household rule. The effect transaction verifies the current activation, pinned plan, exact run and step, live grant and the target product and list.
- Preserve the existing controls for Manual, Daily and task-approval triggers. A Manual submission recovers through the existing original-operation UI with the current authorization and no repeated effects.

### Demand and history

- Extend the existing tracked Shopping extra model with an explicit automation origin. Keep the creator relation for manual extras and a disjoint origin for automatic extras. The latter records rule, revision, run and step, with its operation linked through the standard receipt. No human creator is substituted for the rule.
- Keep the existing Shopping availability, quantity rules and purchase/clear paths. Reuse the tracked-request mutation for worker and human calls within the same unit of work. The worker commits the extra, canonical receipt, audit/outbox fact and advancement together. Operation identity is scoped to the rule and exact run/step. A duplicate delivery recovers the committed step. A subsequent run has its own effect identity.
- Project automated requests alongside other extra demand. Preserve the existing wire representation for member attribution. A distinct attribution form shows that the request comes from automation. Current Shopping and automation read permissions govern links between the Shopping source and the actual run result. A list rename preserves the original destination identity.
- Keep task and wait results compatible. A Shopping result identifies its actual operation, request and destination. The historical verifier checks the run/step and request provenance against the committed receipt. A failure or revocation retains earlier work and prevents unauthorized later writes.

### Compatibility and verification

- Preserve existing Shopping records, quantities, list ownership and historic run documents. If the schema changes, verify the strict new constraints, upgrade from actual schema 43 and independent schema 20, and activate checkpoints before and after the committed effect. Verify the preceding Edge image against its compatible checkpoint for rollback.
- Scope tests to the owning command, end-to-end effects, revision control, manual coexistence, recovery through restart/restore and input retention. Verify the installed Edge candidate in Ingress and standalone, both languages, mobile touch and desktop keyboard. Retain the full amd64/ARM64 image evidence and coverage including authored files.

## 20. References and decisions

- Existing [automation owner](./household-automation.md) and [scheduled execution companion](./automation-scheduled-execution.md).
- [Single-engine decision](../docs/adr/0005-one-automation-engine.md) and [roadmap](../docs/roadmap.md).
- [Adopted finite limits](https://github.com/vypdev/domus/issues/164#issuecomment-7085587756) and [previous-runtime issue context](https://github.com/vypdev/domus/issues/164).
- [Merged-base CI](https://github.com/vypdev/domus/actions/runs/47538080916) and [Branch Sync](https://github.com/vypdev/domus/actions/runs/47538080908).
