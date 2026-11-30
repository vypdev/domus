# Edit recurring task template content for later generated work

- Status: Ready for implementation; implementation acceptance pending
- Date: 2026-11-29
- Catalog capability ID: household-tasks
- Owners: Domus maintainer; engineering, UX and security reviewers
- Scope: Edit current recurring-template title, description and priority without rewriting materialized work.
- Related issues/PRs: https://github.com/vypdev/domus/issues/154
- Required review gates: product UX, architecture, testing, documentation, security/operations
- Open decisions blocking readiness: None. Existing task text/priority and permission contracts are preserved.

This prospective companion extends [the Tasks owner](./household-tasks.md),
including household-tasks-R1/C02. Its ten requirements and 32 distinct cases
preserve the issue-proposed inventory; they do not reconstruct any unpublished
native candidate. Prior owner requirements, cases and contributions remain intact.

## 1. Executive summary

A current task manager can edit the title, description and priority of a current fixed or relative recurring template from Tasks. Only subsequently generated work captures the new definition revision; all already materialized work, including future-dated occurrences, retains its snapshot.

Open selected task > read current recurring template and authority > edit three fields > save one revisioned definition request > show the saved template and explain that existing work is unchanged.

The maintainer authorized this recovery from the accepted develop commit before implementation. Specification publication is distinct from implementation, runtime and deployment acceptance.

## 2. Problem, current behavior, and evidence

The current server provides TaskQueries.definition under tasks.read and TaskCommands.update_definition under tasks.manage. The frontend currently models creation and occurrence/category commands, not a definition editor or definition receipt.

TaskController.accepted and receiptFacts currently assume an occurrence target for ordinary task mutations. Reusing that assumption would misidentify a definition result and break original recovery.

TaskDefinition.revise creates a new definition revision; TaskOccurrence.definition_snapshot is separately retained. RecurrenceRepository can read current schedule identity without guessing from old occurrence content.

Evidence: the accepted issue #154 inventory, [TaskQueries](../backend/src/domus/application/task_queries.py), [TaskCommands](../backend/src/domus/application/task_commands.py), [TaskDefinition](../backend/src/domus/domain/tasks.py), [Tasks controller](../frontend/src/application/task-controller.ts) and [durable journal](../frontend/src/adapters/task-journal.ts), together with household-tasks-R1/C02. Retrospective classification is not applicable to this prospective change.

## 3. Actors, surfaces, and terminology

Task reader: inspect current Tasks and existing occurrence snapshots under tasks.read. Task manager: change current recurring template content under tasks.manage. The rule of future generation belongs to the durable definition and recurrence worker, not to the browser.

Template means current task definition associated with a non-retired fixed or relative schedule. Materialized work means an already created occurrence, regardless of its scheduled date. Saving a template is distinct from editing an occurrence.

Surfaces: selected task detail, current-template panel, original-request recovery, user guide and contributor/API documentation. Native Ingress and standalone share the same product contract.

## 4. Goals, non-goals, and fixed invariants

The following ten requirements are normative for this companion only. Existing Tasks owner requirements and cases remain additional obligations.

Expose only title, description and priority. Do not change timing, recurrence/schedule identity, missed-work policy, awards, materials, state, tags, category or existing occurrence snapshots.

Existing definition read authority, write/original authority, archived-definition conflicts, maximum-revision validation ordering and task_unchanged behavior remain intact. No silent normalization or new no-op policy.

Captured archived category, task overrides and materials remain exactly retained by omitting their update selectors. A content-only update never gains a create/configure/material-link requirement.

### Normative requirements

