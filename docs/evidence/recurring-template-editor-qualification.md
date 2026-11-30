# Recurring task template editor qualification

Issue [#154](https://github.com/vypdev/domus/issues/154) connects the current recurring
definition to the existing Tasks writer, original-request journal and published ha-ui
`0.1.0-next.5` controls. The owning contract is
[recurring-template-editor-154](../../specs/recurring-template-editor-154.md), linked
additively from the original [Tasks specification](../../specs/household-tasks.md).
Its ten requirements, 32 canonical cases and prior owner contributions remain intact.

## Qualification state

Implementation, the reviewed read-recovery correction and local Edge.110 source/wheel
checks are complete. At this candidate-preparation snapshot, real Edge.110 installation, final-head image/CI and
merge/destination qualification remain open. Prior Edge.107 observations below
remain scoped to their measured runtime. The authorized branch was recovered from exact base
`cd5f5cf6a26eafbef6bccce72ebe67735464afa9`; its prospective specification was published
as `49e9a75f9b182cd10f1030cfa069eae38aae8ece`. This is maintainer-authorized recovery,
not a claim that the earlier failed automation admitted or verified this implementation.

The current source passes 2,555 frontend tests with 100% global and per-file
statements, branches, functions and lines; all 121 nonempty runtime modules are covered.
Backend type checking passes across 252 modules, the 42 Node policy tests pass at
complete coverage, and the current documentation gate passes. Directed backend
qualification additionally exercises genuine fixed/relative generation, restart,
rollback, actual restoration, current grants and preserved closed-cycle material and
nonzero Points ledger history in both HTTP compositions.

On proof head `f1585f2344a608312ea42f77f99dafea5431c6e6`, self-hosted CI
[46409136475](https://github.com/vypdev/domus/actions/runs/46409136475) completed
all 6,400 backend tests at 100% global/per-file coverage and the independent source
audit. Its frontend job completed 2,530 tests at full required coverage, all 185
compiled source journeys and all 85 catalog journeys. All 201 Python tooling and
42 Node policy tests also pass. These successful jobs are separate from the
whole run, which was superseded before both CPU images qualified.

A separate local full source campaign passed 184/185 cases: its remaining Rewards
contrast sample was taken during the public button's finite re-enable transition.
The test awaits that actual animation's completion and keeps initial/final samples;
the 4.5 threshold remains unchanged. Directed measurements pass at final ratios
7.113 (light) and 9.142 (dark).

The final `f1585f2` source job passed all 185 journeys and 85 catalog cases. Its
actual amd64 campaign passed all 75 container tests in 24m58s, then the 45-minute
whole-job limit cancelled the browser campaign at its last of 130 cases. The
partial inventory contains 128 passes, one failed browser CDP body read and one
unfinished case; it is not complete image acceptance. The failed native/English
relative-creation response was HTTP200 JSON, but even an immediate browser
`Response.json` callback could no longer read its CDP resource. The original
trace, screenshot and error context are retained separately.

The affected tests now retain the actual upstream body before fulfilling that
same UI request, with no redirect or network retry. Creation still forwards one
POST, and metadata recovery one GET; original status, identity, exact write-count
and retained-draft assertions remain. All eight directed source journeys and
the same eight actual-amd64 journeys pass against unchanged immutable `f1585f2`
product code. These directed runs are separate from the full 130-case CPU gates.
That capture-only followup left the then-current Edge.107 product bytes unchanged;
the later read-recovery correction below requires a new Edge.108 candidate.

The actual-image whole-job budget is now 55 minutes, preserving every per-test
and global browser deadline, zero retries, both architectures and all 130 required
journeys. Aborted Playwright worker staging also raced artifact ZIP creation;
image uploads now exclude that ephemeral staging, as source uploads already do,
while retaining final reports, captures and completed traces. The cancelled
job's scoped sentinel removed its surviving synthetic fixtures; no partial image
result counts as complete CPU acceptance. Final-head CI repeats the entire suite
without local browser contention.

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
  fact. Refresh template retains the selected work and reads the current template directly
  after fresh same-scope authority. It does not depend on the failed list, reread
  unrelated occurrence detail or repeat the PUT.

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
| C23 | `task-template-component.test.ts`, `task-component.test.ts`, `task-controller.test.ts`, `tests/e2e/tasks.spec.ts`: failed read retains selected work, entered content and working focused read recovery |
| C24 | `tests/e2e/tasks.spec.ts`: compiled English keyboard journey and both themes; real Ingress/standalone observation passes |
| C25 | `tests/e2e/tasks.spec.ts`: compiled Spanish 390 px browser touch and both themes; real Ingress/standalone observation passes |
| C26 | `test_recurring_template.py`: genuine later fixed generation uses current definition; compiled and real Ingress/standalone worker observations pass |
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

On prior proof head `dd6b29d`, self-hosted [CI46428329667](https://github.com/vypdev/domus/actions/runs/46428329667)
passed all 6,400 backend tests and 2,546 frontend tests at full required coverage,
185 compiled source journeys and 85 catalog journeys. The actual amd64 job completed
all 75 container tests and all 130 browser journeys. ARM64 was executing browser
journeys at this recording point; it is not counted complete here. These prior
successful jobs do not accept the corrected Edge.109 runtime.

## Protected original retirement and immutable Edge.110

This is a candidate-preparation snapshot. The linked [PR185 delivery record](https://github.com/vypdev/domus/pull/185)
records later installed acceptance, exact-head full CI/review and merge/destination
results; pending rows here are not a later delivery-status assertion.

Review found that losing template management after an uncertain save removed its
protected original but retained an instruction to check it. Two refresh-path
counterexamples failed before the correction. Retirement now clears only the
uncertain outcome belonging to that unresolved definition original. Three cases
pass afterwards, including preservation of a separate uncertain task original.
Independent Task reads remain authorized. All 2,555 frontend tests pass at full
required coverage, types/compilation and all four compiled task journeys pass.

The previous ARM64 campaign completed all 75 container checks and 129/130 browser
journeys. The sole failure was an observation GET returning HTTP503 with explicit
`blocked/storage_busy` while the normal generation worker held a transaction.
The original trace, screenshot, context and response are retained. Only that
specific response now means not ready within the existing four 20-second count
polls. Other errors remain strict; test deadlines, zero test retries and all
mutation counts remain unchanged. This test-helper change does not repin product
bytes on its own. The complete final CPU inventories remain separate gates.

Real standalone Edge.109 passed English keyboard and Spanish 390 px browser touch,
light/dark themes, invalid/no-op states and an independent creation draft. Six old
fixed tasks retained their content; ordinary horizon80→95 generated one edited task
for 2027-02-22. Ordinary relative completion generated one edited urgent successor
for 2026-12-01 with explicitly empty instructions. Failed and successful template
retries used one template GET, zero detail GETs/PUTs and retained draft/selection;
final focus followed the complete outer operation. Browser reopening with no
selection recovered one template original GET and no PUT. The stopped real QA
data has four definitions, 17 occurrences and four template originals: installed
Edge.105/109 cold readers agree canonically, preserve all logical rows and leave the
sealed original unchanged. Native109 booted, was confirmed running after a UI
reload and was stopped. Its main journey was not accepted. These observations
remain scoped to Edge.109 and do not accept the retirement correction in Edge.110.

Edge.110 pins runtime `3c872e3b41dcfe1523d4845d38afa136b8cb2c51`, archive SHA-256
`12e9c00b812e566f630c176fb81fe43468367a88637a5c2e5c0f3b0f295120f0` and wheel SHA-256
`c3ac3f73b221792a1d2d27731a56cf9a9d0ea3f9f7bc993db968809aa03b29bf`. All immutable archived blobs, 252 installed Python
modules and four UI files match before product import. Both composed contracts and
genuine schema 20/30/37/38 compatibility pass at retained schema 39. Real installed
Edge.110 and exact-head CPU/CI/review are pending at preparation.

## Prior workspace focus reconciliation and immutable Edge.109

Real Edge.108 standalone sign-in retained all eight old tasks. With only browser
template/detail reads temporarily blocked, failed and successful template retries
retained selected work and the entered title, used one template GET and no detail
GET or PUT. Continued failure focused the retry control. Successful recovery,
however, finished on the outer Tasks section after independent entry/administration
proof reconciliation. Temporary request blocking was cleared. Supervisor separately
completed the native update to Edge.108, which remains stopped; complete installed
acceptance is not claimed for that version.

Two composed EN/ES counterexamples failed before the followup. The presentation
now retains its pending focus until it settles, and the automatic workspace focus
defers to that continuation. Six composed cases pass for success, continued failure
and later user input. Existing owner, input, background, retirement and disconnect
fences remain. All 2,552 frontend tests pass at 100% global/per-file coverage;
types and compilation pass. The four compiled task journeys wait for the complete
outer operation's public busy state to end before asserting the final focus.

The same prior review correctly found that the owning Definition of Done still
checked installed acceptance from Edge.107 while a newer candidate was pending.
That checkbox is now unchecked; prior observations never accept a later runtime.

Edge.109 pins runtime `91cd2f6e54145deb16d3df67a316346173bbf0ce`, archive SHA-256
`e420ddf83401fb3dd22db44a58ca95a1c4afa2dbc2bc6b19beae5347f60c2590` and wheel SHA-256
`a6f4f212066c88c16d81c34c49a18aed7193d125a1fedf763f8d9beebeee2eda`. All immutable archived blobs, 252 installed Python
modules and four UI files match. Both composed contracts and genuine schema
20/30/37/38 compatibility pass at retained schema 39. Real installed Edge.109 and
latest-head full CPU/CI/review gates remain pending, separately from prior proofs.

## Prior read-recovery correction and immutable Edge.108

The review of head `64d743e` found that template retry unnecessarily reread the
selected occurrence before restoring it. An unavailable detail read could remove
the template and its remaining retry action. Two counterexamples failed before
the correction and pass afterwards. Retry now confirms current same-scope authority,
retains selected work and reads only the current template; changed owner and
authentication rejection still retire private facts. No mutation is repeated.

A compiled keyboard counterexample also reproduced focus falling to the document
body. The presentation now focuses the refreshed template or its remaining retry
button, only for the same visible owner and when no later interaction supersedes
it. Fourteen focused component counterexamples cover success, continued failure,
selection changes, later typing, backgrounding, retirement and disconnection.
All 2,546 frontend tests pass with 100% global and per-file coverage. Types and
compilation pass. The four compiled native/standalone × English/Spanish journeys
pass, retaining independent drafts, one creation POST, one uncertain-save PUT and
zero occurrence-detail reads during template retry. These are source-fixture
observations, separate from real installed acceptance.

Edge.108 pins runtime `6a1d2a7479408d3bdf8a49865bfe7cfad58a2737`, source archive SHA-256
`530d3bfc3e26b2e2a0f17e92a079e82355ffdba6890602701b6d995a1bfd37f1` and wheel SHA-256
`f51167f6ea263e44983185e263ba829050ebca27d5f62b4603a0c8a438cbe497`. All archived Git files match their immutable blobs;
all 252 installed Python modules and four UI files match before product import.
The native and standalone composed contracts match. Genuine prior schema 20, 30,
37 and 38 inputs pass installed-wheel compatibility at schema 39. Real Edge.108
native/standalone acceptance and final-head CPU/CI/review remain pending.

## Prior immutable Edge.107 candidate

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
keeps measured wheel, source and real installation scopes distinct from pending
final-head CPU-image qualification.

## Prior real Edge.107 installed observations and compatible rollback

Supervisor reported **Edge.107** in execution for temporary app
`f203cf2d_domus_edge`, household **Domus QA 154 Edge106**. Its observed JavaScript
`assets/index-Cx5lR_h_.js` and stylesheet `assets/index-CjJnHZzV.css` match the
immutable manifest's resource names. This is an observed resource identity; the
CPU image checks independently verify complete installed runtime inventories.
Standalone runs the verified installed wheel with real Home Assistant sign-in and
its separate synthetic household **Domus QA 154 Standalone106**.

Both real compositions pass English keyboard and Spanish 390 px browser touch
journeys in light/dark themes. The browser touch events and native iframe offset
were exercised; these are not physical-device observations. Unchanged Save is
disabled, invalid titles stay focused and retain input, and clearing the optional
instructions is deliberate. Standalone retains an independent creation draft.

Each composition first generated five fixed tasks under the preceding template.
Editing its title, instructions and priority changed none of those five snapshots.
Reviewing the ordinary household horizon from 60 to 80 days let the actual worker
create the sixth task for 2027-02-08 from revision 2 with the new content. No clock,
private store or fixture endpoint was changed. For relative work, the original
occurrence kept its instructions; ordinary completion created one successor for
2026-12-01 with the new title, Urgent priority and an empty description.

Native Supervisor's visible **Stopped**, subsequent start progress and **Running**
states were observed. Reopening after that confirmed Stop/Start retained all eight
tasks. With no occurrence selected, checking a saved template original emitted one
`GET /api/v1/tasks/requests/task.definition.update/{key}` and no PUT; the bounded
network buffer was complete. The saved result remained truthful. Initial semantic
service-button clicks alone were not counted as restart proof.

Standalone was stopped by its exact owned process identity before copying data.
Separate installed Edge.105 and Edge.107 processes cold-read copies of the real
synthetic post-write state through production model/receipt repositories. Both read
two definitions, eight occurrences and both definition originals with equal canonical
hashes, integrity/foreign-key checks and no changed logical row. The sealed original
cold state remained byte-identical. This proves compatible stored-data/code rollback,
not old-client support for the new editor or HTTP variant. Rolling code back does
not undo committed edits or already-generated work.

Both QA processes are stopped. The existing Edge.105 user demo remains live on its
original loopback endpoint. The four obsolete native Edge.92–.95 apps, their synthetic
data and their exact temporary sources were removed under the owner's authorization.
The superseded local Edge.106 extraction, wheel and thin runtime were retired after
consumer/Git/input checks (1,587 entries; 26,099,712 allocated bytes). Archive/diagnostic
receipts, current Edge.107, its necessary cold data and the current rollback remain.

## Remaining delivery gates

At preparation, the PR's latest head still requires real Edge.110 native/standalone acceptance,
all complete CI/CPU-image checks and no valid review finding, followed by normal
merge, exact destination CI/Branch Sync and issue closure. The valid read-recovery
finding on `64d743e` has a tested correction; final-head review must verify that
correction. Workflow success alone is not a zero-finding review. No Stable or
distribution release is implied.
