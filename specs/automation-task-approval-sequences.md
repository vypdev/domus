# Run a sequence when a selected task is approved

- Status: Draft
- Date: 2026-12-08
- Catalog capability ID: household-automation
- Specification key: automation-task-approval-sequences
- Scope: Task approval admissions in the existing sequence engine
- Related issue: [Domus #195](https://github.com/vypdev/domus/issues/195)
- Prior specification: [Run task automation sequences with durable waits](https://github.com/vypdev/domus/blob/develop/specs/automation-task-sequences.md)

## 1. Executive summary

An authorized household member can enable a sequence that starts when a selected task definition receives a new approved verification. The existing sequence engine runs the approved task-creation and wait steps and retains their results.

## 2. Problem, current behavior, and evidence

The Manual and Daily rules in the existing task-sequence specification cannot consume task approvals. On develop commit `4da7e723035a8e3be3a59a6ce73cd7fdf6bd9970`, the live lifecycle feed exposes scoped immutable verification facts. Source probes showed two approvals at one clock reading with different event keys, cycles and positions, and returned 26 approvals in order across four bounded pages. The consumer must prove eligibility, durable admission and recovery.

## 3. Actors, surfaces, and terminology

A rule author manages the automation and chooses a task definition visible under current Tasks access. A task verifier approves a completion through the Tasks surface. The sequence worker consumes committed source facts under its rule-owned grant. A source event key is scoped to the installation, channel and household. The position orders page reads. The current completion cycle records whether that approval remains eligible.

## 4. Goals, non-goals, and fixed invariants

| Requirement | Contract |
|---|---|
| automation-task-approval-sequences-R01 | Authorized authors can select an existing task definition, preview the proposed sequence without effects and review the exact plan before enabling. |
| automation-task-approval-sequences-R02 | Admit only new live approved verifications of the selected definition under the current activation boundary. |
| automation-task-approval-sequences-R03 | Resolve reopening and duplicate delivery in the admission transaction and preserve the original outcome through retry. |
| automation-task-approval-sequences-R04 | Preserve bounded progress and current rule-owned control and grants across admission and steps. |
| automation-task-approval-sequences-R05 | Preserve sequence progress, deadlines and receipts through restart and restore without repeating effects. |
| automation-task-approval-sequences-R06 | Enforce current task access for references and retain permitted run history when source details are unavailable. |
| automation-task-approval-sequences-R07 | Preserve Manual and Daily encodings, receipts and pending originals. Qualify migration and cold rollback if storage changes. |
| automation-task-approval-sequences-R08 | Qualify both languages, both deployment modes, both image architectures, coverage, installed Edge and the verified destination. |

The trigger uses the existing flat task-creation and wait plan. External Home Assistant events and additional action types remain separate increments.

## 5. Current versus proposed product journey

The author chooses the task definition in Household automations, previews which approvals qualify, saves the plan and reviews the exact revision before enabling. The task verifier approves a completion in Tasks. Run history shows the corresponding admission or reopening decision, the steps and the permitted task references.

## 6. Functional requirements and policies

Consider only a live verified fact with an approved cycle snapshot and the selected definition. Capture the activation boundary in the same write transaction as the grant. In the admission transaction verify the current binding and the original occurrence’s current approved cycle. Reopening before admission records a terminal skip. A later cycle can qualify separately. An already admitted run keeps the existing stop, permission and receipt semantics. A saved draft does not replace the enabled revision.

## 7. Data, identities, and state transitions

Store the stable task definition identifier in a distinct typed trigger format and keep Manual and Daily plan documents byte-stable. Identify an approval outcome by the scoped source event key and rule. Persist the original admission or skip in the same transaction as the corresponding run or consumer progress. The sequence continues to use its existing step identities and wait deadlines. A page position never substitutes for the event key.

## 8. Architecture and ownership

Reuse the task-definition read contract and validated lifecycle stream. Compose approval admissions alongside the existing Manual and Daily worker. The application orchestrates checks and transactions. Domain types enforce scope, state and parse invariants. The storage adapter persists progress and proof. Presentation uses the existing accessible controls. Keep the sequence worker and the owning task use case as the only execution path.

## 9. UX, interaction, and accessibility

Show the selected task by visible name while binding its stable definition. Explain that explicit approval is required and show the approved plan and task scope before enabling. Clearly distinguish queued, waiting, settled, reopened-before-admission and denied outcomes. Exercise keyboard and touch, English and Spanish, narrow layouts and visible focus within both product compositions.

## 10. Failures, retries, and recovery

Resolve an original receipt before considering a new admission. Queue limits or transient storage failures leave the earliest undecided event eligible for retry. Continue bounded independent work. Restore before and after the original admission and reconcile retained evidence without reissuing a task action. A historical-only approval remains archival, and the first new live approval after restore can start its own run.

## 11. Security, permissions, and privacy

Check current Tasks read access at source selection, preview, save and enable. The existing automation management grant and current task-creation permission govern enabling task-producing plans. The worker acts only within the installation, channel, household and current rule grant. Reduce source links to safe unavailable state when current access cannot be verified, while retaining other authorized facts.

## 12. Observability and operational UX

Retain the source outcome, scoped event key, pinned revision and existing execution trace. Distinguish capacity, runtime unavailable, stale grant and reopening. Display safe task references only when current access allows them. A skipped event records the reason without creating steps or task writes.

## 13. Compatibility, migration, rollout, and rollback

Keep current Manual and Daily formats and ready-to-replay client originals. If storing a new format requires a schema change, verify migration from the actual previous schema and schema 20, validate restored data and keep the previous app and its matching cold data for rollback. Older binaries must reject unsupported state before mutation.

## 14. Testing strategy and numeric budget

Cover all thirteen acceptance cases below. Reuse existing bounded page sizes, the current 100 unfinished runs per rule and 1,000 per household queue gates, and existing sequence budgets. Test both commit orders for reopening, full queues, distinct live and archived events, restart, restoration and concurrent replay. Maintain 100% global and per-file coverage and validate actual amd64 and ARM64 images and the immutable installed Edge candidate.

## 15. Documentation and discoverability

Link this companion under the household automation owner. Document how to choose a task, preview, enable, inspect skips, stop remaining work and recover a request. Map every acceptance case to verified evidence before closing the issue.

## 16. Acceptance scenarios

| Case ID | Requirement IDs | Acceptance case |
|---|---|---|
| automation-task-approval-sequences-C01 | automation-task-approval-sequences-R01 | An author with current Tasks read and automation management permissions can choose one task definition and review the new trigger before enabling. Preview has no effects. |
| automation-task-approval-sequences-C02 | automation-task-approval-sequences-R02 | A new approved verification of the selected definition starts one sequence. Completion, rejection, other definitions and historical-only events do not start a sequence. |
| automation-task-approval-sequences-C03 | automation-task-approval-sequences-R02 | Only approvals committed after the grant are eligible, including when enablement and approval have the same timestamp. A later draft does not change the enabled revision. |
| automation-task-approval-sequences-C04 | automation-task-approval-sequences-R03 | When reopening commits before admission, the old approval records a skip. A later approved cycle of the same definition is eligible. |
| automation-task-approval-sequences-C05 | automation-task-approval-sequences-R03, automation-task-approval-sequences-R04 | When admission commits before reopening, the original run and its receipt retain the existing control and stop rules. |
| automation-task-approval-sequences-C06 | automation-task-approval-sequences-R03 | Concurrent workers, duplicate delivery and retry keep one admission or skip receipt per event and rule. |
| automation-task-approval-sequences-C07 | automation-task-approval-sequences-R04 | Queue capacity and page limits preserve the earliest undecided approval while independent work progresses. |
| automation-task-approval-sequences-C08 | automation-task-approval-sequences-R04 | Disablement, replacement and revocation serialize with admission and step execution. A fresh grant cannot restart earlier work. |
| automation-task-approval-sequences-C09 | automation-task-approval-sequences-R05 | Restart during a wait retains the original deadline, task receipt and single subsequent effect. |
| automation-task-approval-sequences-C10 | automation-task-approval-sequences-R05 | Restoring before or after admission reconciles current and historical receipt evidence and keeps the first new source approval eligible. |
| automation-task-approval-sequences-C11 | automation-task-approval-sequences-R06 | Current access controls task definition choices and source links. Run history keeps the other permitted facts if a task reference is unavailable. |
| automation-task-approval-sequences-C12 | automation-task-approval-sequences-R07 | Existing Manual and Daily encodings, receipts and pending originals remain compatible. Qualify migration and cold rollback if storage changes. |
| automation-task-approval-sequences-C13 | automation-task-approval-sequences-R08 | Ingress and standalone cover the authored trigger, preview, review and history in English and Spanish with keyboard and touch. Both container architectures and the exact installed Edge candidate pass. |

## 17. Requirements traceability

| Requirement ID | Case IDs |
|---|---|
| automation-task-approval-sequences-R01 | automation-task-approval-sequences-C01 |
| automation-task-approval-sequences-R02 | automation-task-approval-sequences-C02, automation-task-approval-sequences-C03 |
| automation-task-approval-sequences-R03 | automation-task-approval-sequences-C04, automation-task-approval-sequences-C05, automation-task-approval-sequences-C06 |
| automation-task-approval-sequences-R04 | automation-task-approval-sequences-C05, automation-task-approval-sequences-C07, automation-task-approval-sequences-C08 |
| automation-task-approval-sequences-R05 | automation-task-approval-sequences-C09, automation-task-approval-sequences-C10 |
| automation-task-approval-sequences-R06 | automation-task-approval-sequences-C11 |
| automation-task-approval-sequences-R07 | automation-task-approval-sequences-C12 |
| automation-task-approval-sequences-R08 | automation-task-approval-sequences-C13 |
