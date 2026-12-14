# Development sequence and first-release gate

The first usable release includes every functional domain, both deployment targets and both channels.
The following milestones are internal integration steps, not proposals to drop launch scope.

| Milestone | Contract and implementation | Exit evidence |
|---|---|---|
| M0 — Specification foundation | Research, vision, SDDs, decisions and review | Native format/traceability checks; explicit unresolved items |
| M1 — Tested platform | Identity, persistence, architecture rules, CI Check and channel isolation | 100% supported coverage; restart, migration and deployment fixtures |
| M2 — Household work and shared presentation | Shared presentation package and upper tab shell first; members, tasks, recurrence, calendar and points | Common component adoption; complete/reopen/verify/replay races; localized usable journeys |
| M3 — Household supplies | Products, stock ledger, demand, purchase and receipt using the common components | End-to-end material and replenishment consistency |
| M4 — Automation and HA surface | One durable engine, simple/default and optional advanced editors, entities and response services across domains | Replay/restart/loop/partial-run cases plus disposable-HA contracts in both deployment targets |
| M5 — Integrated acceptance | Complete household overview, cross-domain UX/accessibility, access control, Stable/Edge packaging | Full CI Check; local Google Chrome dogfooding and recorded cleanup |

The shared navigation connects Overview, Tasks, Calendar, Family, Shopping, Inventory and
Household. The bounded [Shopping destination](../specs/shopping-workspace-navigation.md)
separates shared-list and purchase work from products and stock; its
[qualification](evidence/shopping-workspace-navigation-qualification.md) records the current gates.
The product is not considered first-release complete at M2 or M3.
Tests, user documentation and recovery accompany each usable workflow.

## Current state

With the recurrence and calendar implementation in develop:

- M0: the specification foundation and decisions are recorded. Contracts continue to evolve with implementation evidence.
- M1: HA identity/session, SQLite, recovery foundations, architecture checks and CI are implemented. Full standalone/Ingress, upgrade/restore and Stable production acceptance remains open.
  The [process shutdown qualification](evidence/graceful-shutdown-qualification.md)
  records explicit SIGTERM runtime cleanup in both CLI entrypoints.
  The [shared entry rejection qualification](evidence/shared-entry-authentication-qualification.md)
  covers retiring shared client proof after a validated secondary authentication rejection.
  [Standalone sign-in recovery](evidence/standalone-sign-in-recovery-qualification.md) records
  localized retry guidance for an invalid browser attempt, preserving strict API rejection.
