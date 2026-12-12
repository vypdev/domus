# Show household attention in Home Assistant

- Status: Draft
- Catalog capability: home-assistant-surface

## 1. Executive summary

**Executive summary**

Add the initial read-only `binary_sensor.domus_attention_required` to the Home Assistant surface. It gives an explicitly authorized audience one bounded signal when pending overdue tasks or products below their replenishment minimum need attention. A successful empty read means off; a failed, disconnected, or unauthorized read means unavailable, never clear.

```text
Confirm the receiving audience -> read one scoped Domus snapshot -> show on with ordered reason codes, off when empty, or unavailable on failure
```

This is a prospective companion to the retained contract and cases in `specs/home-assistant-surface.md`; its requested entity is also listed in `docs/contracts/home-assistant.md`.

## 2. Problem, current behavior, and evidence

**Problem, current behavior, and evidence**

**Problem.** Home Assistant users need one alert for these two actionable household conditions without exposing records or combining separate observations themselves. Names, counts, identifiers, household details, and points remain outside this projection.

**Current behavior.** The selected contract lists `binary_sensor.domus_attention_required` as a bounded-reason-code entity, but that contract statement does not establish an implemented entity. The retained deadline sensor owner describes deadline projections, and the surface owner describes separate low-stock and points projections. This companion specifies the initial attention behavior; implementation and installed acceptance are prospective.

**Evidence and limits.** `docs/contracts/home-assistant.md` names the entity and limits it to bounded reason codes. `specs/home-assistant-deadline-sensors.md` records the existing Overview deadline semantics and identifies `backend/src/domus/application/task_queries.py` and `_overview_deadline_groups` as their source; it does not establish attention-sensor acceptance. `specs/home-assistant-surface.md` specifies Pantry parity using active products, available stock after reservations, and a strict below-minimum comparison. The issue requests one scoped snapshot, ordered reasons, separate grant and audience confirmation, honest unavailable handling, stable identity, English and Spanish setup/recovery, and installed acceptance across both compositions and architectures. No implementation or installed acceptance is claimed here.

## 3. Actors, surfaces, and terminology

**Actors, surfaces, and terminology**

The Home Assistant operator enables the projection and confirms who can read entities on the receiving instance. Household members are the people whose actionable conditions may contribute; the entity does not identify them. The Domus companion obtains the scoped read and Home Assistant presents the binary sensor and its bounded reason codes to dashboards or automations.

“Pending overdue tasks” follows Domus’s existing deadline and time policies. “Low-stock products” means active products with available stock after reservations strictly below their replenishment minimum; equality is normal. “Reason code” is one of the fixed values `overdue_tasks` or `low_stock_products`, in that order. “Unavailable” means the projection cannot establish a current result, not that no attention is needed. The receiving Home Assistant entity audience includes anyone permitted to read those entities; dashboard visibility does not narrow that audience, as documented by the retained sharing policy in `specs/home-assistant-surface.md`.

## 4. Goals, non-goals, and fixed invariants

**Goals, non-goals, and fixed invariants**

**Goals.** Derive both conditions from one scoped Domus snapshot while reusing existing deadline and Pantry logic. Return only the ordered reason codes `overdue_tasks` and `low_stock_products`, with no names, counts, record identifiers, household details, or points. Turn the entity on when at least one reason exists, off only after a successful empty read, and unavailable with no current reasons after a failed read. Preserve entity identity across refresh, restart, and credential rotation; localize setup, naming, and recovery in English and Spanish. Verify installed behavior against the exact image in standalone and packaged Ingress on amd64 and ARM64, including empty, both-reason, each-single-reason, recovery, authorization isolation, and same-instance credential reconfiguration.

**Non-goals.** This increment does not change calendar, gateway, service, generic rule-engine, or persistence behavior; expose task or product records; or replace the separate existing projection grants, states, and identities.

**Fixed invariants.** Enable access only through a dedicated installation- and channel-bound grant and explicit audience confirmation. Keep authorization scoped to this projection and preserve the existing owners’ contracts and cases in `specs/home-assistant-surface.md`, `specs/home-assistant-calendar.md`, `specs/home-assistant-deadline-sensors.md`, `specs/home-assistant-todo-list.md`, and `specs/home-assistant-family-points-balance.md`. Disconnection or loss of authorization must never be reported as a successful clear state.

