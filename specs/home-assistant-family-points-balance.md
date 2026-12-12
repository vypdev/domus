# Show the posted Family points balance in Home Assistant

- Status: Draft
- Catalog capability: home-assistant-surface

## 1. Executive summary

Add a separate, opt-in, read-only Home Assistant sensor for the signed posted ledger balance of one explicitly selected active Domus Family member. The value must match the protected Family balance, including posted awards, delivered reward deductions, and linked reversals; it may be negative. Pending points and reservations remain separate. A successful empty read is numeric zero; a denied or failed read is unavailable. The retained contract and cases in `specs/home-assistant-surface.md` remain authoritative and unchanged.

```text
Administrator enables the dedicated grant and confirms the audience -> Home Assistant reads one member’s posted balance -> sensor shows the signed amount, zero on empty success, or unavailable on failure
```

## 2. Problem, current behavior, and evidence

### Problem

Home Assistant users can use the current posted balance in dashboards and automations, but need a native entity that reflects the same signed amount shown in Domus Family. Weekly earned points are a different measure and cannot stand in for the current ledger balance.

### Current behavior

The existing Home Assistant entity contract names a member balance sensor and distinguishes balance from reserved and spendable quantities. The weekly Family sensor has a separate purpose and reports period earnings. These are documented contracts; this draft does not claim that the proposed balance sensor or its installation grant is implemented. See `docs/contracts/home-assistant.md` and the retained owner `specs/home-assistant-surface.md` at immutable source revision `29dbb9ccb76ca872db8f1e8151942fc94e111cfe`.

### Evidence and limits

The issue requests a read-only projection of the protected Family balance. The points consumer documentation describes posted balance as ledger activity combined with reward spending, while active reward reservations are subtracted only to derive available points; pending and period earnings are separate. See `docs/tasks/points-consumer.md`. The issue and these documents establish the requested scope, not acceptance evidence for a Home Assistant implementation. Native setup behavior, grant enforcement, entity lifecycle, and deployment qualification remain to be verified.

## 3. Actors, surfaces, and terminology

The Domus installation administrator configures the opt-in grant and reviews the receiving Home Assistant audience. The selected active Family member is the subject whose balance is shared. Every account allowed to read entities in that Home Assistant instance is within the audience. Home Assistant entity readers see the sensor value; dashboard or card visibility changes presentation but does not narrow entity access, and Recorder may retain earlier values.

“Posted balance” means the signed ledger amount after posted awards, delivered reward deductions, and linked reversals. It is not weekly earned points, pending points, reserved points, or spendable points. “Unavailable” means Domus could not authorize or serve the read; it must not be presented as zero. The protected Family view is the parity reference. The existing surface owner retains its contract and cases; this companion defines only the balance increment.

## 4. Goals, non-goals, and fixed invariants

### Goals

- Expose only the signed posted balance for one explicitly selected active member, with positive fractional, zero, and negative values preserved; exclude pending points and reservations.
- Return numeric zero after a successful empty read and unavailable after authorization or service failure.
- Require a default-disabled grant scoped to the exact installation, channel, balance purpose, and one configured member. Before the first read, obtain explicit consent for every account allowed to read entities in the receiving instance, explaining dashboard visibility and Recorder retention.
- Keep the projection read-only and use the existing ledger. Preserve the configured sensor identity through refresh, restart, and credential rotation.
- Support English and Spanish in packaged Ingress and standalone deployments on amd64 and ARM64.

### Non-goals

- Exposing ledger entries, member details beyond the selected subject, pending points, reservations, spendable balance, or weekly earnings.
- Mutating ledger, reward, or Family state from Home Assistant.
- Changing the retained Home Assistant surface contract or its existing cases.

### Fixed product and safety invariants

The sensor returns only the signed amount; scope, channel, purpose, and selected active member remain bound to the dedicated grant. Revocation or loss of eligibility blocks access. Failure is unavailable, never a fabricated zero, and cached values must not imply a successful current read. Consent applies to the complete entity-reader audience; dashboard presentation controls and Recorder retention do not change that audience or erase previously recorded values. Identity remains stable for the same installation, channel, purpose, and member across refresh, restart, and credential rotation.