| Requirement ID | Requirement |
|---|---|
| recurring-template-editor-154-R01 | Read the current scoped definition/revision and truthful non-retired fixed/relative eligibility; opening from old work cannot use its stale snapshot as current template content. |
| recurring-template-editor-154-R02 | Apply title, description and priority only to genuinely later-generated work; preserve every already materialized snapshot, closed cycle, consumption, award and stable identity. |
| recurring-template-editor-154-R03 | Preserve exact tags, state, captured archived category, overrides, materials and schedule data; omit unchanged category/override/material fields from the content-only PUT. |
| recurring-template-editor-154-R04 | Preserve exact existing content validation, supported priorities, no silent normalization, unchanged Save, `task_unchanged`, archived conflicts and maximum-revision validation order. |
| recurring-template-editor-154-R05 | Use a typed definition PUT/result/original contract, exact definition ID/revision and current authority; never use occurrence routing or revision decoding for a template update. |
| recurring-template-editor-154-R06 | Persist the original frozen key/revision/body before sending. A lost reply offers explicit original lookup without automatic resend; committed success survives later read failure and interruption. |
| recurring-template-editor-154-R07 | Explicit conflict review refreshes current revision/hidden values while retaining only the three exposed drafts; late outcomes cannot overwrite or clear a later draft. |
| recurring-template-editor-154-R08 | Retain ordinary `tasks.read` definition reads and independent `tasks.manage` update/original authority. Manage-only content edits do not require create/configure/material-link grants. Denial retires the corresponding editable/private facts without inventing a denial of separately authorized reads. |
| recurring-template-editor-154-R09 | Provide clear prospective-scope wording and primary save/recovery actions in English and Spanish; retain recoverable input, visible focus, keyboard/390 px touch, both themes and inert hostile text. |
| recurring-template-editor-154-R10 | Preserve authentic frozen Edge.57 fixture bytes, exact published ha-ui consumption, Clean Architecture and all existing full coverage/image/composition gates; maintain executable traceability and honest immutable installed-candidate evidence and documentation. |

## 5. Current versus proposed product journey

Current: open an occurrence > see its captured instructions > no current recurring-template editor. Proposed: open task detail > fetch one authoritative current-template projection for its definition > offer Edit recurring template only when the selected current definition and recurrence are eligible.

Clean draft > changed draft > frozen original request > committed save > refreshed current template. On conflict: retain draft > review current values/revision > explicit new deliberate save. On uncertain outcome: check original > resolve committed/historical/missing > offer only currently justified next action.

Textual equivalent for the future diagram: selected task -> authoritative current template -> deliberate edit -> durable definition receipt -> later generation; materialized snapshots remain on a separate unchanged branch.

```mermaid
flowchart LR
    A[Selected existing task] --> B[Read current recurring template]
    B --> C[Deliberate content edit]
    C --> D[Durable definition revision]
    D --> E[Later ordinary generation]
    A --> F[Existing materialized snapshot remains unchanged]
```

## 6. Functional behavior and state model

Idle/closed: no template facts. Loading: preserve only same-scope entered draft while obtaining current facts. Ready unchanged: Save disabled. Ready changed: Save available only with current read/write proof and a genuinely changed exposed draft.

Saving: freeze exact revision, payload, request key and installation/household/member binding before one PUT. A later edit is independent and cannot be cleared by an old receipt or read.

Conflict: read current definition and hidden values, retain exposed draft, show explicit Review current values and keep Save disabled until review. Unavailable reads: retain draft and provide one genuine retry that first recovers prerequisite Tasks/current authority if needed.

Uncertain: preserve original request through reload and use explicit original GET. Missing original does not authorize resend without current manage/eligibility facts. Duplicate/replayed original returns its existing result without another effect.

Committed then read failure: retain completed fact and a read-only recovery action. Detailed private results retire on rejected scope; a newly committed generic confirmation may survive only without private fields where current policy permits it. Historical receipts remain historical and never imply or recreate a current effect.

Management denied: remove editable proof while preserving independently authorized task reads. Authentication/installation/household rejection: retire corresponding template facts, drafts and detailed original outcomes. Late work from a retired generation cannot republish them.

## 7. User-facing configuration

Title: current exact value by default, required nonblank, at most 160 Unicode code points. Description: current exact value by default, optional, at most 4,000 code points. Priority: current low/normal/high/urgent value by default. Preserve existing TaskContent admission including accepted HT/LF/CR in description; do not import product-metadata C1/LS/PS policy.

A title-only edit sends the exact untouched stored description, including CRLF; a textarea normalized display is not itself a deliberate description change. Field intent/dirtiness must distinguish an untouched original from a deliberate replacement.

Recommended example: correct title and retain the original description, priority and every hidden definition field. Alternative: deliberately replace the description and choose High for later generated work. Snapshot retention, authorization, idempotency and explicit conflict/original review are not configurable.

## 8. Clean Architecture design

Domain owns TaskContent, exact equality, definition revisions and immutable occurrence snapshots. Application owns current scoped projection, eligible recurrence, authority and definition mutation/original recovery. Existing semantic recurrence/task repositories supply current identities; infrastructure alone reads SQLite.

The selected representation is GET /tasks/definitions/{definition_id}/template under current tasks.read. In one application read transaction it returns the current definition, whether its definition is associated with a non-retired schedule, and an independent current tasks.manage affordance. Load it once for the selected task, never per list row. The existing definition GET, occurrence DTO and recurrence-review action enum remain unchanged. The UI only offers the recurring editor after current eligibility is established; an old occurrence snapshot is not authority.