| Requirement | Behavior |
| --- | --- |
| SDD-I205-U1-R1 | Derive attention from pending overdue tasks and products whose available stock is below the replenishment minimum, reading both conditions in one scoped Domus snapshot and reusing existing deadline and Pantry logic. |
| SDD-I205-U1-R2 | Return only the ordered reason codes overdue_tasks and low_stock_products; expose no task or product names, counts, record identifiers, household details, or points. |
| SDD-I205-U1-R3 | Enable the read-only entity only with a dedicated installation- and channel-bound grant and explicit audience confirmation; keep existing projection grants, states, and identities separate. |
| SDD-I205-U1-R4 | Turn the entity on when at least one reason exists, off for a successful empty response, and unavailable with no current reasons when a read fails; a disconnected or unauthorized projection must not report a clear state. |
| SDD-I205-U1-R5 | Keep entity identity stable across refresh, restart, and credential rotation; localize setup, naming, and recovery in English and Spanish. |
| SDD-I205-U1-R6 | Verify installed behavior against the exact image in standalone and packaged Ingress compositions on amd64 and ARM64, including off, both reasons, one reason, recovery, authorization isolation, and same-instance credential reconfiguration. |

## 5. Current versus proposed product journey

The existing Home Assistant companion can expose deadline and low-stock information separately, but it does not provide a single attention binary sensor (`docs/contracts/home-assistant.md`). With the new opt-in configured, Home Assistant presents `binary_sensor.domus_attention_required` as one read-only state for two conditions: pending overdue tasks and products whose available stock is below the replenishment minimum. Users can distinguish those conditions through the bounded reason codes and continue to Domus for details or action. The existing surface contract and cases remain owned by `specs/home-assistant-surface.md`.

## 6. Functional behavior and state model

Read both conditions from one scoped Domus snapshot. Reuse the existing deadline classification and date/time policies, including household date boundaries, and Pantry’s available-stock calculation after reservations. A product at its replenishment minimum is normal; only stock below that minimum qualifies. Return only the ordered reason codes `overdue_tasks` and `low_stock_products`. Do not include names, counts, record identifiers, household details, or points.

A successful snapshot with at least one reason sets the binary sensor on; a successful empty snapshot sets it off. A failed read, or a disconnected or unauthorized projection, sets it unavailable and exposes no current reasons; it must never be treated as clear. A later successful read restores the state. Keep entity identity stable through refresh, restart, and same-source credential rotation. Keep this projection’s grant, state, and identity separate from existing projections.

## 7. User-facing configuration

Enable the entity only through a dedicated grant bound to the Domus installation and channel, with explicit confirmation of the receiving Home Assistant audience. Explain during setup that Home Assistant users who can read the entity may see its state and reason codes. Preserve existing projection credentials and entries when configuring, rotating, or removing this grant. Provide setup, entity naming, and recovery guidance in English and Spanish.

## 8. Clean Architecture design

The application read should obtain both conditions in one scoped snapshot and reuse the existing deadline and Pantry logic; it must not introduce a separate rule engine or persistence. The transport authenticates the dedicated installation- and channel-bound grant and returns only the bounded ordered reason codes. The Home Assistant adapter maps a successful nonempty response to on, a successful empty response to off, and read or authorization failure to unavailable without current reasons. Keep transport and projection authorization isolated from existing grants, and retain the entity’s source identity during refresh and same-source reconfiguration.

## 9. UI/UX and content contract

Expose one read-only `binary_sensor.domus_attention_required`. Its state is on when the successful scoped snapshot contains `overdue_tasks`, `low_stock_products`, or both; it is off only after a successful empty response. When unavailable, show no current reasons. Give the entity an accessible name and textual state so meaning does not depend on color or icon. Keep its attributes limited to the ordered reason codes `overdue_tasks` and `low_stock_products`; do not expose names, counts, record identifiers, household details, or points. A dashboard or automation can use the single state and reason codes; people inspect and act on the underlying records in Domus. Localize setup, naming, and recovery in English and Spanish, using the existing Home Assistant surface’s locale behavior as retained in `specs/home-assistant-surface.md`. Deadline classification follows `specs/home-assistant-deadline-sensors.md`; low-stock classification uses available stock after reservations and its replenishment minimum, as described in `specs/home-assistant-surface.md` and `specs/home-assistant-todo-list.md`.

## 10. Failure, recovery, and cleanup

A successful empty snapshot means off; it is distinct from a failed, partial, disconnected, or unauthorized read, which means unavailable with no current reasons. Never retain or present cached reasons as current after a failed read, and never translate failure into a clear state. A later successful refresh restores the correct on or off state while preserving entity identity. Reconfiguration with a replacement credential must apply to the existing entity; revocation or loss of authorization makes the projection unavailable. Stop scheduled refresh work and detach owned listeners when the Home Assistant entry unloads. Recovery guidance must identify the impact, safe cause, operator action, and retained state, without including credential material or household records.