| Requirement | Behavior |
| --- | --- |
| SDD-I203-U1-R1 | Expose the signed posted ledger balance for one explicitly selected active Family member, including posted awards, posted reward deductions, and reversals that can leave the balance below zero; keep reservations and pending points separate. |
| SDD-I203-U1-R2 | Return numeric zero for a successful empty balance and mark the sensor unavailable when Domus cannot authorize or serve the read. |
| SDD-I203-U1-R3 | Require a separate opt-in installation grant scoped to the balance projection, channel, and selected member. Before the first read, obtain administrator confirmation that the member agrees to share the balance with everyone allowed to read entities in the receiving Home Assistant instance. |
| SDD-I203-U1-R4 | Keep the sensor read-only and expose only the signed amount through the existing ledger. |
| SDD-I203-U1-R5 | Keep sensor identity stable through refresh, restart, and credential rotation. |
| SDD-I203-U1-R6 | Support English and Spanish operation in packaged Ingress and standalone deployments. |

## 5. Current versus proposed product journey

The retained owner `specs/home-assistant-surface.md` defines the shared Home Assistant entity contract and remains unchanged. This companion adds the posted Family balance journey: an administrator enables a separate balance grant for one selected active member, confirms that the member agrees to share the balance with everyone allowed to read entities in the receiving Home Assistant instance, and then the companion reads the protected signed ledger balance into a read-only sensor. Explain that dashboard or card visibility controls presentation and Home Assistant Recorder may retain earlier values. The displayed value matches Domus Family: posted awards, delivered reward deductions, and linked reversals are included; reservations and pending points remain separate. A successful empty balance displays numeric zero. A denied or failed read displays unavailable, never a fabricated zero. The same journey and behavior apply in packaged Ingress and standalone deployments.

## 6. Functional behavior and state model

Treat Domus as the source of truth and expose only the signed posted amount through the existing ledger. Select exactly one configured active Family member; do not combine members or substitute weekly earnings, spendable points, reservations, or pending totals. Preserve fractional amounts and negative balances, including when a linked reversal takes the balance below zero. The protected Family view is the parity reference. The existing entity contract in `docs/contracts/home-assistant.md` names `sensor.domus_member_points_balance_<member>` as the proposed balance entity and distinguishes balance from reserved and spendable quantities; Home Assistant assigns actual entity IDs, which may have channel or instance suffixes, so clients discover the entity.

On a successful read, publish the signed amount, including numeric zero for an empty balance. If Domus denies authorization, cannot serve the read, or the configured member or grant is no longer eligible, mark the sensor unavailable; never report failure as zero. Refresh and retry must preserve the same entity identity. Keep the entity read-only and do not expose ledger entries or mutation operations through it. The separate balance grant is opt-in and default-disabled, scoped to the exact installation, channel, balance purpose, and one selected active member. Revocation blocks subsequent access. Before the first read, obtain explicit consent for every account allowed to read Home Assistant entities in the receiving instance, after explaining audience visibility and Recorder retention.

Qualify the complete behavior in English and Spanish for packaged Ingress and standalone deployments on amd64 and ARM64. Observable acceptance includes protected Family parity for positive fractional, zero, and negative balances; exclusion of pending awards and reservations; posted reward spending and a linked reversal; grant isolation, active-member eligibility, and revocation; consent and audience explanation; empty success versus unavailable on denied or failed reads; stable identity through refresh, restart, and credential rotation; and both deployment compositions on both architectures.

## 7. User-facing configuration

Provide an explicit opt-in setup for a dedicated balance projection grant. It is disabled until configured and must authorize only the selected installation, channel, balance purpose, and one active Family member. Configuration must reject an inactive or ineligible member and must not broaden the grant to another projection or member. Explain the scope and the effect of revocation in setup and recovery guidance.

Before the initial read, require the Home Assistant administrator to confirm that the selected member agrees to share the balance with every account allowed to read entities in that Home Assistant instance. Present the dashboard/card visibility and Recorder-retention explanation before confirmation. Do not treat hiding a dashboard card as access control or as removal of previously recorded values. Keep the entity read-only; there is no user-configurable write operation. Preserve the configured sensor identity when refreshing, restarting, or rotating credentials for the same installation, channel, purpose, and member. Reconfiguration to a different installation, channel, or member represents a different identity.

## 8. Clean Architecture design