A dedicated typed definition-update command uses the existing PUT /tasks/definitions/{definition_id} and GET /tasks/requests/task.definition.update/{key}. Decode its definition result separately from occurrence receipts. The new projection cannot grant write authority: the existing writer rechecks current tasks.manage and revision in its transaction. A missing or retired recurrence removes the editor affordance; it does not redefine the existing general definition PUT contract.

Frontend pure types construct exact definition intents. HTTP adapters map protected wire data and errors without granting authority. The existing Tasks application owner coordinates a typed definition target/result/original record; presentation renders state and dispatches intent, with no duplicate network or recovery orchestrator.

Extend the durable task journal with an explicit definition-target variant and truthful definition receipt. Preserve authentic Edge.57 packet bytes; unknown future pending records fail closed and are not silently discarded. Enforce backend/frontend dependency policy, strict wire contracts, source coverage and specification validation.


### Responsibilities and executable boundaries

| Boundary | Responsibility | Forbidden dependency |
|---|---|---|
| Domain | Literal content, typed definition intent, exact equality and revision | HTTP, storage, DOM or provider state |
| Application | Selected current facts, scope, frozen original request, deliberate recovery | Direct SQLite or rendering policy |
| Adapters | Bounded strict wire decoding and existing journal persistence | Manufacturing authority or retrying mutations |
| Infrastructure | Existing transaction/repository implementation | Browser draft state |
| Presentation | ha-ui fields, localized states, intent and focus | Network calls or duplicate write/recovery orchestration |

```mermaid
flowchart LR
    V[Tasks presentation] --> A[Existing Tasks application owner]
    A --> D[Pure definition intent and draft policy]
    A --> P[Task server and journal ports]
    H[Protected HTTP adapter] --> P
    E[Task entrypoint] --> Q[Task queries and commands]
    Q --> R[Existing semantic repositories and transaction]
```

Text equivalent: presentation dispatches intent to the existing Tasks owner;
pure policy prepares data, ports provide protected reads and durable originals,
and the backend transaction remains the mutation authority. Existing Python
import contracts, frontend dependency/strict-type checks, published schemas,
100% global/per-file coverage and the case inventory below enforce these boundaries.

The checked-in specification README names older pnpm specification commands that
are absent from the current package manifest. Do not claim those commands passed.
Use the current `uv run --no-dev domus-check docs`, reciprocal inventory audit and
complete repository CI; keep the generated affected catalog view synchronized.

## 9. UI/UX and content contract

One primary action: Save template / Guardar plantilla, disabled for exact equality. Explain before saving: Changes apply to work generated later. Existing tasks keep their current instructions. / Los cambios se aplican al trabajo que se genere después. Las tareas existentes conservan sus instrucciones.

Loading: Reading the current template... / Leyendo la plantilla actual... . Read failure: Current template could not load. Refresh template. Your draft is retained. / No se pudo cargar la plantilla actual. Actualizar plantilla. Conservamos el borrador.

Conflict: This template changed. Review current values before saving. Your draft is retained. / La plantilla ha cambiado. Revisa los valores actuales antes de guardar. Conservamos el borrador.

Uncertain: The reply was interrupted. Check the original save before trying another change. / Se interrumpió la respuesta. Comprueba el guardado original antes de realizar otro cambio.

Partial success: Template saved. Current tasks could not refresh. Refresh tasks without saving again. / Plantilla guardada. No se pudieron actualizar las tareas actuales. Actualiza las tareas sin volver a guardar.

Complete: Template saved for later generated work. Existing tasks are unchanged. / Plantilla guardada para el trabajo que se genere después. Las tareas existentes se conservan.

Use exact published ha-ui 0.1.0-next.5 fields/textarea/select/buttons. English fallback and Spanish must be keyboard complete and readable at 390px with synthesized touch activation and both themes. Invalid input focuses its field; outcome/recovery focus never overrides later typing/navigation. Render markup/mentions/controls as inert text; no code/URLs from user fields execute.

The product does not introduce GitHub comments/labels/notifications. Engineering delivery uses one linked PR and existing check/review surfaces, with truthful concise updates and technical evidence collapsed.


### Representative primary view

```text
Recurring template — Clean kitchen
Changes apply to work generated later.
Existing tasks keep their current instructions.

Title        [Clean kitchen                         ]
Description  [Wipe counters and put dishes away.     ]
Priority     [Normal                                ]

[Save template]  [Cancel]
```

