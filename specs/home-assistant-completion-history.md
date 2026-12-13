# Show completion history in Home Assistant

- Status: Draft
- Date: 2026-12-13
- Catalog capability ID: home-assistant-surface
- Last verified: pending candidate acceptance
- Owners: Domus household product and engineering maintainers
- Scope: Optional read-only calendar of performed work for one Domus installation
- Related issues/PRs: [Domus #209](https://github.com/vypdev/domus/issues/209)
- Required review gates: product UX, architecture, testing, documentation, security/operations
- Open decisions blocking readiness: none after the retained-title decision. A household administrator must approve the receiving Home Assistant audience before connecting.

## 1. Executive summary

A household can enable a separate Home Assistant calendar that shows when tasks were performed. The calendar reads retained performance events through an independently authorized grant.

## 2. Problem, current behavior, and evidence

The existing native Domus calendar shows only planned work and due markers. Domus already has a protected Performed view with retained cycle identities and actual timestamps. A household that opens Home Assistant Calendar cannot consult those actual times there.

## 3. Actors, surfaces, and terminology

The household administrator authorizes sharing with the receiving Home Assistant audience. The installation operator configures a dedicated grant. The Home Assistant administrator confirms the audience when connecting the integration. A performance is one retained work cycle and carries its original performed instant.

## 4. Goals, non-goals, and fixed invariants

| Requirement | Behavior |
| --- | --- |
| SDD-I209-U1-R1 | Read the same retained performances as the protected Domus calendar. Use one stable UID per cycle and the actual performed instant. |
| SDD-I209-U1-R2 | Provide bounded, read-only history. Give the history a distinct localized label and keep events separate from planned, due and verification activity. |
| SDD-I209-U1-R3 | Require a dedicated default-disabled grant, isolated by installation, channel and purpose, and explicit audience confirmation. |
| SDD-I209-U1-R4 | Preserve entity identity through restart and credential rotation. Distinguish an empty successful result from unavailable data. |
| SDD-I209-U1-R5 | Qualify the exact candidate in installed Ingress and standalone on amd64 and ARM64, using synthetic data and the existing schema. |

## 5. Current versus proposed product journey

| Stage | Current | Proposed | User effect |
| --- | --- | --- | --- |
| Decide to share | Domus can share its schedule. | The household administrator separately authorizes sharing the recorded task title, actual time and opaque completion UID. | Schedule and history audiences can be reviewed independently. |
| Connect | The companion offers the schedule entry. | Select Completion history and acknowledge the authorized audience before the first probe. | See what the receiving Home Assistant users can read. |
| Consult | Actual performance history stays in the protected Domus view. | The native Calendar shows a separate completion history. | Read how and when each retained task cycle was recorded. |

```mermaid
flowchart LR
    A[Authorize the Home Assistant audience] --> B[Configure a dedicated history grant]
    B --> C[Confirm sharing in the companion]
    C --> D[Read actual times in Completion history]
```

The household administrator first approves the receiving audience. The installation operator configures a dedicated history grant. The Home Assistant administrator then confirms sharing in the companion and can open the separate Calendar entry.

## 6. Functional behavior and state model

### 6.1 Happy path

Build one-minute timed markers from retained performed facts, beginning at the exact recorded instant. Use timezone-aware bounds, return only events overlapping the Home Assistant request and order them by actual time and UID. Preserve separate events when an occurrence was reopened and performed again. Keep the stable UID across repeated reads and credential rotation. Use the actual instant even when planned and verified instants differ. Preserve the title retained for the performed work if its task definition is renamed later. A completed range with no matching work returns an empty result.

### 6.2 Alternative paths

When setup cannot reach the source, retain the origin, preserve the selected projection and allow the operator to retry with a valid credential. Reject a rotation that changes the source identity.

### 6.3 State machine

| State | Entered when | User-visible meaning | Recovery |
| --- | --- | --- | --- |
| Disabled | The dedicated digest is absent or the entry has been removed. | History sharing is off. | Review the audience before enabling. |
| Awaiting confirmation | The operator selects Completion history. | Enablement needs confirmation before probing. | Confirm the approved audience or leave setup. |
| Available | A complete authorized read succeeds, including an empty range. | The available result contains all events for the requested interval. | Continue browsing history. |
| Unavailable | A complete authorized read cannot be established. | The current range cannot be shown. | Check the grant and connection, then retry. Existing Domus records remain. |

## 7. User-facing configuration

| Input | Type | Recommended default | Scope and validation |
| --- | --- | --- | --- |
| `ha_completion_history_digest` / `DOMUS_HA_COMPLETION_HISTORY_DIGEST` | Optional SHA-256 digest | Absent | Dedicated to this installation, channel and purpose. Apply changes on restart. |
| Completion history | Home Assistant projection choice | Schedule remains the default | Create a separate config entry for the verified installation and channel. |
| Confirm sharing | Boolean | False | Required before the first history probe. |

Use existing retained work cycles, household time rules and instance information. Return only the stable event UID, actual event time and the title retained for the performed work, with the envelope required for validated range and pagination. Keep performer identities, notes, outcomes and operational data in Domus. This projection does not add persistence or require a schema migration.

## 8. Clean Architecture design

Read the history through the existing private Ingress or standalone HTTPS projection boundary. The grant authorizes only unfiltered performed events in that installation and channel. Use the established 90-day range, page of up to 100 and complete read of up to 1,000 events. Reject incompatible cursors and fail closed on invalid or partial reads. A retained performance remains historical even when recurrence materialization for future planned work is pending. A separate config entry and purpose-specific unique identifier distinguish history from schedule.

## 9. UI/UX and content contract

Offer English and Spanish names, consent and recovery text. Announce the audience and event details before the first probe. Keep the origin and use the credential field to retry a recoverable setup error. Calendar events use the native Home Assistant calendar display. Open Domus when a protected history detail or a change is needed.

## 10. Failure, recovery, and cleanup

Invalid, oversized, denied or unreachable reads make history unavailable. Recover on the next authorized complete range. A successful empty range remains available. Reconfiguration changes the credential or origin for the same installation, channel and projection. Remove the entry to stop reads.

## 11. Security, permissions, and privacy

The grant is disabled by default and isolated from existing Domus grants. Setup describes which users can read the calendar in that Home Assistant instance and which event fields they will see. Only the household administrator can authorize this audience. The receiving Home Assistant controls readership and retention after delivery.

## 12. Observability and operational UX

Return bounded, redacted errors for invalid input, authorization and temporary unavailability. Operator evidence and automated tests use synthetic tasks. Runtime diagnosis keeps the grant and protected details private.

## 13. Compatibility, migration, rollout, and rollback

Configure a dedicated projection digest in the deployment and restart to apply it. Remove the digest and restart to revoke it. Remove the Home Assistant history entry if it is no longer used. Existing installations remain disabled until configured.

## 14. Testing strategy and numeric budget

| Area | Minimum distinct cases | Behaviors/risks covered |
| --- | --- | --- |
| Retained performances | 1 | Actual time and stable UID across repeated cycles |
| Closed projection | 1 | Calendar range, pagination, empty and invalid reads |
| Authorization and audience | 1 | Default denial, isolation and consent |
| Native calendar | 1 | Distinct label, coexistence, availability and rotation |
| Deployment | 1 | Exact Ingress and standalone on both architectures |
| Total | 5 | Distinct behavioral risks |

| Case ID | Area | Requirements | Scenario |
| --- | --- | --- | --- |
| SDD-I209-U1-C20901 | Retained performances | SDD-I209-U1-R1 | Verify the retained title after a later definition rename. Compare actual instants and stable UIDs in repeated cycles including one reopened occurrence. |
| SDD-I209-U1-C20902 | Closed projection | SDD-I209-U1-R2 | Read just the approved event fields in bounded date ranges. Exercise page boundaries, empty success and invalid or incomplete results. |
| SDD-I209-U1-C20903 | Authorization and audience | SDD-I209-U1-R3 | Verify default denial, isolation from other grants and confirmation of the approved audience before the first probe. |
| SDD-I209-U1-C20904 | Native calendar | SDD-I209-U1-R4 | Verify localized setup and labels, schedule coexistence, failure, restoration and stable identity through credential rotation and restart. |
| SDD-I209-U1-C20905 | Deployment | SDD-I209-U1-R5 | Qualify the exact candidate in installed Ingress and standalone on amd64 and ARM64. |

## 15. Documentation and discoverability

| Path | Change |
| --- | --- |
| specs/home-assistant-completion-history.md | create |
| docs/contracts/home-assistant.md | update |
| docs/tasks/ha-completion-history.md | create |
| addon-edge/DOCS.md | update |

## 16. Acceptance scenarios

1. Given the same occurrence was performed, reopened and performed again, both events retain their own actual time and stable UID. Retain the recorded title after a later definition rename.
2. Given a valid bounded range, show its complete paginated results or empty success. Invalid, oversized or incomplete data yields unavailable.
3. Given history sharing is disabled, unconfirmed or configured for another source, return no history. Confirmed access uses only the dedicated grant before its first read.
4. Given schedule and history coexist in either locale, both have distinct labels and identities. On restart or same-source rotation, recover history under its existing ID.
5. Given the exact Edge candidate, repeat the authorized, denied, empty and recovered history reads through packaged Ingress and standalone on AMD64 and ARM64.

Use synthetic households and record the exact runtime and packaging evidence. Run the existing schedule regressions and keep coverage of first-party code complete.

## 17. Requirements traceability

| Requirement | Cases |
| --- | --- |
| SDD-I209-U1-R1 | SDD-I209-U1-C20901 |
| SDD-I209-U1-R2 | SDD-I209-U1-C20902 |
| SDD-I209-U1-R3 | SDD-I209-U1-C20903 |
| SDD-I209-U1-R4 | SDD-I209-U1-C20904 |
| SDD-I209-U1-R5 | SDD-I209-U1-C20905 |

## 18. Implementation sequence

Qualify selection and formatting through the existing application query. Add independent purpose wiring, projection and companion setup. Verify the consent and history lifecycle through both package compositions.

## 19. Definition of Done

Record the exact-head CI and review and the qualified Edge candidate. Confirm the destination revision and Branch Sync. Preserve coverage and verify the existing schedule calendar contract.

## 20. References and decisions

- [Home Assistant surface](home-assistant-surface.md) owns the broader contract and retains its prior case inventory.
- [Home Assistant entity contract](../docs/contracts/home-assistant.md#entities) defines the separate completion-history projection.
- [Native calendar guide](../docs/tasks/ha-calendar.md) describes the existing schedule and its audience.
- [Home Assistant calendar entity contract](https://contributors.home-assistant.io/core/entities/calendar/) defines event overlap, required fields and ordering.