Keep the existing owner `specs/home-assistant-surface.md` authoritative for shared HA entity behavior and cases. This companion adds only the Family posted-balance projection. Domus remains authoritative for ledger semantics; use the protected Family balance rather than reimplementing point arithmetic in the integration. The selected contract `docs/contracts/home-assistant.md` already describes the proposed balance entity and the distinction among balance, reserved, and spendable quantities, but does not establish that the sensor or its grant is implemented.

The application boundary should request the balance for the configured member under the dedicated installation/channel/purpose grant and return only the signed amount. The adapter maps a successful response, including an empty numeric zero, to the sensor value; authorization or serving failures map to unavailable. Home Assistant presentation owns registration, localization, refresh lifecycle, and stable identity. Derive identity from the same installation, channel, balance purpose, and member so refresh, restart, and credential rotation do not create a replacement entity. Keep credentials and ledger details out of entity attributes and diagnostics, and expose no ledger mutation path.

Test the domain-to-projection mapping against the protected Family view for fractional positive, zero, negative, posted deductions, and linked reversals while pending points and reservations remain separate. Contract and integration coverage must prove exact grant isolation and revocation, first-read audience consent, unavailable failure mapping, numeric-zero empty success, and identity stability through refresh, restart, and credential rotation. Exercise English and Spanish in packaged Ingress and standalone deployments on amd64 and ARM64. These are required future checks; source declarations do not establish that implementation or acceptance has occurred.

## 9. UI/UX and content contract

### 9.1 Sensor presentation

Present one native read-only Home Assistant sensor for the explicitly selected active Family member. Its state is the signed posted ledger balance in points, including posted awards, delivered reward deductions, and linked reversals. Preserve fractional values and negative balances; do not fold pending awards or reservations into this amount. A successful empty read displays numeric `0`; an unsuccessful read displays Home Assistant’s unavailable state, never zero or a stale balance as current.

Use an accessible sensor name for the posted Family balance. Keep the member's name and personal details out of the default label and attributes. An administrator may rename the Home Assistant entity after reviewing its audience. Explain during setup that Home Assistant entity readers can see the amount, dashboard or card visibility controls presentation only, and Recorder may retain earlier values. Provide English and Spanish setup, state, and recovery text in packaged Ingress and standalone deployments, with the existing owner’s English fallback and localization conventions retained. Keyboard navigation, visible focus, readable narrow layouts, and non-color state cues are acceptance concerns.

### 9.2 Representative states

- **Connecting:** “Connecting to Domus posted balance.” No balance is presented as current until a read succeeds.
- **Consent required:** “Confirm that this member agrees to share their posted balance with everyone allowed to read entities in this Home Assistant instance.” Continue only after explicit confirmation.
- **Unavailable:** “Domus could not provide this member’s balance. The sensor is unavailable. Check the connection or grant, then retry.”
- **Ready:** “Posted Family points balance” with a state of “−1.25 points.” A successful empty balance is shown as “0 points.”

Keep technical error categories and diagnostics secondary to the user-facing state. The sensor and its setup must not offer balance-changing actions. These states and the English and Spanish presentation are future acceptance criteria; their declaration is not evidence that they have been implemented or exercised.

## 10. Failure, recovery, and cleanup

A successful read reflects the authoritative posted ledger balance. Pending awards and active reservations remain separate; they must never be treated as posted balance. A posted reward deduction and its linked reversal affect the displayed signed amount, including a reversal that leaves the balance negative. The retained points contract distinguishes lifetime ledger balance from spendable balance after reservations and treats reversals as linked compensating entries; see `specs/points-rewards.md`.

Missing, revoked, wrong-scope, or otherwise unauthorized grants, inactive membership, connection failure, and malformed or failed reads make the sensor unavailable. Do not substitute zero, keep a prior value presented as fresh, or expose a partial result. A later successful authorized refresh restores the same entity and its current balance. Retry through the integration’s normal bounded refresh lifecycle; operators can restore access by correcting or reconfiguring the dedicated grant. Credential rotation must retain the configured entity identity. Unloading the integration stops its refresh work and releases its listeners. Never log the credential or include it in recovery instructions.

## 11. Security, permissions, and privacy

Require a separate opt-in installation grant that authorizes only the balance projection for the exact installation, channel, and one configured active member. It is disabled by default; it cannot authorize another projection, member, or write. Revoke or rotate it without affecting unrelated Home Assistant grants. Before the first read, obtain explicit administrator confirmation that the selected member agrees to share this balance with every account allowed to read entities in the receiving Home Assistant instance. The confirmation explains dashboard visibility and possible Recorder retention of earlier values.

