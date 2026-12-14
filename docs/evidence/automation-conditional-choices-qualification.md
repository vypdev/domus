# Conditional automation choice qualification

This record tracks [Domus #210](https://github.com/vypdev/domus/issues/210)
against the [owning specification](../../specs/automation-task-conditional-choices.md).
Source assertions below are implementation evidence. Candidate, CI, review and
merge gates remain open until their exact commits and installed observations
are recorded.

The maintainer's [accepted bound decision](https://github.com/vypdev/domus/issues/210#issuecomment-7683262668)
sets independent 65,536-byte UTF-8 limits for the canonical plan, HTTP command
body and browser original-request journal payload. The complete plan counts
both alternatives and the shared continuation; an oversized preview, save or
replay fails before writing. Pending admissions retain the existing limits of
100 per rule and 1,000 per household. This qualification records the decision
without changing the Action's verified SDD publication bytes.

| Case | Current source evidence | Remaining gate |
| --- | --- | --- |
| C21001–C21002 | [Browser component and controller cases](../../frontend/tests/automation-sequences.test.ts) exercise Simple by default, non-destructive Advanced switching, unsaved branch edits, preview and both locales. The [compiled browser journey](../../frontend/tests/e2e/automation-sequences.spec.ts) switches between both views after saving and retains the branch inputs. | Exact installed Edge journey; conflict after a branching edit. |
| C21003 | [Domain cases](../../tests/backend/test_automation_sequence_choices.py), [HTTP cases](../../tests/backend/test_automation_sequence_http.py) and [browser decoder cases](../../frontend/tests/automation-sequences.test.ts) reject invalid versions, nested effects, extra fields and excess nodes across both paths. | Exact source coverage and full CI. |
| C21004 | The HTTP case verifies that preview samples the current condition without changing task, receipt or stock state and lists both paths in the browser. The compiled browser journey previews the authored choice before saving. | Installed preview in both compositions. |
| C21005–C21006 | [Worker cases](../../tests/backend/test_automation_sequence_choices.py) run both outcomes, change stock before a choice following a durable wait and after the persisted verdict, exercise an empty alternate, restore a wait and execute the shared continuation once. | Installed observation. |
| C21007 | The worker cases validate stable path indexes, a concurrent choice/effect race, the persisted verdict, restart during an alternate wait, snapshot verification and restore checkpoints before and after the matching branch effect. Restored command receipts retain the original operation identities. | Exact image and installed restore observation. |
| C21008 | The alternate Shopping branch refuses activation without its permission and retains a distinct operation identity. [HTTP cases](../../tests/backend/test_automation_sequence_http.py) cover the protected transport, deny a foreign subject both branch history routes and hide task links after read revocation. | Exact installed permission observation. |
| C21009 | The worker cases stop after a durable verdict and deny a selected Shopping effect when its rule grant changes; restoring the grant does not revive that run. A concurrent stop or disable may retain only the effect already admitted, never the continuation. | Exact installed stop observation. |
| C21010 | Version 3–5 plan and run documents remain unchanged; version 6 plans and version 2 branch runs reject incompatible reads. Existing [migration cases](../../tests/backend/test_automation_sequence_migration.py) remain in the focused regression suite. | Full predecessor and schema-20 packaged compatibility and restore checks. |
| C21011 | Browser trace validation rejects results from the skipped path. The HTTP run detail reports the chosen path, skipped count and settled effects. A selected path fails after one committed task, then a permitted retry keeps its receipt and completes the remaining wait and task once. | Exact installed failure observation. |
| C21012 | The [source browser cases](../../frontend/tests/automation-sequences.test.ts) check localized editing and trace contracts; the [compiled entry journey](../../frontend/tests/e2e/automation-sequences.spec.ts) covers editing, preview, both outcomes and trace in the source fixtures. | Exact CI, review, amd64/ARM64 images, installed Edge Ingress and standalone, mobile/desktop acceptance. |

The full product roadmap retains broader triggers, effects, bounded repetition,
parallelism, additional HA actions and M5 integrated release acceptance after
this conditional choice increment.

## Source checkpoint

The compiled entry journey passed all four Ingress/standalone and English/Spanish
combinations on 2026-12-14, using desktop keyboard at 1,280 × 900 and narrow
touch at 390 × 844. It authored and previewed the choice, kept both paths when
switching views, ran both outcomes and inspected chosen and skipped history.
The 124 sequence regression cases, 51 architecture cases and both published
OpenAPI comparisons passed. Mypy, Ruff, TypeScript, catalog and documentation
checks passed. The frontend suite passed 2,680 cases across 58 files with 100%
statements, branches, functions and lines, globally and by file. These source
checks precede the exact PR CI, architecture images and installed Edge checks.

## Installed candidate checkpoint

Edge.139 was installed in Home Assistant as an isolated test add-on and used
through Ingress. A manual version-6 choice preview selected the matching path
at zero stock. Its first run completed the before task, the matching task and
the common continuation once, and marked the otherwise task skipped. After
recording four pieces of stock, the product was no longer below its minimum.
The second run was blocked by the original-request journal: the backend wrote
the new version-2 admission receipt with `choice_matched: null`, while the
browser decoder still required the version-1 receipt shape. The server had
already completed the first run, so the browser correctly avoided an unsafe
duplicate request but could not clear its journal by checking that receipt.
The decoder now accepts the exact version-2 shape for version-6 plans and
rejects a non-null verdict before execution. Both send and original-lookup
paths have a regression test. Edge.140 updated the same isolated app after
Supervisor retained a cold backup. In its Ingress UI, **Check original request**
recovered the first operation `domus_9Q91Kk35MwO7c9lWamdvH3oaHOTy5mOp`
without resending it or creating another task. The pending browser journal
cleared. At four pieces of stock, the next manual admission returned its
receipt immediately and completed operation `domus_Pp7hEWj_gz_GU8Atzh_9M6q76mOE8Q12`:
the before task, otherwise task and common continuation settled, while the
matching task was skipped. The Spanish Ingress history labeled the chosen
otherwise path and skipped/settled rows. After a Supervisor restart of
Edge.140, the same household, enabled revision and both completed runs
remained visible with their opposite chosen paths and skipped effects.

Bugbot's review of the pinned head then identified three real browser gaps:
conflict review hid a newer choice's condition and effects; a denied earlier
effect could show Shopping advice for a future step; and an unknown admission
receipt version could pass for a legacy plan. The source now displays both
latest paths during conflict review, bases Shopping advice on the first
unsettled effect, and accepts only admission receipt versions 1 and 2. Directed
regressions cover all three, including a version-3 receipt on a version-5 plan
and English/Spanish conflict text. All 2,680 frontend cases pass again with
100% across 129 nonempty source files. A newly pinned candidate, its exact
CI/review and installed standalone journey still have to qualify these changes.

The first Edge.141 amd64 image attempt rejected its source archive before
compilation. The pin had been calculated from GitHub's API tarball endpoint,
whose gzip bytes differ from the Dockerfile's direct `codeload.github.com`
archive for the same commit. Two direct downloads through `gh api` matched the
correct codeload SHA-256 `f6232dc781caf436a1d1c04eb6038d91f517aeaa504cfcb606c6929eb263e9a3`.
The artifact and Dockerfile now use that exact digest; the failed attempt is
retained as negative evidence and cannot count as an image pass.

Edge.141 was then installed in the isolated Home Assistant App, upgrading
Edge.140 with the existing cold backup retained. The app reported version
`0.0.0-edge.141` and remained running. Through Spanish Ingress, a new manual
run with four pieces in stock and a two-piece minimum chose the otherwise
path: its before task, otherwise task and continuation settled, and the
matching task was skipped. After raising the synthetic product's minimum to
five and target to six, preview reported a matching choice. A second new run
chose the matching path, settled its before, matching and continuation tasks,
and skipped the otherwise task. The two distinct admissions and their chosen
paths remained visible without a duplicate. In two installed browser tabs, a
save of revision 2 changed the matching title. A stale revision-1 save then
reported a conflict, showed the latest product condition and both path
effects including the revised title, and retained the local unsaved title for
comparison. Opening the saved sequence discarded the stale local edit and
showed revision 2 while enabled revision 1 remained unchanged.

The next review of `1693a8c` found three further focus/progress gaps: a
reordered branch effect focused its old position, an active or stopped wait
was labeled as future or unrun work, and moving a grouped choice could target
an absent condition field. The source fix focuses each moved effect at its
new index, labels the first unsettled wait according to its retained deadline
and run state, and resolves the first rendered field of a grouped choice after
moving it. Directed keyboard and history regressions pass; the full frontend
suite now passes 2,681 tests with 100% statements, branches, functions and
lines globally and in every nonempty source file. The newly pinned candidate
below still requires exact-head CI/review and installed Ingress and standalone
acceptance.

Edge.142 pins source `2bcb969b47b2d4c9c6dfe2dad4dec2275131cc5b`.
Two downloads of the Dockerfile's direct codeload archive matched SHA-256
`1d2ae83dec21ec2b56dbf4ebcf0c3799d2c9c8234cbbf07e17db4bf5e32f2380`.
Two independent wheel builds matched SHA-256
`097cad6f56d3ac426f197d246761b31c06d2c35e39107546c7c87141d57d706c`;
its 268 Python files and four compiled UI files match the manifest exactly.
The 11 packaging and wheel checks pass. This is package source evidence, not
an installed-image, CI or standalone result.

The compiled conditional-path browser run on the corrected source passed
native English, native Spanish and standalone Spanish. Standalone English
registered its fixture product, but the test attempted to read the browser
response body after a view transition; Playwright reported that the body was
no longer available. The fixture response is now captured at the request
boundary before the UI receives it. The standalone English case passed on
rerun with the same product, preview and both-path assertions. Exact-head CI
must still run the complete browser matrix.

Home Assistant upgraded the same isolated App from Edge.141 to Edge.142 after
creating a cold update backup. Its App info reported `0.0.0-edge.142` running,
and the Ingress UI retained the synthetic household and the choice rule's
saved revision 2 and enabled revision 1. In the installed Advanced editor, a
negated choice moved down and focused its nested product field at the new
position. A two-effect matching path moved its first task down and focused
that same task at its new position. Reopening the saved rule discarded only
these unsaved focus-test edits and still showed revision 2.

A separate manual wait-only QA rule with a 300-second wait was admitted. Its
Ingress run changed from queued/running to waiting with a retained deadline;
the row read `Waiting until the saved deadline`. Stopping that run retained
the deadline and changed the row to `Stopped during wait`, and Spanish showed
`Detenida durante la espera`. The temporary rule was disabled after the test;
it created no task, Shopping request or stock movement. Exact-head CI,
review and the authenticated standalone installed journey remain open.

Bugbot reconciled the six earlier findings on `cd240dc` and reported one new
valid presentation gap: Simple view named the amount in a conditional Shopping
path but hid its product, base unit and destination list. Commit `45468c0`
uses one localized Shopping summary for saved effects and unsaved edits,
including an explicit field label while a new branch request is incomplete.
A browser regression changes the product, unit, list and quantity in Advanced,
then verifies the local Simple summary in English and Spanish. The directed
44-case sequence suite and TypeScript runtime check pass. The full frontend
suite passes 2,682 cases across 58 files with 100% statements, branches,
functions and lines globally and in all 129 nonempty source files. Bugbot's
review of this new head remains pending.

Edge.143 pins source `45468c0d156a9a19356022999a285d68174f0746`.
Two downloads of the Dockerfile's direct codeload archive matched SHA-256
`1a355e620556d202d13bd9589cc0831c655f71b1f3d0d162fa494af66a9d3900`.
Two independent locked frontend builds produced identical four-file UI
manifests, and two wheel builds matched SHA-256
`b9293c03021847cd8025233069d8137f18d92461b363f67860c901b8f03847e6`.
The 268 Python files are byte-identical to Edge.142; all 272 declared file
hashes match the new wheel. The 10 package contract tests and documentation
check pass. This does not yet establish exact-head CI or installed acceptance.

Home Assistant upgraded the isolated test App to `0.0.0-edge.143` and reported
it running. In Ingress, the existing synthetic household, saved choice rule
revision 2, enabled revision 1 and earlier tasks survived the update. A new
unsaved sequence used the existing `QA 210 Edge139 Soap` product and General
Shopping list in a conditional matching path. The Simple view showed
`Shopping request · QA 210 Edge139 Soap · 3 pieces · General` in English and
`Solicitud de compra · QA 210 Edge139 Soap · 3 unidades · General` in Spanish.
It also named the product, base unit and list while the quantity was still
incomplete. Switching between Advanced and Simple and changing language kept
the local three-piece edit. Reopening the previously saved rule discarded the
unsaved QA draft; its revision 2 and enabled revision 1 were unchanged. This
proves the Edge.143 Shopping summary and retained-data Ingress checkpoint,
not the authenticated standalone journey or full release acceptance.

Bugbot's review of `6cf0893` found a valid task-cap gap: adding a choice to
32 existing tasks seeded a 33rd matching-path task. The editor now counts
tasks across both paths before selecting the initial effect. At 31 tasks it
seeds the usual task; at 32 it seeds an editable wait, so authors can still
add a conditional choice without submitting an oversized task plan. A browser
regression previews both boundary cases and confirms that task-add controls
remain unavailable at the cap. The 45 directed sequence cases and strict
TypeScript checks pass; the full frontend suite passes 2,683 cases across 58
files with 100% statements, branches, functions and lines globally and in
all 129 nonempty source files. A new exact installed Edge candidate, CI and
review remain required for this source change.

Edge.144 pins source `c4f0021cc295f604651fde88967fa35284e446f0`.
Two downloads of the Dockerfile's direct codeload archive matched SHA-256
`48ed179dd3f5fc01e6c2d211b5f2349259cb2db9847109a2fe48b701b03f247f`.
Two independent locked frontend builds produced the same four UI files, and
two independent wheel builds matched SHA-256
`73a9d092e0dc7068c7342802ef687b155a1f4502927cda6c5f425544df18fedb`.
The 268 Python files remain byte-identical to Edge.143, and all 272 wheel
files match the pinned manifest. The package check alone does not establish
exact-head image CI, review or installed acceptance.

Home Assistant upgraded the isolated test App `b116b389_domus_edge` from
Edge.143 to `0.0.0-edge.144` after retaining a cold copy of the previous
version. The App reported **running**, and Ingress verified the existing
`Domus QA 210 Edge139` household. In a new unsaved Manual sequence, the
Advanced editor accepted 32 distinct task titles. At that task limit it
disabled Add task, then allowed Add conditional choice and seeded an editable
one-second wait in the matching path. Add task was also disabled in both
choice paths. With the synthetic Pantry product as the choice condition,
the installed preview reported that the condition was met and showed the
matching wait without rejecting the plan. No save or run was submitted.
Reopening the earlier saved choice rule discarded this local QA draft and
still showed saved revision 2 and enabled revision 1. This establishes the
installed Ingress task-cap and retained-data checkpoint; authenticated
standalone, exact-head CI and review remain separate gates.

Bugbot's review of `ed203b0` reported a valid stale-preview case: removing
the top-level choice left its previous choice verdict and possible-path
heading visible. Moving any top-level step could likewise leave an outdated
preview. The editor now invalidates its current preview whenever a top-level
step is moved or removed. A browser regression previews a choice, moves it,
previews again and removes it; both edits remove the old preview. All 46
directed sequence cases and 2,684 frontend tests pass with 100% statements,
branches, functions and lines globally and in all 129 nonempty source files.
The corrected source requires exact installed, CI and review qualification.

Edge.145 pins source `eeb31e46459f730a084ebcbce0ff2e62b40bbed1`.
Two direct codeload archives matched SHA-256
`c83aaecf9bc6b4f67e0a8036487cf16f0a61aaad34daf17a39ceff6402fd9398`.
Two independent locked frontend builds produced the same four UI files, and
two independent wheel builds matched SHA-256
`5c4738b8550d4473db7289930e5e7333d3550bd2e60e9f8ecc33c4dd6f6ab6e3`.
All 268 Python files remain byte-identical to Edge.144, and all 272 wheel
files match the pinned manifest. The worktree frontend build and wheel have
the same file hashes and wheel digest. The 11 package and wheel checks pass.
Edge.145 image CI was superseded by the source correction below; standalone
acceptance remains open.

Home Assistant upgraded the same isolated App `b116b389_domus_edge` to
`0.0.0-edge.145` after creating a cold backup, and the App reported **running**.
Ingress retained the synthetic `Domus QA 210 Edge139` household and the choice
rule's saved revision 2 and enabled revision 1. Its preview showed the matching
path at the household's current stock. Moving the choice before the first task
removed the previous verdict and possible-path summary. Previewing that new
order showed the matching path again; removing the choice then removed that
second verdict and summary. Reopening the saved rule discarded these unsaved
edits and restored both choice paths with revision 2/1 intact. No draft save,
run admission, task creation or Shopping request was submitted in this test.

Bugbot's review of `1a009f5` found a valid history-read gap: a strictly
increasing result list could omit an earlier settled step, making a later
effect appear completed while the missing one appeared unrun. The browser
decoder now requires each result to match the executable prefix of its pinned
plan, excluding only the unselected choice path. Directed HTTP regressions
reject gaps in flat and branched runs and retain a valid pre-choice prefix.
All 47 directed sequence cases and 2,685 frontend tests pass; the full suite
retains 100% statements, branches, functions and lines globally and in all
129 nonempty source files. Edge.146 below pins this correction; its exact-head
CI, review and installed standalone acceptance remain required.

Edge.146 pins source `f30e775afdcda09ad948220fa005189903fa904a`.
Two direct codeload archives matched SHA-256
`318e73e15ff2266873955397628bd4180003b75308807b94a0b937d2d05bb5eb`.
Two independent locked frontend builds produced the same four UI files, and
two independent wheel builds matched SHA-256
`5048cfe30338a24951e3b68d70de42645fe31e55e8d30aa7c2f61e0f8c3ab8bd`.
All 268 Python files remain byte-identical to Edge.145, and all 272 wheel
files match the pinned manifest. The worktree frontend build and wheel have
the same file hashes and wheel digest. The 11 package and wheel checks pass.
This verifies the candidate bytes, not its exact-head CI or installed journey.

Home Assistant upgraded the isolated App `b116b389_domus_edge` from Edge.145
to `0.0.0-edge.146` after retaining a cold copy of Edge.145. It reported the
new version **running**. Ingress reopened `Domus QA 210 Edge139` with its
synthetic Pantry product, the choice rule's saved revision 2 and enabled
revision 1. Its four earlier completed runs remained in history. Opening the
latest run showed the matching path and its settled task, the skipped alternate
path and the settled common continuation. This was a read-only upgrade and
history check; it did not admit another run or change household data.

Bugbot's review of `22fbd27` found that custom Playwright entry ports started
fixture servers on the requested ports while older browser suites still used
fixed default origins. The entry configuration and every included suite now
use the same two environment-derived origins; the product-metadata suite no
longer has an independent port override. Strict TypeScript checks passed, as
did two native/standalone entry cases and the native product-metadata case
with nondefault ports `56274` and `56275`. The full exact-head browser and
image campaigns and authenticated installed standalone journey remain open.

Bugbot's review of `964643b` found that deleting a focused effect inside a
choice path left keyboard focus behind on a removed button. The branch editor
now focuses the next surviving effect, or its Add wait control when the path
becomes empty. If a surviving or newly added Shopping selector is disabled
while options load, that Add wait control is also the fallback after removal,
reordering or addition. A Chromium regression exercises deletion from the
middle, end and empty paths in both alternatives, plus the disabled selector
fallback. All 48 directed sequence cases and 2,686 frontend tests pass;
statements, branches, functions and lines remain at 100% globally and in all
129 nonempty source files. Strict TypeScript checks pass. The corrected source
still requires an exact installed candidate, CI and review.

Edge.147 pins source `ed07fa796b873a996c1ed831f754463dfd9d5b9c` for the
branch-editor focus correction. Two direct codeload archives matched SHA-256
`ec75760a1e68a600e336d50e0e3c0133f02a8d5ce187e73b4e8081cd7d75465e`.
Two locked frontend builds produced the same four UI files, and two wheel
builds matched SHA-256
`4d931ece2d9550d3d18ddf7b729269c9d09889b28dbc54bcaf5f1a31c2e2e548`.
All 268 Python files remain byte-identical to Edge.146. The candidate
manifest pins the exact 272 wheel files and keeps storage schema 44.
Exact-head package checks, installed Edge and standalone acceptance, CI and
review remain required before merging.

Home Assistant upgraded the isolated App `b116b389_domus_edge` from Edge.146
to `0.0.0-edge.147` after a partial cold backup containing only that App. It
reported the new version running. Ingress retained the synthetic
`Domus QA 210 Edge139` household, its Pantry product, the choice rule's saved
revision 2 and enabled revision 1, and four earlier completed runs. Pressing
Enter on Remove for the sole matching-path task moved focus to Add wait.
Reopening the saved rule discarded that unsaved change and restored both
paths. The same focus behavior passed at 390 × 844 in Spanish; the Add wait
control remained visible and legible. No draft save, run or household write
was submitted.

That Spanish mobile check also exposed the English `Select an option` default
in the empty condition-wrapper selector. The Domus adapter now supplies a
localized prompt to every selector in this sequence editor, leaving the
shared `@vypdev/ha-ui` package unchanged. A Chromium regression verifies all
five visible select states in Spanish and English. All 49 directed sequence
cases and 2,687 frontend tests pass; statements, branches, functions and
lines remain at 100% globally and in all 129 nonempty source files. Strict
TypeScript checks pass. This correction still needs a newly pinned Edge
candidate, exact-head CI and review, and authenticated standalone acceptance.

Edge.148 pins source `002079dff75de76689c7093409cc755dbd6e16b7` for
the localized selector correction. Two direct codeload archives matched
SHA-256 `3736c9ae3844df20f2869b5cfc8c6e5d4489ead81bf66777e86f1e5458116c0a`.
Two locked frontend builds produced the same four UI files, and two wheel
builds matched SHA-256
`2c0b9f8fed507aa6ced5e1431be6a3a6448fb1eb6704294be64ce2df775bb949`.
All 268 Python files remain byte-identical to Edge.147; the manifest pins
the exact 272 wheel files and keeps storage schema 44. All 11 worktree
package and wheel checks passed. `Copilot / Review` and
`Copilot / Verification` passed for pinned head `519beb1`; all historical
findings were reconciled. The exact-head backend job passed in 33m33s.
Frontend passed 209 entry-browser and 85 catalog journeys, with 100% across
all four supported source coverage metrics. Both image qualifications and
authenticated standalone acceptance remain pending.

Home Assistant upgraded the isolated App `b116b389_domus_edge` from Edge.147
to `0.0.0-edge.148` after a partial cold backup containing only that App. It
reported the new version running. Ingress retained the synthetic
`Domus QA 210 Edge139` household, its Pantry product, the choice rule's saved
revision 2 and enabled revision 1, and all four completed runs. The Advanced
choice editor displayed `Elige una opción` for its empty condition-wrapper
selector in Spanish and offered `Todas las condiciones`, `Alguna condición`
and `Negación de la condición` at 390 × 844. The selector and paths remained
usable in the mobile layout. No draft save, new run or household write was
submitted. Authenticated standalone and exact-head image qualification
remain open.

In exact-head CI run `49224924497`, the amd64 image built and its packaged
Chromium campaign passed all 154 household journeys across native and
standalone compositions. The following count assertion still required 150
from the previous test inventory, so the job failed despite zero browser
failures. The workflow now requires the observed 154 with zero unexpected,
skipped or flaky cases. This correction needs a new exact-head CI run; the
failed job does not qualify as an image pass.