The Spanish view uses “Plantilla recurrente”, “Título”, “Descripción”,
“Prioridad”, “Guardar plantilla” and “Cancelar”, with the same facts and actions.

| State | First visible meaning | Primary action | Retained facts/input |
|---|---|---|---|
| Pending read | Reading the current template for Clean kitchen | No action until the read completes | Same-scope draft only; no invented current revision |
| Changed, action required | The new title will apply to later generated work | Save template | All three entered values and current hidden fields |
| Conflict before effect | This template changed; review current values | Review current values | Entered fields; no silent revision replacement |
| Saved, refresh unavailable | Template saved; current tasks could not refresh | Refresh template without saving again | Completed fact and safe same-scope input |
| Complete | Template saved for later generated work; existing tasks are unchanged | Close template | Exact persisted values; unchanged Save disabled |

## 10. Failure, recovery, and cleanup

Before-effect validation/no-op/archive/revision/authority rejection creates no successful revision and retains safe recoverable input. A failed current read never grants a write from an old occurrence snapshot.

After-effect failure is a saved fact plus a failed refresh, not a failed save. Retry controls must perform their labeled read even when its prerequisite Tasks report is unavailable. No callback, reopening or explicit refresh automatically resends the mutation.

Original-key/body mismatch, changed identity or unavailable durable journal blocks mutation and explains recovery. Clear only corresponding private ownership state on denied scope; keep independently authorized public/read-only work truthful.

Cancel closes an unsent draft without mutation. A sent uncertain request cannot be cancelled by forgetting it. Native QA cleanup names the synthetic installation/data/source and obtains any required action-time confirmation; local generated artifacts follow standing owned-iteration cleanup.

## 11. Security, permissions, and privacy

Current tasks.read for current definition/projection; independent current tasks.manage for update and original receipt. No tasks.create/tasks.configure/material-link permission solely to preserve hidden values.

Bind reads, journals, commands and receipts to current installation/channel/subject/household/member. Validate identifiers, exact revision and typed wire envelopes; malformed or mismatched outcomes do not manufacture success.

Untrusted content remains plain text. Do not expose private template/current receipt details after scope rejection, log user descriptions or credentials, change HA security, or allow arbitrary providers/processes. Existing command transaction/audit owner remains authoritative.

## 12. Observability and operational UX

Expose loading, changed/unchanged, saved, conflict, uncertainty, missing-original and current read recovery as distinct visible states. Use existing operation identity only under current authority; technical details remain secondary.

Existing audit/outbox/receipt identities prove one accepted definition revision. Tests count exact requests/effects, distinguish historical results and retain original failures honestly. No new polling service, telemetry feed or notification stream is required.

Availability/authentication waits in real HomeAssistant acceptance are not product/Copilot defects without evidence. CI/review/installed/runtime/destination observations remain separate.

## 13. Compatibility, migration, rollout, and rollback

Prefer no SQLite schema change: current definitions/revisions/receipts already support the mutation. If implementation requires one, revise this draft and qualify prior-version and genuine schema-20 migration/rollback before adoption; do not silently add it.

Preserve all existing task/category/occurrence journal variants and genuine Edge.57 compatibility bytes. New typed definition intents must not be decoded as occurrence mutations; old/unknown persisted records are retained or explicitly explained rather than silently dropped.

Publish one new immutable Edge only if runtime bytes change; verify exact installed source/archive/wheel/UI identities through actual native and standalone flows with compatible cold rollback. Stable/distribution deployment remains separately authorized.

The feature changes later generation prospectively. Rolling back application code does not undo already committed template edits or generated work; data compatibility and rollback instructions must say so explicitly.

## 14. Testing strategy and numeric budget

Risk-derived minimum 32 new distinct cases: domain 4, state/application 8, adapters 5, workflow/setup/schema 0, UI 8, integration/security/compatibility 7. Locale/composition/CPU repetitions do not increase case count. Original owner cases remain additional obligations.

The exact 32 proposed canonical case rows from issue154 and reciprocal requirement mapping are attached unchanged. Actual test evidence/paths must be filled after execution; no draft table is counted as executed coverage.

Maintain 100% global and every authored Python file line/branch coverage and every frontend runtime module in all four metrics. Retain complete source/catalog, actual amd64/ARM64 images, both compositions, strict schemas/architecture/specification checks and substantive0 valid findings review.

Use deterministic clocks/IDs/publicfixtures for races, lost replies, maximum revisions, current permissions and migrations. ActualHAUIacceptance uses identifiable synthetic data and genuine ordinary generation without changing HA clocks/private stores.