The endpoint returns only the signed posted amount. It uses the existing ledger as its authority and performs no mutation. Do not include ledger entries, reward details, pending points, reservations, or personal data beyond what is necessary to identify the configured sensor. Validate the selected member as active and authorized for this projection; do not treat a Home Assistant person entity, selected member identifier, or administrator status as proof of Domus identity. Keep credentials and unnecessary personal data out of logs and diagnostics, consistent with the retained contract in `specs/home-assistant-surface.md`.

## 12. Observability and operational UX

Show the sensor’s current available or unavailable state in Home Assistant. A successful empty read is visibly numeric zero; denied and failed reads are unavailable. Recovery is visible when a later successful refresh restores the same sensor with the authoritative amount. Setup and recovery guidance must tell the operator how to check the selected active member and dedicated grant, retry, rotate or revoke the grant, and confirm the audience consent.

Expose only bounded, sanitized error categories needed for recovery. Do not log grant values, ledger contents, or unrestricted Home Assistant payloads, and do not send telemetry outside the installation by default, as required by `specs/home-assistant-surface.md`. Acceptance must verify these visible state transitions and recovery behavior; no operational result is claimed by this draft.

## 13. Compatibility, migration, rollout, and rollback

Keep the existing Home Assistant surface contract and cases in `specs/home-assistant-surface.md`; this companion adds only the posted Family balance sensor. Preserve the existing weekly Family points sensor as a distinct projection with its own amount and scope, as described in `docs/contracts/home-assistant.md`. The new grant is separate, default-disabled, and limited to the exact installation, channel, balance purpose, and selected active member. The identity for that same scope and member remains stable through refresh, restart, and credential rotation.

Qualify English and Spanish operation in both packaged Ingress and standalone deployments on amd64 and ARM64. Acceptance must cover grant isolation and revocation, stable identity, empty-success zero, denied or failed unavailable state, positive fractional and negative balances, posted reward deductions and reversals, and exclusion of pending awards and reservations. Keep deployment acceptance separate from publication checks. Before publication, the specification must satisfy the required format; internal and cross-document consistency must be checked; and reciprocal catalog ownership, paths, and evidence must agree with the generated view. The concrete invocation and prerequisites for these outcomes remain unverified in the inspected selected source. These are publication constraints, not evidence of executed checks or accepted product behavior. No release, live installation, deployment, or promotion is authorized by this draft.

## 14. Testing strategy and numeric budget

The companion retains ten distinct acceptance cases: five define the supplied balance projection, availability, authorization and consent, entity identity, and deployment/localization coverage; five add protected-ledger parity, posted reward spending and reversal, grant isolation and membership, consent and lifecycle behavior, and isolated installation acceptance. These are planned observable scenarios, not executed tests or evidence of acceptance. Preserve the existing Home Assistant surface contract and cases in `specs/home-assistant-surface.md`; the entity contract identifies the balance as a possibly negative posted ledger balance and distinguishes it from reserved and spendable quantities in `docs/contracts/home-assistant.md`.

| Area | Minimum distinct cases | Behaviors/risks covered |
|---|---:|---|
| Balance projection | 1 | Observable scenarios in the case inventory. |
| Availability | 1 | Observable scenarios in the case inventory. |
| Authorization and consent | 1 | Observable scenarios in the case inventory. |
| Entity identity | 1 | Observable scenarios in the case inventory. |
| Deployment and localization | 1 | Observable scenarios in the case inventory. |
| protected ledger parity | 1 | Observable scenarios in the case inventory. |
| posted reward spending and reversal | 1 | Observable scenarios in the case inventory. |
| grant isolation and membership | 1 | Observable scenarios in the case inventory. |
| consent and lifecycle behavior | 1 | Observable scenarios in the case inventory. |
| isolated installation acceptance | 1 | Observable scenarios in the case inventory. |
| Total | 10 | Distinct inventory cases; repeated executions do not add cases. |