## 11. Security, permissions, and privacy

Enable the projection only through a dedicated grant bound to the Domus installation and channel, with explicit confirmation of the receiving Home Assistant audience. Keep this grant and its authorization separate from existing projection grants, states, and entity identities; it must authorize only the attention read. Use the same protected Home Assistant access boundaries retained in `specs/home-assistant-surface.md`; do not substitute a human session, another projection credential, or a Supervisor credential. Read both attention conditions in one scoped Domus snapshot, reusing existing deadline and Pantry logic. Return only the ordered reason codes `overdue_tasks` and `low_stock_products`. Do not disclose task or product names, counts, record identifiers, household details, or points in entity state, attributes, diagnostics, or logs. The receiving Home Assistant instance controls readership of its state and history.

## 12. Observability and operational UX

Home Assistant state is the operational signal: on with the bounded reason codes means at least one condition was found; off means a successful read found none; unavailable means the current result cannot be trusted. A disconnected or unauthorized projection must never appear clear. Provide only sanitized failure categories needed to distinguish authorization, connectivity, and invalid-read recovery; omit credentials, record content, counts, and complete credential-bearing URLs. Keep refresh bounded and coordinated around the single snapshot, and cease refresh work on unload. No telemetry leaves the installation by default, consistent with `specs/home-assistant-surface.md`.

## 13. Compatibility, migration, rollout, and rollback

Preserve existing Home Assistant projection grants, entity states, and identities when adding this separately opted-in entity. Its identity remains stable through refresh, restart, and credential rotation; a different installation or channel remains isolated by the dedicated grant. A successful empty read, unavailable failure state, recovery, and audience/grant boundaries must behave consistently in standalone and packaged Ingress compositions on amd64 and ARM64, against the exact image under test. Installed acceptance also covers both reasons together, either reason alone, authorization isolation, and same-instance credential reconfiguration. These are required future verification outcomes, not evidence that the implementation or tests already exist or have passed. No existing projection is to be migrated or silently granted access by enabling this feature.

## 14. Testing strategy and numeric budget

### 14. Testing strategy and numeric budget

Plan at least five distinct acceptance cases, one for each defined case identity; this is a minimum, not a claim of completeness or execution. Cover deadline classification and date boundaries against Domus policy; available Pantry stock after reservations and the exact replenishment minimum; dedicated-grant, audience-confirmation, authorization-isolation, and unavailable behavior; recovery, stable identity, credential reconfiguration, and English and Spanish content; and installed behavior against the exact image in standalone and packaged Ingress on amd64 and ARM64. The installed acceptance must exercise off, both reasons together, each reason alone, recovery, authorization isolation, and same-instance credential reconfiguration. Use deterministic time and controlled source responses for boundary and failure checks. The immutable owners `specs/home-assistant-surface.md`, `specs/home-assistant-deadline-sensors.md`, and `specs/home-assistant-todo-list.md` retain their existing contract and cases; this companion adds only its own acceptance coverage. These are planned criteria, not executed tests or evidence of installed behavior.

| Area | Minimum distinct cases | Behaviors/risks covered |
|---|---:|---|
| deadline behavior | 1 | Observable scenarios in the case inventory. |
| Pantry stock behavior | 1 | Observable scenarios in the case inventory. |
| authorization and projection failures | 1 | Observable scenarios in the case inventory. |
| identity, localization, and recovery | 1 | Observable scenarios in the case inventory. |
| installed acceptance | 1 | Observable scenarios in the case inventory. |
| Total | 5 | Distinct inventory cases; repeated executions do not add cases. |

| Case ID | Area | Requirements | Scenario |
| --- | --- | --- | --- |
| ha-attention-C01 | deadline behavior | SDD-I205-U1-R1, SDD-I205-U1-R2 | Verify overdue task attention follows existing Domus date and time policies and date boundaries; expose overdue_tasks without task details. |
| ha-attention-C02 | Pantry stock behavior | SDD-I205-U1-R1, SDD-I205-U1-R2 | Verify available stock after reservations triggers low_stock_products only below the replenishment minimum, with stock exactly at the minimum normal; verify reason transitions. |
| ha-attention-C03 | authorization and projection failures | SDD-I205-U1-R3, SDD-I205-U1-R4 | Verify dedicated grant and explicit audience confirmation boundaries, authorization isolation, and that failed reads or disconnected or unauthorized projections are unavailable with no current reasons, never clear. |
| ha-attention-C04 | identity, localization, and recovery | SDD-I205-U1-R4, SDD-I205-U1-R5 | Verify state recovery, stable identity across refresh, restart, and credential rotation, same-instance credential reconfiguration, and English and Spanish setup, naming, and recovery. |
| ha-attention-C05 | installed acceptance | SDD-I205-U1-R1, SDD-I205-U1-R2, SDD-I205-U1-R3, SDD-I205-U1-R4, SDD-I205-U1-R5, SDD-I205-U1-R6 | Against the exact image in standalone and packaged Ingress on amd64 and ARM64, verify off, both reasons, each reason alone, recovery, authorization isolation, and same-instance credential reconfiguration. |