- M2 includes task creation, claiming, completion, review and reopening, previously exercised with English/Spanish and persisted task/preferences in the owner's Edge.9 through Ingress. PR #29 wires fixed and relative maintenance, durable cycle closure and successor generation/invalidation, reviewed schedule adoption and changes, protected calendar views, explicit exclusions/additions and private week-start preferences. Its authorized HA event projection shares calendar identities. Current source checks and historical installed observations are recorded separately in the [recurrence evidence](evidence/recurrence-lifecycle-calendar.json). PRs #33, #35, #37 and #39
add household timing controls and the read-only native calendar. The
[case qualification audit](evidence/recurrence-calendar-qualification.md) tracks the remaining
implementation, verification and packaging gates. The Family increments now cover protected participation, configurable point distribution and rewards. See [Family qualification](evidence/family-qualification.md).
[Base points during task creation](evidence/task-base-points-qualification.md) lets task
configurators set the exact amount used by the existing award rules. Full task editors and owner
acceptance of the installed recurrence experience remain open.
Additional [installed Edge.86 observations](evidence/recurrence-edge86-installed.json)
record fixed and relative creation, Calendar, unstarted-successor reopening and
restart persistence through Ingress. English keyboard and narrow Spanish touch
observations retain their precise scope; full M2 and distribution acceptance
remain separate gates.
The [assignment interface](evidence/task-assignment-qualification.md) adds planned
assignees, replacement and release with explicit conflict review and original-request recovery.
The [task material workflow](evidence/task-material-workflow-qualification.md) connects optional
Pantry plans, actual-use review and explicit pending-usage recovery. Its qualification record
distinguishes completed source checks from the remaining installed and merge gates.
- M3 starts with the [protected product catalog and stock
  intake](evidence/inventory-catalog-qualification.md), followed by [movement history, adjustments
  and intake reversals](evidence/inventory-movement-qualification.md) and [minimum and target
  replenishment](evidence/pantry-replenishment-qualification.md). Shopping supports [single-item
  purchases, partial physical receipts and Pantry
  posting](evidence/shopping-receipts-qualification.md). The [shared shopping
  list](evidence/shared-shopping-list-qualification.md) combines Pantry, uncovered Task materials
  and manual extras with source details. Members can add [literal notes and priorities
  to manual requests](evidence/shopping-manual-annotations-qualification.md), retaining each source
  and its exact quantity. A [purchase
  session](evidence/purchase-session-qualification.md) records a trip from the shared list and
  groups receipt progress by item. Shoppers can [record the store for a trip](evidence/purchase-session-store-qualification.md).
  Shopping managers can [cancel the undelivered
  balance](evidence/purchase-balance-qualification.md) of an item and restore unmet demand to the
  shared list. They can also [void a mistaken receipt before Pantry
  posting](evidence/physical-receipt-void-qualification.md) and record the correct arrival. A
  [linked correction after posting](evidence/posted-receipt-correction-qualification.md) also
  reconciles the Pantry ledger and purchase balance. A [physical
  return](evidence/physical-receipt-return-qualification.md) records the withdrawal of a received
  item from a closed purchase. The [storage locations and transfers
  increment](evidence/stock-location-transfer-qualification.md) shows the stock at each location and
  records a move as two linked ledger entries. [Manual local barcode
  lookup](evidence/local-barcode-qualification.md) finds a household product from printed digits
  and lets managers review its association or removal. [Location editing and
  archiving](evidence/storage-location-lifecycle-qualification.md) are implemented.
  Optional [product brand and description](evidence/product-metadata-qualification.md)
  provide independent field drafts and deliberate conflict/original-operation
  recovery; their exact-head acceptance is recorded in PR #184.
  Members can direct manual requests to [named shared shopping
  lists](evidence/shopping-named-lists-qualification.md). Drafts stay with their
  destination list, and purchases and stock still use the household ledger.
  Prices, refunds, lot and package management and optional online lookup remain open.