| Case ID | Area | Requirements | Scenario |
| --- | --- | --- | --- |
| inventory1-C01 | Balance projection | SDD-I203-U1-R1 | Compare the sensor with the protected Family view for positive fractional, zero, and negative balances, including posted awards, posted reward deductions, and reversals; pending awards and reservations remain separate. |
| inventory1-C02 | Availability | SDD-I203-U1-R2 | A successful empty balance is numeric zero; a read Domus cannot authorize or serve is unavailable. |
| inventory1-C03 | Authorization and consent | SDD-I203-U1-R3, SDD-I203-U1-R4 | The balance grant is opt-in and bound to the projection, channel, and selected member; the administrator confirms the audience before the first read, and the endpoint returns only the signed amount without ledger mutations. |
| inventory1-C04 | Entity identity | SDD-I203-U1-R5 | Refresh, restart, and credential rotation preserve the configured sensor identity. |
| inventory1-C05 | Deployment and localization | SDD-I203-U1-R6 | Verify English and Spanish operation in packaged Ingress and standalone deployments. |
| ha-family-balance-C01 | protected ledger parity | SDD-I203-U1-R1 | The returned balance matches posted ledger activity while excluding pending awards and reserved points. |
| ha-family-balance-C02 | posted reward spending and reversal | SDD-I203-U1-R1 | The balance reflects posted reward spending and a linked reversal, including a negative resulting balance. |
| ha-family-balance-C03 | grant isolation and membership | SDD-I203-U1-R3, SDD-I203-U1-R4 | The default-disabled grant is limited to the exact installation, channel, balance purpose, and one configured active member; revocation blocks access. |
| ha-family-balance-C04 | consent and lifecycle behavior | SDD-I203-U1-R2, SDD-I203-U1-R3, SDD-I203-U1-R5, SDD-I203-U1-R6 | The Home Assistant administrator confirms that the selected member agrees to share their balance with everyone allowed to read entities in the receiving instance. Dashboard visibility and Recorder retention are explained before confirmation. Verify English and Spanish setup, numeric zero and unavailable transitions, and stable identity through refresh, restart and credential rotation. |
| ha-family-balance-C05 | isolated installation acceptance | SDD-I203-U1-R3, SDD-I203-U1-R5, SDD-I203-U1-R6 | Verify separate source identities and grant isolation in the exact Ingress and standalone images on amd64 and ARM64, with English and Spanish companion operation. |

## 15. Documentation and discoverability

Document setup and recovery in English and Spanish for packaged Ingress and standalone deployments. Explain selecting one active member, enabling the separate default-disabled grant, and confirming before the first read that the member agrees to share the balance with everyone allowed to read entities in the receiving Home Assistant instance. Describe dashboard or card visibility, possible Recorder retention of earlier values, numeric zero versus unavailable, grant revocation, and stable sensor identity through refresh, restart, and credential rotation. State that the sensor exposes only the signed posted amount; pending points and reservations remain separate. The companion specification is a prospective create declaration at `specs/home-assistant-family-points-balance.md`. The standard’s example invocations are documented in `specs/README.md`, but `package.json` does not declare those scripts; the concrete invocation and prerequisites for the required specification and catalog checks remain unverified.

| Path | Change |
| --- | --- |
| specs/home-assistant-family-points-balance.md | create |

[specs/home-assistant-family-points-balance.md](home-assistant-family-points-balance.md)

## 16. Acceptance scenarios

Acceptance must observe each of the ten distinct cases and preserve existing companion coverage. Compare the sensor with the protected Family view for positive fractional, zero, and negative balances, including posted awards, posted reward deductions, and linked reversals; confirm pending awards and reservations remain separate. Verify successful empty reads return numeric zero, while denied or failed reads become unavailable and recover without changing entity identity. Confirm the dedicated grant is opt-in and limited to the exact installation, channel, balance purpose, and one configured active member; revocation blocks access. Before first read, obtain explicit consent for the full receiving-instance entity audience and explain dashboard visibility and Recorder retention. Verify the endpoint returns only the signed amount and causes no ledger mutation. Confirm identity survives refresh, restart, and credential rotation. Verify English and Spanish behavior in packaged Ingress and standalone on amd64 and ARM64. These are future acceptance outcomes; no implementation, test execution, or deployment result is claimed here.

## 17. Requirements traceability

