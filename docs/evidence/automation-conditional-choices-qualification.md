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
paths have a regression test. The next installed candidate must confirm that
recovery clears the journal and the otherwise path completes.
