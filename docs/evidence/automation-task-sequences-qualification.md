# Durable task sequence qualification

The [task sequence specification](../../specs/automation-task-sequences.md) owns
the case identifiers below. This record maps them to assertions and tracks
delivery evidence as it becomes available.

| Cases | Assertions and evidence |
|---|---|
| C01–C04 | [Versioned definitions](../../tests/backend/test_automation_sequences.py) cover exact legacy hashes, closed types, plan limits and Unicode. The [browser transport cases](../../frontend/tests/automation-sequences.test.ts) exercise the larger request journal and validate the bound plan. |
| C05, C06, C14 | [Execution cases](../../tests/backend/test_automation_sequence_execution.py) check read-only preview, the terminal false decision, and inventory changes during a wait after the first task. |
| C07, C08, C09, C10 | The execution cases race duplicate admissions, compare exact receipts and approved local times, skip unadmitted offline times, adopt new timing, and preserve the enabled revision after a draft edit. |
| C11, C12, C13 | The execution and [transition cases](../../tests/backend/test_automation_sequence_progress.py) fill the real 100 and 1,000-run queues, count waiting runs, rotate independent work, and verify zero-duration and clock movement. |
| C15, C16, C17 | The execution cases race two task writers, lose a reply after commit, interrupt the writer before cursor commit, and reopen storage before and after the saved wait deadline. |
| C18 | The browser transport retains the original operation when a current read fails. History distinguishes a retained task reference from a link to a current task. |
| C19, C21 | [Migration tests](../../tests/backend/test_automation_sequence_migration.py) use the genuine schema-41 Edge.118 and schema-20 inputs. An injected late migration error preserves the original bytes. [Packaged compatibility](../../tests/containers/test_app_compatibility.py) requires the exact predecessor image to refuse newer data and exercise matching rollback. |
| C20 | The execution cases activate restore candidates before and during a wait, reconcile a historical terminal proof, verify current and archived task references, and roll back to the compatible checkpoint. The [storage integrity cases](../../tests/backend/test_automation_sequence_integrity.py) reject divergent controls, records and proofs. |
| C22–C26 | The execution cases separate rule-owned authority from the human admission, reject foreign scopes and stale grants, race task effects against stopping, and prove that re-enable admits new work without reviving stopped runs. |
| C27, C28 | [Protected HTTP](../../tests/backend/test_automation_sequence_http.py), [legacy draft storage](../../tests/backend/test_automation_draft_storage.py) and [legacy Daily execution](../../tests/backend/test_daily_automation_execution.py) exercise both compositions and original predecessor formats. |
| C29, C30, C33 | The browser transport cases arbitrate the three legacy journals and the version-3 journal, keep pending bytes for recovery, replay only a confirmed missing original, and retire private state after access denial. |
| C31, C32 | The [browser journey](../../frontend/tests/e2e/automation-sequences.spec.ts) exercises keyboard and 390-pixel touch editing, reviewed enablement, lost replies and reopened waits. The browser transport cases exercise explicit stop, retained effects, focus and unavailable links. |
| C34–C36 | These remain delivery gates. Use the exact source coverage and CI reports, substantive review, both packaged-image results, installed Edge and standalone evidence, then destination CI and Branch Sync. |

Both locally built runtime images at source
`3002855d951997b93109ced9078e51185236fc65` passed the
[packaged worker restart case](../../tests/containers/test_automation_sequences_image.py)
in Ingress and standalone. Each run retained the stored deadline, created two
tasks once each and joined its worker on shutdown. The local amd64 image ran
under emulation. The CI and installed-candidate gates apply to the final source.

The [Edge.128 artifact](../../addon-edge/artifact.json) pins immutable source
`90d8d1343828b8139e26a9803d631d6bfcfa84b4`. The [candidate record](automation-task-sequences-qualification.json)
identifies that source, the wheel digest and the compiled browser assets.

Edge.119 through Edge.122 each exercised installed Home Assistant Ingress and
standalone with Home Assistant authentication. After a Domus restart, each run
used its original wait deadline and created its two tasks once. Edge.122 also
saved and reopened a draft with a nested stock condition in Ingress.

Edge.123 preserved local edits after a competing save in installed Ingress.
A new run kept its saved deadline across restart and showed three settled steps
and two task links.