Fixed and relative generation must each create genuinely later work from the new revision, while already materialized past/current/future work and closed awards/material snapshots remain exact. Native and standalone UX include keyboard/touch 390px/EN/ES/light/dark and stop/restart/original recovery.


| Area | Minimum distinct cases |
|---|---:|
| Domain/configuration/pure planning | 4 |
| State/application/idempotency/races | 8 |
| Adapters/provider contracts | 5 |
| Workflow/setup/schema (no new workflow or storage schema) | 0 |
| UI/UX/localization/sanitization | 8 |
| Integration/security/compatibility | 7 |
| **Total** | **32** |

### Distinct case inventory

| Case ID | Area | Requirements | Observable case |
|---|---|---|---|
| recurring-template-editor-154-C01 | Domain/configuration/pure planning | recurring-template-editor-154-R04 | Exact three-field equality disables Save; a genuine change enables it without normalizing persisted text. |
| recurring-template-editor-154-C02 | Domain/configuration/pure planning | recurring-template-editor-154-R04, recurring-template-editor-154-R09 | Existing title/description limits and all four priorities retain exact validation; hostile strings render as inert user text. |
| recurring-template-editor-154-C03 | Domain/configuration/pure planning | recurring-template-editor-154-R03 | Content-only preparation retains exact tags/state and omits category, overrides and material update fields, including an archived captured category. |
| recurring-template-editor-154-C04 | Domain/configuration/pure planning | recurring-template-editor-154-R04 | Existing unchanged, archived and maximum-definition-revision boundaries retain their actual codes and validation ordering. |
| recurring-template-editor-154-C05 | State/application/idempotency/races | recurring-template-editor-154-R01 | Opening from an older occurrence loads current template content and exact revision, not the occurrence snapshot. |
| recurring-template-editor-154-C06 | State/application/idempotency/races | recurring-template-editor-154-R05, recurring-template-editor-154-R06 | One deliberate changed Save prepares one immutable definition request and sends one PUT. |
| recurring-template-editor-154-C07 | State/application/idempotency/races | recurring-template-editor-154-R05, recurring-template-editor-154-R06 | Exact duplicate execution recovers the same definition result/revision and produces one effect. |
| recurring-template-editor-154-C08 | State/application/idempotency/races | recurring-template-editor-154-R06 | A changed body under the original key is rejected and cannot replace the original receipt. |
| recurring-template-editor-154-C09 | State/application/idempotency/races | recurring-template-editor-154-R03, recurring-template-editor-154-R07 | A revision conflict retains the exposed draft and requires explicit review of fresh revision/hidden values before another deliberate save. |
| recurring-template-editor-154-C10 | State/application/idempotency/races | recurring-template-editor-154-R06 | A lost committed reply remains uncertain until explicit original lookup, which never resends or uses a new key. |
| recurring-template-editor-154-C11 | State/application/idempotency/races | recurring-template-editor-154-R06 | A successful receipt followed by a failed refresh still displays saved success with an explicit read-recovery action. |
| recurring-template-editor-154-C12 | State/application/idempotency/races | recurring-template-editor-154-R07, recurring-template-editor-154-R08 | An older save/original result arriving after another draft or scope transition cannot clear the later draft or expose rejected scope facts. |
| recurring-template-editor-154-C13 | Adapters/provider contracts | recurring-template-editor-154-R01, recurring-template-editor-154-R08 | Current-definition GET uses the exact selected definition and active installation/household/subject binding under tasks.read. |
| recurring-template-editor-154-C14 | Adapters/provider contracts | recurring-template-editor-154-R03, recurring-template-editor-154-R05 | The transport sends exact revisioned definition PUT data and decodes a definition result without occurrence assumptions. |
| recurring-template-editor-154-C15 | Adapters/provider contracts | recurring-template-editor-154-R05, recurring-template-editor-154-R08 | Original GET returns the exact definition-update receipt only under current tasks.manage authority. |
| recurring-template-editor-154-C16 | Adapters/provider contracts | recurring-template-editor-154-R06, recurring-template-editor-154-R08 | Transient, denied and changed-scope failures map to distinct recovery/retirement states without automatic mutation retry. |
| recurring-template-editor-154-C17 | Adapters/provider contracts | recurring-template-editor-154-R05, recurring-template-editor-154-R10 | Malformed, mismatched or unknown response data fails closed rather than manufacturing a successful definition result. |
| recurring-template-editor-154-C18 | UI/UX/localization/sanitization | recurring-template-editor-154-R01, recurring-template-editor-154-R09 | Opening/loading explicitly identifies the current recurring template and explains that existing work will retain its snapshot. |
| recurring-template-editor-154-C19 | UI/UX/localization/sanitization | recurring-template-editor-154-R04, recurring-template-editor-154-R09 | The unchanged editor keeps Save disabled and cancel/back is usable without submitting a mutation. |
| recurring-template-editor-154-C20 | UI/UX/localization/sanitization | recurring-template-editor-154-R04, recurring-template-editor-154-R09 | Invalid input identifies the field, moves focus appropriately and preserves all three entered values. |
| recurring-template-editor-154-C21 | UI/UX/localization/sanitization | recurring-template-editor-154-R07, recurring-template-editor-154-R09 | Conflict presentation names the required review action, retains entered fields and permits a deliberate rebase against current hidden values. |
| recurring-template-editor-154-C22 | UI/UX/localization/sanitization | recurring-template-editor-154-R06, recurring-template-editor-154-R09 | An uncertain outcome exposes one clear check-original action without presenting an automatic or duplicate save as recovery. |
| recurring-template-editor-154-C23 | UI/UX/localization/sanitization | recurring-template-editor-154-R06, recurring-template-editor-154-R09 | Partial read failure after a recorded save distinguishes completed work from the failed refresh and offers a read-only retry. |
| recurring-template-editor-154-C24 | UI/UX/localization/sanitization | recurring-template-editor-154-R09 | The English desktop journey is keyboard complete with visible focus, understandable scope and one primary action in light and dark themes. |
| recurring-template-editor-154-C25 | UI/UX/localization/sanitization | recurring-template-editor-154-R09 | The Spanish 390 px real-touch journey has readable retained input and reachable controls without overflow in both themes. |
| recurring-template-editor-154-C26 | Integration/security/compatibility | recurring-template-editor-154-R01, recurring-template-editor-154-R02 | Ordinary fixed generation after a saved definition creates genuinely new work from the new revision while preserving schedule identity/timing. |
| recurring-template-editor-154-C27 | Integration/security/compatibility | recurring-template-editor-154-R01, recurring-template-editor-154-R02 | Completing existing relative work lets the ordinary worker create its successor using the new definition without HA clock or private-store manipulation. |
| recurring-template-editor-154-C28 | Integration/security/compatibility | recurring-template-editor-154-R02, recurring-template-editor-154-R03 | Existing past/current/future-dated materialized work, closed cycles, material identities and awards remain unchanged after editing. |
| recurring-template-editor-154-C29 | Integration/security/compatibility | recurring-template-editor-154-R08 | A currently authorized tasks.manage member can change ordinary content without tasks.create, tasks.configure or material-link grants; an unrelated one-time or retired definition is not presented as editable recurrence. |
| recurring-template-editor-154-C30 | Integration/security/compatibility | recurring-template-editor-154-R08 | Revoked management retires editable proof while separately authorized Tasks reads remain valid; rejected authentication/household/installation retires its private facts. |
| recurring-template-editor-154-C31 | Integration/security/compatibility | recurring-template-editor-154-R06, recurring-template-editor-154-R10 | Restart/restore preserves original recovery binding and authentic frozen Edge.57 packets byte-for-byte; older clients cannot silently discard an unfamiliar pending definition mutation. |
| recurring-template-editor-154-C32 | Integration/security/compatibility | recurring-template-editor-154-R09, recurring-template-editor-154-R10 | Actual compiled Ingress/standalone and amd64/ARM64 gates pass with full global/per-file coverage; native QA identifies the immutable candidate and records only observed user journeys and scoped cleanup. |