- M4 starts with the [manual automation preview](evidence/automation-preview-qualification.md)
  and includes the native Home Assistant calendar,
  [task deadline sensors](evidence/ha-deadline-sensors-qualification.md),
  [low-stock sensor](evidence/ha-low-stock-sensor-qualification.md) and
  [read-only shopping list](evidence/ha-shopping-list-qualification.md) and
  [open household task list](evidence/ha-open-tasks-qualification.md).
  The opt-in [weekly Family points](tasks/ha-weekly-family-points.md) and
  [posted Family balance](tasks/ha-family-points-balance.md) use separate
  member grants and the same ledger as their Domus views.
  The opt-in [household attention sensor](tasks/ha-attention.md) exposes the
  reasons for overdue work and low stock in one read-only binary entity.
  The opt-in [completion history calendar](tasks/ha-completion-history.md) shows
  time-stamped task realizations with their retained titles under a separate grant.
  Household settings can simulate one task proposal against current stock and
  [save and reopen inactive drafts with immutable revisions](evidence/automation-draft-qualification.md).
  [Manual execution](evidence/automation-execution-qualification.md) pins the enabled draft revision
  and records one explicit run with the task it creates.
  [Manual run history](evidence/automation-run-history-qualification.md) lets the invoking member
  reopen their recorded run outcomes and follow a task that is currently accessible.
  The [daily schedule preview](evidence/daily-automation-preview-qualification.md) shows
  five upcoming times using the household's time zone and daylight-saving policy.
  [Inactive daily drafts](evidence/daily-automation-drafts-qualification.md) persist the proposed
  time with the task definition and preserve already-enabled manual revisions.
  [Daily task execution](evidence/daily-automation-execution-qualification.md) adds deliberate
  rule-owned grants, durable scheduled admission, future-only timing adoption and daily history.
  Its image and installed acceptance are recorded separately in that qualification map.
  [Durable automation sequences](evidence/automation-task-sequences-qualification.md)
  run ordered task and wait steps and retain deadlines and known effects across
  restart. Sequences can start manually, on a daily schedule or after
  [approval of a selected task](../specs/automation-task-approval-sequences.md).
  A [Shopping step](evidence/automation-task-sequences-qualification.md#shopping-requests-from-sequences)
  can add a tracked Pantry product to a named list.
  The [conditional choice increment](evidence/automation-conditional-choices-qualification.md)
  adds a Simple summary and an optional Advanced editor for one choice, with a
  durable decision, separate paths and a common continuation. Its source,
  installed and delivery gates are tracked in that qualification record.
  Broader event triggers, effects, bounded repetition, parallelism and
  additional Domus-owned HA entities and services remain open.
  The existing gateway is already integrated.
- M5 includes the [assigned and unclaimed task summaries on Overview](evidence/overview-task-qualification.md)
  and the [due today and overdue summaries](evidence/overview-deadlines-qualification.md).
  [Upcoming maintenance](evidence/overview-maintenance-qualification.md) shows open scheduled
  tasks for the next seven days. [Products below minimum](evidence/overview-stock-attention-qualification.md)
  shows where available stock after reservations falls below the household's replenishment minimums.
  [Weekly Family participation](evidence/overview-family-participation-qualification.md) shows the
  member's completed tasks and posted earned points for the current household week.
  The [Shopping summary](user-guide.md#shared-shopping-list) shows outstanding lines
  and links to Inventory. Full integrated acceptance and Stable release acceptance remain open.

## Shared components, Domus-owned experience

The owner's clarification on 2026-11-04 is a fixed product direction: Domus and Home Assistant
Gateway reuse one maintained presentation component package. The common navigation pattern is the
upper tab bar used by Gateway and current HA dashboards. Domus owns its section structure, page
composition, information hierarchy, wording and household workflows; it does not copy Gateway's
technical/MCP dashboard.

[ha-ui issue #7](https://github.com/vypdev/ha-ui/issues/7) owns the shared component/adapter contract.
[Domus PR #31](https://github.com/vypdev/domus/pull/31) integrated the published
`@vypdev/ha-ui@0.1.0-next.1` navigation for Overview and Household. PR #29 connects the existing
Tasks workflow to that same bar. Broader shared component adoption remains part of M2.

The chosen ownership/delivery direction is a dedicated vypdev/ha-ui repository, an independently
versioned @vypdev/ha-ui npm package, and its own static component Storybook on GitHub Pages. The
library owns its tests, API compatibility and
catalog. Both apps consume exact reviewed versions and may upgrade independently within tested
compatibility. Storybook is built from the same component implementation, with reviewable PR catalog
builds. Domus retains app-level stories for its own composed household pages.


The owner requires delivered React, Vue, Angular and Svelte adapter packages alongside direct Lit
and HTML/JavaScript consumption. Keep their public interaction contract on DOM properties,
attributes, slots, typed events and CSS theme tokens. Lit is the common implementation tool;
application-specific render callbacks and TemplateResult values do not enter the common API.
Each adapter has only its own framework dependencies and delegates visual/accessibility behavior
to the same core. Keep one repository, one component Storybook and a compatible version cohort.

Before broad extraction, prove actual packed-package consumption in compiled Lit/DOM, React, Vue,
Angular and Svelte fixtures with browser and type checks. Test events, complex property updates,
slots, lifecycle, disabled/focus behavior, themes and forms integration. Document and verify the
supported version matrix and Next.js/Nuxt/SvelteKit client/import boundaries; generic Web Component
interoperability does not establish SSR or hydration acceptance. Core and adapter implementations
start with tests and complete supported coverage. Preserve Gateway's MIT source notices and asset
provenance. Package publication and adoption in each app remain separate gates.

The shared package owns presentation tokens, type/spacing scales, tabs, buttons, fields, selects,
checkboxes, cards, rows/grids, dialogs and feedback states. Each app owns its controllers, routing,
permissions, domain models, API clients and data. Package changes must not require Gateway to run,
read parent DOM/private storage, load HA private bundles or widen authentication/API permissions.
All reviewed component code/assets are bundled for both Ingress and standalone.

| Planned Domus section | Household purpose |
|---|---|
| Overview | First destination: today's/overdue/my/unclaimed work, upcoming maintenance, shopping/stock attention and household participation, with useful next actions |
| Tasks | Create, assign, claim, perform and review work; manage recurring definitions and their per-task policies |
| Calendar | Explore actual planned/due/performed/approval facts and recurring obligations by date; link back to the owning task |
| Shopping | Consolidated requirements, manual extras, purchases and receipt |
| Inventory | Products, quantities, locations, expiry, materials and replenishment |
| Family | Participants, contribution, configurable scoring/point allocation, balances and rewards |
| Settings | Household policy, preferences and authorized administration; detailed diagnostics remain secondary |

These describe the complete product architecture, not seven already implemented screens. Recurrence
editing stays with Tasks and its temporal projection stays in Calendar. Points/rewards stay with
Family, with contextual links from completed work. This avoids duplicate rule or ledger ownership.
Tabs have localized accessible names and retain the common flat active indicator, keyboard/focus and
narrow-screen overflow behavior. Their content and grouping remain appropriate to Domus.

The Overview must use authoritative, permission-scoped projections. Unavailable or incomplete data
never becomes a zero, a success badge or a household total inferred from one paginated task page.
Domain summaries and quick actions are added with the underlying workflows; no nonfunctional
placeholder is presented as a finished feature. Existing Tasks/Household entry links, private drafts,
original requests and exact revisions must survive the shell migration.

## Immediate sequence

1. Establish the native shared-package SDD, framework-neutral API and real Lit/DOM plus React/Vue/Angular/Svelte consumer fixtures. Then extract reusable Gateway presentation styles/behavior once, with Storybook and versioned artifact acceptance. Record ownership and dependency delivery before claiming extraction.
2. Adopt that same package for the Domus shell and existing task/administration workflows. Introduce the upper tabs and an actionable Overview as real scoped summaries become available. Test light/dark, EN/ES, narrow/wide, keyboard, reduced motion, Ingress and standalone. Do this before expanding additional bespoke domain screens.
3. Complete the durable relative lifecycle, shared maintenance budgets, reviewed recurrence changes and protected calendar using the common components. Backend work may continue while the presentation package is prepared.
4. Complete points, configurable distribution, participation and rewards in the Family experience. See the [Family qualification](evidence/family-qualification.md).
5. Deliver M3 supplies, then M4 automation/HA surfaces, composing their screens from the same package.
6. Complete M5 integrated overview, usability, recovery and Stable/Edge acceptance. This verifies the established foundation; it is not a late design-system rewrite.

Every implemented first-party component starts with tests and complete supported coverage. The shared
catalog covers normal/loading/disabled/error/empty/dialog states and both themes/locales. Real browser
journeys must preserve current commands, drafts and original recovery in both consumers. Package
publication, consumer adoption, compiled-image acceptance and required human UX are separate evidence.

Issue #23 retains all 93 counted owning cases, 21 lifecycle refinements and their published aliases.
The native calendar companion defines seven additional cases. See the
[qualification audit](evidence/recurrence-calendar-qualification.md) for the current evidence and
open gates. Household administration's acceptance inventory also remains required after its
checkpoint merge.

The Action owns managed remote branches and native SDD publication. Normal contributor commits use
its admitted ref; package/release/deployment work follows each owning repository's authorized flow.
Copilot remains unchanged. Future optional depth includes predictive consumption, workload
recommendations, richer rewards and external calendars.