Edge.124 keeps the recurring task template priority menu open during a
task-list refresh. The [Chromium regression](../../frontend/tests/task-template-component.test.ts)
failed before the fix and passed afterward. The original Spanish touch journey
also passed three times in each composition in the local source campaign.
The initial Edge.124 ARM64 campaign passed 90 real-image and 146 packaged
Chromium cases. The source-browser shopping rename assertion was stabilized
by reading the real upstream reply before forwarding it to Chromium.

Edge.125 shows the exact UTC offset and clock-change resolution for reviewed
daily sequence times, including confirmation before enabling or adopting one.
The [Chromium regression](../../frontend/tests/automation-sequences.test.ts)
failed with indistinguishable repeated-hour values in English and Spanish
before the fix. The updated 2,657-test Chromium campaign passed with full
statement, function, line and branch coverage. Four further Chromium journeys
used the exact wheel and a disposable clock-change household to adopt the
second occurrence in both compositions and languages.

Edge.126 uses the active theme's text color for the confirmation close icon.
The exact wheel passed the four clock-change journeys with measured icon
contrast of 14.6:1 in light mode and 14.2:1 in dark mode. The same journeys
confirmed that the selected occurrence persisted after a reload.
The 2,658-test frontend campaign covered both retention after temporary proof
loss and retirement when another verified installation or subject takes over
the tab, as required by the [entry journal contract](../../specs/household-entry-interface.md).
The prior source-browser campaign reached case 197 of 201 before the 20-minute
global cutoff. The source suite now has 25 minutes for its full inventory with
the same individual deadlines and zero retries.

Edge.127 clears the unavailable notice when a read succeeds and preserves the
current write result. The regression failed before the fix. The updated 2,659
frontend tests passed with full statement, function, line and branch coverage.
In four Chromium journeys with the exact installed wheel and disposable Home
Assistant fixtures, a lost admission response was recovered and the pending
wait survived a runtime restart. Each run retained its original deadline and
first operation, cleared the notice after a successful read retry, and showed
both tasks exactly once after refreshing the task list. The four clock-change
journeys also passed against this wheel.
In four additional Edge.127 Chromium journeys, restoring a snapshot from
during the wait preserved the deadline and terminal receipts. The first task
remained current and the later task stayed in history without being recreated.
Five installed-wheel backend cases also passed restore and rollback checks.

Edge.128 keeps a daily sequence readable and allows disablement at the latest
supported instant. Proposed and adoption times are unavailable at that boundary.
The regression exercised the real planner and confirmed that the approved state
remains readable before disablement. Exact-source CI, review and installed
Edge.128 acceptance remain delivery gates.

## Shopping requests from sequences

[Domus #199](https://github.com/vypdev/domus/issues/199) extends the sequence
qualification with a versioned Shopping step. The [owning specification](../../specs/automation-task-sequences.md#shopping-request-action-from-an-automation-sequence)
defines the action and its traceable cases.

| Cases | Assertions and evidence |
|---|---|
| C37 | [Sequence editor and transport tests](../../frontend/tests/automation-sequences.test.ts) exercise destination and product selection, exact quantities, reviewed grants and invalid drafts. The [Chromium journeys](../../frontend/tests/e2e/automation-sequences.spec.ts) save, enable and run the action with keyboard and touch in English and Spanish. |
| C38, C39 | [Worker and provenance tests](../../tests/backend/test_automation_sequence_shopping.py) check the pinned grant, the current member's permission for new admissions, restart after a wait, and the request's rule, run and operation. [HTTP tests](../../tests/backend/test_automation_sequence_http.py) verify the selected list and unchanged Pantry balance in both compositions. |
| C40, C41 | The worker tests race duplicate advancement and cancellation or disablement against the request. They check rollback on a writer failure and distinct receipts when a new run is admitted. |
| C42 | The worker tests deny a missing destination and limit retained effects to valid request references. The Chromium journeys follow the result to the selected list and open its sources. |
| C43 | The HTTP tests preserve member attribution for the existing manual request, use the standard purchase command for the tracked product and clear the automated request independently. An open purchase and an explicit request retain their separate lifecycles. |
| C44 | [Legacy migration tests](../../tests/backend/test_shopping_unit_migration.py) and [packaged compatibility tests](../../tests/containers/test_app_compatibility.py) cover schema 20, the schema-43 Edge.131 predecessor, and rollback. The worker tests restore checkpoints before and after the effect. Exact PR checks, review and installed Edge acceptance complete this case. |