## 15. Documentation and discoverability

User guide: where to open current recurring template, three fields and future-only effect; invalid/conflict/uncertain/partial-success recovery and recommended/alternative examples.

Setup/operations: existing permissions, current authority, journal binding, version/rollback/migration limits and scoped QA cleanup. No new public configuration secret or feature flag is planned.

Contributor/API docs: projection/read contract, typed definition receipt and omitted hidden update fields. Owning household-tasks spec and supported companion route need reciprocal links and unchanged prior cases/contribution blocks.

Catalog and generatedCATALOG must use actual implemented/source/test evidence and remain honest about pending manual/install/destination gates. Validate links, examples, specification inventory and generated artifacts.

## 16. Acceptance scenarios

Current manager opens an older occurrence of either recurring kind and edits the current definition, not the snapshot. A genuinely later ordinary generated occurrence uses new content; every already materialized occurrence retains old content.

Manage-only content edit retains archived category/tags/state/overrides/materials without extra permissions. Read-only/one-time/retired definitions never gain an unjustified recurring edit action.

No-op, invalid, maximum-revision, concurrent, duplicate, lost-reply, missing-original, changed-owner, revoked-management and rejected-auth cases satisfy the attached 32 case inventory without implicit resend or erased newer drafts.

A committed save followed by a read failure retains truthful completion and a working prerequisite-aware read retry. Restart/restore preserves exact original binding and historical/current effect distinctions.