The six requirements map reciprocally to the supplied cases. `SDD-I203-U1-R1` maps to the protected-ledger parity case and the posted reward-spending and reversal case, which together check signed balance parity, pending and reserved exclusions, and negative reversal results. `SDD-I203-U1-R2` maps to the availability case and the consent and lifecycle case, which checks numeric zero for successful empty reads and unavailable for denied or failed reads. `SDD-I203-U1-R3` maps to the authorization and consent case, the grant-isolation and membership case, the consent and lifecycle case, and the isolated installation case. Together they cover grant scope, active-member selection, revocation, audience confirmation, dashboard visibility and Recorder retention. `SDD-I203-U1-R4` maps to the authorization and consent case and the grant-isolation and membership case, which verify amount-only read access without ledger mutation. `SDD-I203-U1-R5` maps to the entity-identity, consent and lifecycle, and isolated installation cases, which verify stable identity through refresh, restart and credential rotation, and separate identities across installations. `SDD-I203-U1-R6` maps to the deployment and localization case, the consent and lifecycle case, and the isolated installation acceptance case, which verify both languages, both deployment modes, and both architectures.

Before publication, the specification satisfies the required format; internal and cross-document consistency is checked; reciprocal catalog ownership, paths, and evidence agree with the generated view. The concrete invocation and prerequisite for those outcomes remain unverified: the example specification scripts in `specs/README.md` are not declared in the selected root `package.json`. These publication constraints are not product requirements or additional cases.

| Requirement | Cases |
|---|---|
| SDD-I203-U1-R1 | inventory1-C01, ha-family-balance-C01, ha-family-balance-C02 |
| SDD-I203-U1-R2 | inventory1-C02, ha-family-balance-C04 |
| SDD-I203-U1-R3 | inventory1-C03, ha-family-balance-C03, ha-family-balance-C04, ha-family-balance-C05 |
| SDD-I203-U1-R4 | inventory1-C03, ha-family-balance-C03 |
| SDD-I203-U1-R5 | inventory1-C04, ha-family-balance-C04, ha-family-balance-C05 |
| SDD-I203-U1-R6 | inventory1-C05, ha-family-balance-C04, ha-family-balance-C05 |

## 18. Implementation sequence

Implement the dedicated, default-disabled read grant scoped to the exact installation, channel, balance purpose, and one configured active member. Before the first read, obtain the required audience consent and explain dashboard visibility and Recorder retention. Read the protected Family ledger projection and expose only its signed posted balance; keep pending points and reservations separate. Then add the stable read-only sensor lifecycle and verify empty success, unavailable reads, refresh, restart, credential rotation and revocation. Complete English and Spanish operation in packaged Ingress and standalone deployments on amd64 and ARM64, including installed acceptance. Retain `specs/home-assistant-surface.md` and its existing contract and cases; this companion adds only the balance projection.

## 19. Definition of Done

- [ ] The sensor matches the protected Family ledger balance for positive fractional, zero and negative values, including posted awards, delivered reward deductions and linked reversals. Pending awards and reservations remain separate; the projection is read-only and causes no ledger mutation.
- [ ] The grant is opt-in and limited to the exact installation, channel, balance purpose and one configured active member. Revocation blocks access. Before the first read, the administrator confirms the member’s consent for every account allowed to read entities in the receiving Home Assistant instance, after being told about dashboard visibility and Recorder retention.
- [ ] A successful empty read returns numeric zero. Denied or failed reads are unavailable. The same configured source retains stable identity through refresh, restart and credential rotation.
- [ ] English and Spanish operation and isolated installed acceptance pass in packaged Ingress and standalone deployments on amd64 and ARM64.
- [ ] The specification satisfies the required format; internal and cross-document consistency is checked; reciprocal catalog ownership, paths and evidence agree with the generated view. These are required observable publication outcomes, not conclusions from inventory counts. The concrete invocation and prerequisites for publication validation remain unverified; the documented example invocation is not declared as a root package script in the selected source.

## 20. References and decisions

This is a bounded companion for issue [#203](https://github.com/vypdev/domus/issues/203) under `home-assistant-surface`. The selected base is `29dbb9ccb76ca872db8f1e8151942fc94e111cfe`. `docs/contracts/home-assistant.md` proposes a current posted member balance sensor and distinguishes it from weekly earned points and reserved amounts; `specs/points-rewards.md` defines ledger arithmetic, linked reversals and factual negative balances. These contracts inform the proposed behavior but do not establish implementation or acceptance of this sensor. `specs/home-assistant-surface.md` remains the owning contract and its existing cases remain intact. The concrete publication validation invocation and prerequisites remain unverified in the selected project.
