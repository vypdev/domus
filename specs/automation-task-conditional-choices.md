# Add conditional choices to the advanced automation editor

- Status: Draft
- Date: 2026-12-14
- Catalog capability ID: household-automation
- Last verified: not applicable to this prospective increment
- Owners: Domus household product and engineering maintainers
- Scope: Optional advanced editing and one typed conditional choice in the durable sequence engine
- Related issues/PRs: [Domus #210](https://github.com/vypdev/domus/issues/210)
- Required review gates: product UX, architecture, testing, documentation, security/operations
- Open decisions blocking readiness: none identified in the adopted first branch scope

## 1. Executive summary

A rule author can use the advanced editor to choose an action path based on household conditions at a specific point in a sequence. Domus saves one reviewed plan, records one decision per run and shows the chosen and skipped steps in the same history.

## 2. Problem, current behavior, and evidence

A household may need to take a different action after a delay when stock or other condition inputs have changed. The current task and Shopping sequence has one flat step array, and its initial condition only controls whether the run proceeds. The frontend plan and strict backend transport represent Manual, Daily and task approval triggers, conditions, task creation, waits and named-list Shopping requests. The operating model and bounds are documented in the existing task sequence owner. This is a prospective companion.

## 3. Actors, surfaces, and terminology

A member with automation management access edits and reviews a rule in Household settings. The rule grant authorizes each effect. An authorized member or supported trigger initiates a run. A choice is a typed condition and two ordered paths. A continuation is the next common step after the choice. A decision is the durable condition verdict for one admitted run.

## 4. Goals, non-goals, and fixed invariants

| Requirement | Behavior |
| --- | --- |
| SDD-I210-U1-R1 | Simple and optional advanced editing use the same validated plan and saved revisions. A simple view of a branching plan is a non-destructive summary. |
| SDD-I210-U1-R2 | Author and preview one choice with the existing condition language and supported steps. Reject invalid or oversized plans before replacing a saved revision. |
| SDD-I210-U1-R3 | Record the selected path at the decision point, run its effects once under stable identities and continue the common sequence. Preserve path, deadlines and receipts through failure and recovery. |
| SDD-I210-U1-R4 | Keep current scope, grant and stop checks before every new effect. Respect read permissions and report skipped steps and known effects honestly. |
| SDD-I210-U1-R5 | Preserve finite runtime, current and historic flat plans, original requests, and saved and enabled revision fingerprints. Verify supported upgrades, restore and rollback. |
| SDD-I210-U1-R6 | Qualify both languages, narrow and wide layouts, both packaging compositions, both image architectures, and the exact installed Edge candidate. |

This increment covers conditional choices in the existing sequence runner. Additional triggers, effects, nested choices, repetition and parallel execution remain part of the broader roadmap.

## 5. Current versus proposed product journey

| Stage | Current | Proposed | User effect |
| --- | --- | --- | --- |
| Edit | Ordered flat steps | Simple by default with an optional Advanced view | Preserve the same editable draft and review its exact revision. |
| Plan | One initial predicate gates a whole run | Add a choice inside the sequence and preview both paths | See the condition and possible effects before enabling. |
| Run | Advance through the flat steps | Decide once at the choice and run the selected path | Use verified facts at the decision point and retain that verdict. |
| Inspect | Ordered effects and waits | History shows the selected path and skipped steps | Understand what happened and which effects remain. |

```mermaid
flowchart LR
    S[Simple or Advanced editor] --> P[Review and enable one saved revision]
    P --> D[Record the choice at runtime]
    D --> R[Run selected steps]
    R --> C[Continue the sequence and inspect history]
```

Text equivalent. A rule author reviews and enables one saved revision. The worker records the choice when it reaches the condition, runs the selected steps and continues. History provides the decision and known results.

## 6. Functional behavior and state model

The author inserts one choice into the top-level order. The true path contains at least one supported effect or wait. The false path may be empty. A completed path rejoins the next top-level step. The initial sequence condition, if present, retains its established behavior. Preview identifies potential paths and commands without persisting an execution decision.

When an admitted run reaches the choice, evaluate existing authoritative condition inputs at that point. Persist a single decision before releasing any branch action. Use the actual committed verdict to resume an interrupted run. Stable identity must distinguish branch positions even where both alternatives contain similar steps. Use the same rule-owned idempotent commands for effects and absolute deadlines for waits. Show skipped steps separately from completed steps. An invalid target or terminal failure shows prior effects and their inspection links where still authorized.

## 7. User-facing configuration

| Input | Default | Scope and validation |
| --- | --- | --- |
| Editor view | Simple | Advanced is a deliberate edit view, using the same draft and expected revision. |
| Choice | Absent | At most one typed choice in the top-level plan. Use existing AND, OR and NOT language with fixed depth and node limits. |
| Matching path | Unconfigured | Require one or more existing step types before saving a plan with a choice. |
| Alternate path | Empty | An empty alternate simply continues at the next top-level step. |

Count every authored action, wait and condition node, including an alternate that may never run. Preserve the current maximum of 64 semantic nodes, condition depth eight, task-creation limit 32 and 2,592,000-second wait ceiling. Each canonical plan, HTTP command body and browser original-request journal payload must independently fit within 65,536 UTF-8 bytes, counting both alternatives and the common continuation without truncation. Preserve the existing pending admission limits of 100 per rule and 1,000 per household. Continue rejecting unknown versions, unknown actions and unsupported fields before writes.

## 8. Clean Architecture design

The pure domain owns the typed plan, bounds, state and stable path identities. The same application controller owns guarded writes, preview and activation in both views. The sequence application service handles transactional choice, current authority, command receipt recovery and progression. The storage adapter persists the decision and existing run and operation records. Keep display logic and the typed editor in presentation. Use the existing import and architecture rules and exercise the existing domain command through both direct and worker paths.

## 9. UI/UX and content contract

Name both paths in text. Use **If condition matches / Si se cumple la condición** and **Otherwise / Si no se cumple**. Label the optional alternate and continuation without relying on color. Provide add, reorder and remove controls with accessible keyboard and touch interactions. Use the existing shared components. Switching views keeps unsaved local edits. When Simple shows a branching plan it provides **Open Advanced editor / Abrir editor avanzado** and prevents a lossy save. Preserve existing rebase/retry guidance and draft values when a save conflicts. History distinguishes upcoming, selected, skipped, waiting, settled, stopped and unavailable.

## 10. Failure, recovery, and cleanup

Reject invalid preview or save without altering the current saved or enabled revision. An ambiguous save or effect resolves the original operation before considering a new write. A restarted worker uses the durable verdict and original deadlines and receipts. If a grant was revoked, the next effect cannot start. A stopped or failed path keeps observed prior effects. Restore uses the retained proofs at the selected checkpoint and never reapplies a known committed command.

## 11. Security, permissions, and privacy

A rule author needs the existing management permission. Activation checks authorization for every effect the saved plan can reach. The worker rechecks the exact run, active grant, installation, channel, household and target before each new action. Untrusted plan payloads go through the closed schema and budgeting rules. Execute only approved existing effects. Keep task and Shopping references subject to current read access.

## 12. Observability and operational UX

Show the saved and pinned revision, which path was selected, the existing step outcomes and the next supported action. Only the authorized trace exposes condition or effect details. The operator can correlate run, decision and receipt identities using sanitized evidence. Keep pending, unavailable and stopped distinct. A retry updates the same operation view.

## 13. Compatibility, migration, rollout, and rollback

Preserve the accepted document versions and pending original requests. Give branching plans an explicit supported version to avoid old-reader lossy conversion. If storage changes, exercise a genuine immediate predecessor and the independent schema 20 fixture, preserve historical records and verify compatible image and snapshot rollback. Qualify restore before and after the choice and after a committed effect. Use existing release controls and Edge candidate authority.

## 14. Testing strategy and numeric budget

| Area | Minimum distinct cases | Behaviors/risks covered |
| --- | ---: | --- |
| Editing and UX | 2 | Shared revision and non-destructive view switching |
| Validation and preview | 2 | Bounds, existing authorizations and no preview effects |
| Choice and durability | 3 | Both paths, persistent verdict, race and restart |
| Permissions and control | 2 | Scope, revoke and stop |
| Compatibility | 1 | Legacy and upgrade/restore formats |
| Error and delivery | 2 | Partial/unavailable and exact installed candidate |
| Total | 12 | Unique scenarios |

| Case ID | Area | Requirements | Scenario |
| --- | --- | --- | --- |
| SDD-I210-U1-C21001 | Editing and UX | SDD-I210-U1-R1 | A new rule defaults to Simple. A flat rule opened in Advanced retains its saved revision and semantics. Switching views alone produces no write. |
| SDD-I210-U1-C21002 | Editing and UX | SDD-I210-U1-R1, SDD-I210-U1-R6 | A branching rule is summarized safely in Simple. A keyboard or touch user can switch, edit, resolve a save conflict and reopen the same draft in either locale. |
| SDD-I210-U1-C21003 | Validation and preview | SDD-I210-U1-R2 | Invalid type, extra field, excess depth/nodes/effects and invalid wait are rejected without replacing the saved revision. Count both paths. |
| SDD-I210-U1-C21004 | Validation and preview | SDD-I210-U1-R2 | Preview shows both possible ordered paths and the outcome of the sampled condition without changing rule, run, task or Shopping state. |
| SDD-I210-U1-C21005 | Choice and durability | SDD-I210-U1-R3 | Verify true and false outcomes, including an empty alternate. In every completed run only selected effects occur and the shared continuation runs once. |
| SDD-I210-U1-C21006 | Choice and durability | SDD-I210-U1-R3 | Observe changes before and after the choice following a durable wait. Evaluate at the checkpoint and keep the committed verdict when inputs later change. |
| SDD-I210-U1-C21007 | Choice and durability | SDD-I210-U1-R3, SDD-I210-U1-R5 | Race workers and replay around the choice and first effect, restart during a branch wait and restore across the choice. Recover one verdict, deadline and receipt per identity. |
| SDD-I210-U1-C21008 | Permissions and control | SDD-I210-U1-R4 | Prevent cross-source access and activation of a branch whose effects are unauthorized. Reduce historical links according to current permission. |
| SDD-I210-U1-C21009 | Permissions and control | SDD-I210-U1-R4 | Stop or revoke while a branch is pending. No new effect starts, a committed effect remains and re-enable does not revive that run. |
| SDD-I210-U1-C21010 | Compatibility | SDD-I210-U1-R5 | Keep exact legacy documents, drafts, controls, old pending originals and trace. If storage changes, prove both migration inputs and compatible restore and rollback. |
| SDD-I210-U1-C21011 | Error and delivery | SDD-I210-U1-R3, SDD-I210-U1-R4 | A branch action fails after one has committed. History shows chosen and skipped steps, retained effects, failure and the permitted recovery. |
| SDD-I210-U1-C21012 | Error and delivery | SDD-I210-U1-R6 | Verify default view, conditional edit, preview, activation and trace in both locales and layouts, both compositions and architectures with the exact Edge candidate. |

Maintain 100% first-party line and branch coverage under existing gates. Use deterministic inputs, real commits and synthetic installed households. Repeats across languages, modes and CPUs are verification of the same distinct cases.

## 15. Documentation and discoverability

| Path | Change |
| --- | --- |
| specs/automation-task-conditional-choices.md | create |
| docs/user-guide.md | update |
| specs/catalog.json | update |
| docs/roadmap.md | update |

Document view switching, both paths, limits, authorization, exact history states and recovery in the existing guide. Map each case to its running test or exact installed observation.

## 16. Acceptance scenarios

1. Switch an ordinary saved draft into Advanced and preserve its semantics. Open a branching draft in Simple, return to Advanced and edit without discarding data.
2. Reject invalid drafts and verify that preview has no effects.
3. Exercise both outcomes and a branch wait, concurrent retry, restart and restore. Verify the actual decision, skipped steps and common continuation.
4. Revoke authority and stop at the choice boundary. Inspect the results with present and removed read permissions.
5. Verify the legacy formats, original operations and the two migration inputs if needed. Qualify the exact candidate end to end.

## 17. Requirements traceability

| Requirement | Cases |
| --- | --- |
| SDD-I210-U1-R1 | SDD-I210-U1-C21001, SDD-I210-U1-C21002 |
| SDD-I210-U1-R2 | SDD-I210-U1-C21003, SDD-I210-U1-C21004 |
| SDD-I210-U1-R3 | SDD-I210-U1-C21005, SDD-I210-U1-C21006, SDD-I210-U1-C21007, SDD-I210-U1-C21011 |
| SDD-I210-U1-R4 | SDD-I210-U1-C21008, SDD-I210-U1-C21009, SDD-I210-U1-C21011 |
| SDD-I210-U1-R5 | SDD-I210-U1-C21007, SDD-I210-U1-C21010 |
| SDD-I210-U1-R6 | SDD-I210-U1-C21002, SDD-I210-U1-C21012 |

## 18. Implementation sequence

Validate the typed branching plan, then implement the durable choice and stable step progression using existing authority and command boundaries. Connect the two editing views to the same controller. Provide localized usable preview, summary and recorded history. Verify compatibility, storage recovery, coverage and exact runtime and packaging evidence.

## 19. Definition of Done

All twelve cases have authoritative evidence. Both editing views preserve the same reviewed plan and recovery. Authorization, bounds, old operations and replay invariants pass. Exact CI, review, Branch Sync and installed Edge pass before merge. Verify the destination commit and issue closure after merge.

## 20. References and decisions

- [Domus #210](https://github.com/vypdev/domus/issues/210)
- [Household automation](household-automation.md) retains the broader editor and engine contract.
- [Durable task sequences](automation-task-sequences.md) and [approval triggers](automation-task-approval-sequences.md) retain their requirements and counted cases.
- [Owner decision A10](../docs/decisions.md) adopts both views over one declarative engine.