The actual compiled native/standalone product is readable and operable through keyboard and390px browser touch in EN/ES/both themes, with exactimmutablecandidate and honest scoped cleanup evidence.

## 17. Requirements traceability

Keep the attached ten issue-proposed requirement rows,32 case rows and exact reciprocal mapping. Each implementation commit must name domain/application/adapter/presentation owners and real executed evidence; do not invent unpublished native admission identities.

The existing household-tasks R1/C01/C02/C03 and every contribution block remain intact and retain their own traceability. This additive companion is linked from the owning Tasks specification and catalog without changing any prior contribution inventory.

Current-source references are design evidence. The final qualification document must name actual test owners, executed results and installed observations for each case; this initial publication marks none as executed.

### Exact reciprocal requirement mapping

| Requirement ID | Case IDs |
|---|---|
| recurring-template-editor-154-R01 | recurring-template-editor-154-C05, recurring-template-editor-154-C13, recurring-template-editor-154-C18, recurring-template-editor-154-C26, recurring-template-editor-154-C27 |
| recurring-template-editor-154-R02 | recurring-template-editor-154-C26, recurring-template-editor-154-C27, recurring-template-editor-154-C28 |
| recurring-template-editor-154-R03 | recurring-template-editor-154-C03, recurring-template-editor-154-C09, recurring-template-editor-154-C14, recurring-template-editor-154-C28 |
| recurring-template-editor-154-R04 | recurring-template-editor-154-C01, recurring-template-editor-154-C02, recurring-template-editor-154-C04, recurring-template-editor-154-C19, recurring-template-editor-154-C20 |
| recurring-template-editor-154-R05 | recurring-template-editor-154-C06, recurring-template-editor-154-C07, recurring-template-editor-154-C14, recurring-template-editor-154-C15, recurring-template-editor-154-C17 |
| recurring-template-editor-154-R06 | recurring-template-editor-154-C06, recurring-template-editor-154-C07, recurring-template-editor-154-C08, recurring-template-editor-154-C10, recurring-template-editor-154-C11, recurring-template-editor-154-C16, recurring-template-editor-154-C22, recurring-template-editor-154-C23, recurring-template-editor-154-C31 |
| recurring-template-editor-154-R07 | recurring-template-editor-154-C09, recurring-template-editor-154-C12, recurring-template-editor-154-C21 |
| recurring-template-editor-154-R08 | recurring-template-editor-154-C12, recurring-template-editor-154-C13, recurring-template-editor-154-C15, recurring-template-editor-154-C16, recurring-template-editor-154-C29, recurring-template-editor-154-C30 |
| recurring-template-editor-154-R09 | recurring-template-editor-154-C02, recurring-template-editor-154-C18, recurring-template-editor-154-C19, recurring-template-editor-154-C20, recurring-template-editor-154-C21, recurring-template-editor-154-C22, recurring-template-editor-154-C23, recurring-template-editor-154-C24, recurring-template-editor-154-C25, recurring-template-editor-154-C32 |
| recurring-template-editor-154-R10 | recurring-template-editor-154-C17, recurring-template-editor-154-C31, recurring-template-editor-154-C32 |


### Implementation and evidence owners

