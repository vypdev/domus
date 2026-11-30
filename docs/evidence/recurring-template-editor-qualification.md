# Recurring task template editor qualification

Issue [#154](https://github.com/vypdev/domus/issues/154) connects the current recurring
definition to the existing Tasks writer, original-request journal and published ha-ui
`0.1.0-next.5` controls. The owning contract is
[recurring-template-editor-154](../../specs/recurring-template-editor-154.md), linked
additively from the original [Tasks specification](../../specs/household-tasks.md).
Its ten requirements, 32 canonical cases and prior owner contributions remain intact.

## Qualification state

Implementation is in progress. The authorized branch was recovered from exact base
`cd5f5cf6a26eafbef6bccce72ebe67735464afa9`; its prospective specification was published
as `49e9a75f9b182cd10f1030cfa069eae38aae8ece`. This is maintainer-authorized recovery,
not a claim that the earlier failed automation admitted or verified this implementation.

The current source passes 2,530 frontend tests with 100% global and per-file
statements, branches, functions and lines; all 121 nonempty runtime modules are covered.
Backend type checking passes across 252 modules, the 42 Node policy tests pass at
complete coverage, and the current documentation gate passes. Directed backend
qualification additionally exercises genuine fixed/relative generation, restart,
rollback, actual restoration, current grants and preserved closed-cycle material and
nonzero Points ledger history in both HTTP compositions.

The complete backend campaign passes 6,398 tests at 100% global/per-file coverage,
with two additional closed-history HTTP cases passing separately and all 28 directed
template cases passing. All 201 Python tooling cases pass at complete coverage.
The complete source/catalog browser inventory, both CPU
images, substantive review, immutable installed Edge and destination checks are separate
pending gates. A local source browser startup collision ran no product case; its log
is retained. Subsequent test preparation failures are retained separately and do not
count as successful user journeys. Shared fixture ports use the existing bounded
browser lock; fixture ownership is verified before cleanup. Superseded preliminary #154 CI
is cancelled through GitHub rather than reusing its fixtures.

## Implementation boundaries

- `TaskQueries.template` reads current definition, current non-retired recurrence
  association and independent management permission in one authorized transaction.
  The selected GET requires the current context. Existing definition/occurrence DTOs
  and the recurrence-review action enum remain unchanged.
- `TaskDefinitionCommand` and `TaskDefinitionReceipt` name definitions explicitly.
  Protected HTTP sends one PUT with exact integer revision and frozen exposed fields,
  tags and state, omitting category, overrides and materials. The existing backend
  writer remains the transaction/authorization owner.
- The existing `TaskController` coordinates reads, journal, mutation and original GET.
  It rechecks authority before original recovery, including recovery with no selected
  occurrence after reopening. Management rejection retires definition proof while
  independent Task reads survive. Authentication or ownership rejection retires private
  current facts. Transient failures never authorize an automatic mutation resend.
- `TaskTemplateDrafts` owns only same-scope in-memory field intent. It preserves
  untouched CRLF, independent creation/template drafts and newer typing, and requires
  an explicit fresh conflict review before adopting a new revision and hidden fields.
  `DomusTaskTemplate` renders published field, textarea, select and button controls;
  callbacks and deferred focus remain bound to their original visible owner.
  Native submission uses the same localized invalid-field path. Creation disclosure
  state is captured before asynchronous reads so a pending native toggle cannot
  overwrite a newer opening or closing intent.
- A committed definition receipt followed by failed list refresh remains a saved
  fact. Refresh template reads selected current detail/template directly and does not
  depend on the failed list or repeat the PUT.

No SQLite schema change is required: schema 39 and the existing definition revisions,
receipts and snapshots remain the persistence contract. Rolling application code back
does not undo already committed template edits or newly generated work. Frozen Edge.57
journal code/provenance is unchanged; its actual prior decoder rejects a pending
definition variant without rewriting the encoded bytes, which re-upgrade recovers.

## Canonical case evidence ownership

These rows identify executable owners, not a claim that pending installed/image gates
have run. Locale/composition/CPU repetitions do not increase the 32 distinct case count.

| Case | Executable evidence owner |
|---|---|
| C01 | `task-template-drafts.test.ts`: exact equality and deliberate content intent |
| C02 | `task-template-drafts.test.ts`, `task-template-component.test.ts`: Unicode limits, literal controls and inert markup |
| C03 | `test_recurring_template_http.py`: manage-only edit preserves archived category, material identity and overrides; draft intent omits hidden update fields |
| C04 | `test_recurring_template.py`: unchanged, archived and maximum revision retain actual rejection ordering/codes |
| C05 | `task-controller.test.ts`: current revision differs from the selected older occurrence snapshot |
| C06 | `task-controller.test.ts`, `task-http.test.ts`: one frozen journal original and one exact definition PUT |
| C07 | `test_recurring_template_http.py`: exact replay retains the same result and evidence counts |
| C08 | `test_recurring_template_http.py`: changed body under the original key conflicts without replacing its receipt |
| C09 | `task-template-drafts.test.ts`, `task-controller.test.ts`: current hidden fields/revision require explicit fresh review |
| C10 | `task-controller.test.ts`: interrupted reply and reopened original GET preserve key/body and never repost |
| C11 | `task-controller.test.ts`: completed receipt survives failed current read; retry does not require the failed list |
| C12 | `task-template-drafts.test.ts`, `task-template-component.test.ts`: later typing, navigation and detached controls retain ownership |
| C13 | `task-http.test.ts`, `test_recurring_template_http.py`: selected read binds exact definition, household and context |
| C14 | `task-http.test.ts`: exact int64 PUT and a definition result without occurrence/cycle assumptions |
| C15 | `test_recurring_template_http.py`, `task-controller.test.ts`: original lookup requires current read/manage authority, including recheck after denial |
| C16 | `task-controller.test.ts`: transient, authority and changed-scope outcomes remain distinct with no implicit retry |
| C17 | `task-http.test.ts`: malformed projection and mismatched result stay invalid/uncertain |
| C18 | `task-template-component.test.ts`: current recurring template and future-only scope are explicit |
| C19 | `task-template-component.test.ts`, `task-template-drafts.test.ts`: unchanged Save is disabled; unsent cancellation changes no data |
| C20 | `task-template-component.test.ts`: invalid field errors retain entered content and focus the field |
| C21 | `task-template-component.test.ts`: current competing content is visible and explicit review preserves exposed intent |
| C22 | `task-controller.test.ts`, `tests/e2e/tasks.spec.ts`: uncertain original remains checkable without a duplicate save |
| C23 | `task-template-component.test.ts`, `task-controller.test.ts`: failed read after saved success offers working read recovery |
| C24 | `tests/e2e/tasks.spec.ts`: compiled English keyboard journey and both themes; installed observation pending |
| C25 | `tests/e2e/tasks.spec.ts`: compiled Spanish 390 px browser touch and both themes; installed observation pending |
| C26 | `test_recurring_template.py`: genuine later fixed generation uses current definition; compiled worker observation passes; real native observation pending |
| C27 | `test_recurring_template.py`: actual completion, durable source ingestion and restarted relative worker create one current-definition successor |
| C28 | `test_recurring_template.py`, `test_recurring_template_http.py`: existing/future snapshots, closed-cycle materials and posted/reversed nonzero awards remain exact |
| C29 | `test_recurring_template_http.py`, `task-template-component.test.ts`: management without create/configure/link authority; one-time/retired/archive affordance exclusion |
| C30 | `task-controller.test.ts`, `test_recurring_template_http.py`: management retirement preserves independent reads; authentication/owner rejection retires private facts |
| C31 | `test_recurring_template.py`, `task-journal.test.ts`: actual restoration remains historical; authentic Edge.57 refuses unfamiliar original bytes without replacing them |
| C32 | Full global/per-file source, compiled Ingress/standalone, amd64/ARM64 image, installed immutable Edge and final merge/destination qualification remain separate gates |

Backend owners live in `tests/backend/`; frontend unit/component owners live in
`frontend/tests/`. The compiled browser journey lives in
`frontend/tests/e2e/tasks.spec.ts`. It starts the actual composed recurrence worker in
the disposable fixture wrapper, creates rules through product UI and expands the
ordinary household horizon through UI to permit genuinely later fixed work. Relative
completion uses the normal durable worker. It changes neither HA clocks nor private
stores. The image inventory increases from 126 to 130 journeys with matching CI audit.

## Substantive review resolution

Review found that restoration can select different template values at the same
revision. Nine counterexamples failed before the fix and pass afterwards. Drafts
and command preflight now compare the exact scoped template values, retain entered
fields and require explicit review before allocating another original request.
The complete frontend passes 2,530 cases at full required coverage. Edge.106 is
superseded; it has no completed installed acceptance.

## Immutable Edge.107 candidate

The four directed compiled journeys pass against runtime source
`a206485f0d762b524ec65fda9cb73e0ca6bc3ced`: Ingress/standalone × English keyboard/Spanish
390 px browser touch, both themes, real later fixed/relative generation, unchanged
old work, explicit competing-writer review, one lost-reply PUT and verified access
after restart. This is fixture-backed source evidence, separate from real HA.

Edge.107 pins that exact source, archive SHA-256
`1ce215bda560a6ffe20e85c1d922dc3fb4f5c3ce0f701c27a0897ce16369951c` and wheel SHA-256
`eeeba0acb1b19b50329601556f15057e693807e3256016f2fc812203aa31f78d`. Every archived file matches its Git blob, and all
252 installed Python modules and four UI files match before any product import.
Both actual composed schemas match their published contracts. Installed-wheel
compatibility passes with genuine prior schema 20, 30, 37 and 38 inputs, ending
at schema 39. The [machine-readable record](recurring-template-editor.json)
keeps these measured scopes distinct from pending images and real installations.

## Remaining delivery gates

Record the exact final source/head, all source/CPU check results, substantive findings
and resolutions, immutable Edge source/archive/wheel/UI identities, real native and
standalone acceptance, bounded rollback and owned cleanup, then the normal merge,
destination CI/Branch Sync and issue closure. No Stable/distribution release is implied.