## 15. Documentation and discoverability

### 15. Documentation and discoverability

Document the opt-in read-only entity setup and recovery in English and Spanish. Explain the dedicated installation- and channel-bound grant, explicit confirmation that the receiving Home Assistant audience may see the shared attention state, the two ordered reason codes, and the distinction between off after a successful empty read and unavailable after a failed, disconnected, or unauthorized read. State that the entity reveals no names, counts, record identifiers, household details, or points, and that its identity remains stable through refresh, restart, and credential rotation. Cross-reference the retained integration and projection contracts in `specs/home-assistant-surface.md`, `specs/home-assistant-deadline-sensors.md`, `specs/home-assistant-todo-list.md`, and the entity contract in `docs/contracts/home-assistant.md`. The target `specs/home-assistant-attention.md` is a prospective create declaration. Publication requires the specification to satisfy the required format, internal and cross-document consistency to be checked, and reciprocal catalog ownership, paths, and evidence to agree with the generated view. The concrete invocation and prerequisites for those publication checks remain unverified; no documentation-link check substitutes for them.

| Path | Change |
| --- | --- |
| specs/home-assistant-attention.md | create |

[specs/home-assistant-attention.md](home-assistant-attention.md)

## 16. Acceptance scenarios

### 16. Acceptance scenarios

1. Given pending overdue tasks classified by the existing Domus deadline and date policies, when the scoped snapshot is read, then the entity is on with `overdue_tasks` and no task details. Verify timed and date-only boundaries against `backend/src/domus/application/task_queries.py` and its `_overview_deadline_groups` policy, as retained in `specs/home-assistant-deadline-sensors.md`.
2. Given Pantry products with available stock after reservations below their replenishment minimum, when the snapshot is read, then the entity is on with `low_stock_products`; stock exactly at the minimum is normal. Verify reason transitions and reuse of the existing Pantry logic without exposing product details.
3. Given the dedicated installation- and channel-bound grant and explicit audience confirmation, then the read-only projection is authorized only within that boundary. Given a failed read, disconnection, or absent authorization, then the entity is unavailable with no current reasons, never clear; verify the existing projection grants, states, and identities remain isolated.
4. Given a successful empty snapshot, then the entity is off; given either reason, then it is on. Across refresh, restart, credential rotation, and same-instance credential reconfiguration, verify stable identity and recovery. Setup, naming, and recovery are understandable in English and Spanish.
5. Against the exact image in standalone and packaged Ingress on amd64 and ARM64, verify off, both reasons, each reason alone, recovery, authorization isolation, and same-instance credential reconfiguration. These are required installed acceptance observations, not a claim that they have already been performed.

## 17. Requirements traceability

### 17. Requirements traceability

`SDD-I205-U1-R1` is exercised by `ha-attention-C01` and `ha-attention-C02` for the two source conditions and by `ha-attention-C05` for installed behavior. `SDD-I205-U1-R2` is exercised by `ha-attention-C01`, `ha-attention-C02`, and `ha-attention-C05` for bounded reasons and absence of record details. `SDD-I205-U1-R3` is exercised by `ha-attention-C03` and `ha-attention-C05` for grant, audience, and isolation boundaries. `SDD-I205-U1-R4` is exercised by `ha-attention-C03`, `ha-attention-C04`, and `ha-attention-C05` for empty success, failure, and recovery states. `SDD-I205-U1-R5` is exercised by `ha-attention-C04` and `ha-attention-C05` for stable identity, reconfiguration, and localization. `SDD-I205-U1-R6` is exercised by `ha-attention-C05` for exact-image installed acceptance across both compositions and architectures. The entity and bounded reason-code contract is specified in `docs/contracts/home-assistant.md`; the retained owning contract and cases in `specs/home-assistant-surface.md` and the existing projection owners remain unchanged. These mappings describe planned evidence, not completed implementation or test results. Publication also requires the specification to satisfy the required format, internal and cross-document consistency to be checked, and reciprocal catalog ownership, paths, and evidence to agree with the generated view. The concrete invocation and prerequisites for those outcomes remain unverified.