| Requirement | Policy/use case/adapter/presentation | Executable evidence to add | Documentation |
|---|---|---|---|
| R01 | Selected TaskQueries projection; Tasks owner and lazy presentation | Current versus captured definition, scoped eligibility and no per-row fan-out | Current-template entry and permission guide |
| R02 | Existing fixed/relative materialization and immutable occurrence snapshots | Genuine later fixed/relative generation and old future-dated counterexamples | Prospective effect and retained work |
| R03 | Pure exact definition command; existing update_definition writer | Archived category, tags/state and omitted overrides/materials under narrow grants | Fields preserved by a content-only edit |
| R04 | TaskContent and exact field intent/equality | Every limit/priority, untouched CRLF, no-op/archive/revision ordering | Validation and recommended example |
| R05 | Explicit definition command/result in Tasks HTTP/journal owner | Exact PUT/original route and strict typed receipt decoding | Protected API contract |
| R06 | Existing Tasks orchestration and owned original journal | One request, replay/mismatch, loss, committed partial success, restart/restore | Check-original and read-only recovery |
| R07 | Scoped pure draft/review policy and existing Tasks owner | Competing writers, deliberate review, same-revision changed baseline and late outcomes | Conflict review |
| R08 | TaskAccess and independently checked projection/writer/original grants | Manage-only edit, revocation and rejected ownership with retained authorized reads | Permission and privacy behavior |
| R09 | Published ha-ui presentation, localized messages and guarded focus | EN keyboard/ES390 browser touch, light/dark, inert text and later focus | User journey and primary state examples |
| R10 | Architecture, strict schemas, frozen fixtures, full CI and immutable packaging | Existing gates plus all 32 cases; actual native/standalone acceptance | Qualification, rollback and scoped cleanup |

R01–R10 in this table abbreviate only this companion's full requirement IDs.
The exact reciprocal mapping above is authoritative. Initial evidence paths and
executed results remain pending; the implementation must publish them in the
qualification record without treating design prose as a test execution.

## 18. Implementation sequence

1. Publish this specification on the exact maintainer-authorized branch from accepted develop cd5f5cf6a26eafbef6bccce72ebe67735464afa9; preserve the recorded recovery boundary and all existing owner cases.

2. Add the selected current-template projection and executable wire/architecture, permission and snapshot counterexamples while preserving legacy reads and packets.

3. Add typed definition intent/result/original/journal variant through existing Tasks owner. Preserve exact hidden fields, untouched text and current eligibility; cover rejection/race/unknown-record paths.

4. Add localized current-template UI, explicit conflict/original/partial-success recovery, per-owner draft/focus handling and user/contributor docs in the same bounded change.

5. Qualify all coverage/source/catalog/both images/review gates and one immutable Edge, actual HA native/standalone keyboard/touch/restart/generation, then normal merge, exact destination CI/Branch Sync, issue closure and owned cleanup.

## 19. Definition of Done

- [ ] All ten requirements and all 32 new distinct cases have reciprocal implemented/executed traceability; all prior owner obligations remain intact.
- [x] Existing reads, strict packets, permissions, hidden fields, snapshots, maximum-revision/no-op ordering and original results remain correct.
- [x] Both ordinary fixed and relative generation use the new definition only for genuinely later-created work; existing future-dated work is unchanged.
- [ ] All coverage, architecture, typing, strict-schema, documentation, source/catalog and both CPU image checks pass on the same head, with no valid review finding.
- [x] Actual immutable Edge native/standalone acceptance covers EN/ES, keyboard/390px browser touch, both themes, saved/cleared data, restart and required recovery/rollback evidence.
- [x] User, contributor/API, recovery, migration and rollout documentation agrees with implementation and observed limitations.
- [ ] The catalog and generated affected view are current; scoped cleanup retains only the current result/rollback and necessary evidence.
- [ ] Normal merge, exact destination tree/CI/Branch Sync and issue closure are verified. Stable/distribution publication remains separately authorized.

Specification publication alone satisfies none of these implementation acceptance obligations.

## 20. References and decisions

Issue https://github.com/vypdev/domus/issues/154; specs/README.md; specs/_template.md; specs/household-tasks.md R1/C02; TaskDefinition.revise/TaskOccurrence.definition_snapshot; TaskQueries.definition/workspace; TaskCommands.update_definition; RecurrenceRepository.current_schedule_id/has_current_schedule.

Preserved decisions: exact existingTaskContent limits/admission, scope-specific authorities, archivedcapturedcategory preservation by omission, prospectivegeneration, no implicitretry/no-oprevision and authenticEdge.57compatibility.

Native preparation failed before publication with reference 5ff503a0-494d-424f-b29d-6e3b2492dcb6; issue #154 and existing Copilot #952 record the unavailable safe diagnostic. The maintainer explicitly authorized feature/154-recurring-template-content from cd5f5cf. This unit uses the known issue-proposed inventory, claims no native admission, and leaves later branch lifecycle with the Action.

Accepted baseline: PR #184, develop cd5f5cf6a26eafbef6bccce72ebe67735464afa9. Destination CI 46308883116 and Branch Sync 46308883186 both pass; actual immutable Edge.105 native and standalone acceptance is complete. These are baseline facts, not acceptance for this new increment.