| Requirement | Cases |
|---|---|
| SDD-I205-U1-R1 | ha-attention-C01, ha-attention-C02, ha-attention-C05 |
| SDD-I205-U1-R2 | ha-attention-C01, ha-attention-C02, ha-attention-C05 |
| SDD-I205-U1-R3 | ha-attention-C03, ha-attention-C05 |
| SDD-I205-U1-R4 | ha-attention-C03, ha-attention-C04, ha-attention-C05 |
| SDD-I205-U1-R5 | ha-attention-C04, ha-attention-C05 |
| SDD-I205-U1-R6 | ha-attention-C05 |

## 18. Implementation sequence

1. Confirm the bounded attention contract against the retained `specs/home-assistant-surface.md` owner and the existing deadline, Pantry, and Home Assistant entity contracts. Keep their existing requirements and cases unchanged; implement only the new attention projection.
2. Implement one scoped Domus snapshot that reuses the established overdue-task and Pantry available-stock rules. Return only the ordered reason codes `overdue_tasks` and `low_stock_products`; expose no underlying records or household details.
3. Add the separate installation- and channel-bound read grant and explicit audience confirmation. Keep existing projection grants, states, and identities isolated. Map successful empty reads to off, nonempty reads to on, and failed, disconnected, or unauthorized reads to unavailable with no current reasons.
4. Implement stable entity identity, same-instance credential reconfiguration and recovery, and English and Spanish setup, naming, and recovery content. Update applicable operator documentation and fixtures alongside the behavior.
5. Qualify the exact built image in standalone and packaged Ingress compositions on amd64 and ARM64. Exercise empty, both reasons, either reason alone, recovery, authorization isolation, and same-instance credential reconfiguration. Record observable evidence for each case; the concrete repository invocation and prerequisites for this qualification remain unverified.

## 19. Definition of Done

- [ ] Every new behavior requirement maps to a concrete observable case, and each case covers only the requirements it exercises; preserve all existing owning requirements and cases.
- [ ] A single scoped snapshot applies the established deadline and Pantry logic. The entity exposes only the ordered bounded reason codes, turns on for one or more reasons, turns off only after successful empty data, and becomes unavailable with no current reasons on failed, disconnected, or unauthorized reads.
- [ ] The dedicated installation- and channel-bound grant and explicit audience confirmation are enforced and isolated from existing projections. Identity remains stable through refresh, restart, and credential rotation; same-instance reconfiguration recovers the entity. Setup, naming, and recovery are available in English and Spanish.
- [ ] Installed behavior is verified against the exact image in standalone and packaged Ingress compositions on amd64 and ARM64, including off, both reasons, either reason alone, recovery, authorization isolation, and same-instance credential reconfiguration. Retain the resulting evidence; a declaration or command invocation alone is not acceptance.
- [ ] The specification satisfies the required format; internal and cross-document consistency is checked; reciprocal catalog ownership, paths, and evidence agree with the generated view. The concrete invocation and prerequisites for these publication checks remain unverified in the selected project, so record their outcomes without treating an unobserved command as a required step.
- [ ] No change to the existing owner contract or its cases, no record-level data in the projection, and no unresolved decision that blocks this bounded increment.

## 20. References and decisions

- Issue and requested scope: [Domus #205](https://github.com/vypdev/domus/issues/205).
- Reviewed source revision: `7659f1dc3f9f2b137e72680a537e3e4366826637`.
- Retained owner and related contracts: `specs/home-assistant-surface.md`, `specs/home-assistant-calendar.md`, `specs/home-assistant-deadline-sensors.md`, `specs/home-assistant-todo-list.md`, and `specs/home-assistant-family-points-balance.md`. Their existing ownership and cases remain in force.
- Entity and existing projection semantics: `docs/contracts/home-assistant.md`. The selected contract names `binary_sensor.domus_attention_required` and limits its data to bounded reason codes; this does not establish that the proposed entity is implemented.
- Repository format and publication expectations: `specs/README.md` and `specs/_template.md`. The selected root `package.json` declares pnpm 10.34.0 and Node `>=24.20.0 <25`, but does not declare a `validate:specifications` or `generate:specifications` script. The standard's example invocation therefore remains unverified for this selected project; do not infer an installed consumer command from it.
- Decision: add a native, read-only, narrowly authorized attention state using one coherent snapshot instead of requiring a manually assembled Home Assistant template. Calendar, gateway, service, generic rule-engine, and persistence changes are outside this increment.
