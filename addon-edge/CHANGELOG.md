# Changelog

## 0.0.0-edge.148

- Show a translated empty prompt in the automation sequence selectors in English and Spanish.

## 0.0.0-edge.147

- Restore keyboard focus after removing or moving an effect inside a conditional choice, including while Shopping choices load.

## 0.0.0-edge.146

- Reject gaps in settled automation run results so history cannot mark an earlier effect unrun after a later effect settled.

## 0.0.0-edge.145

- Clear an automation preview when its author moves or removes a top-level step.

## 0.0.0-edge.144

- Keep conditional choices within the 32-task limit while allowing a wait path when the task budget is full.

## 0.0.0-edge.143

- Show the locally edited Shopping product, quantity, unit and destination list in both Simple choice paths.

## 0.0.0-edge.142

- Keep keyboard focus on the moved effect or grouped choice condition when reordering a sequence.
- Distinguish an active or stopped wait from work that has not started in run history.

## 0.0.0-edge.141

- Show the latest choice condition and both paths when reviewing a conflicting draft.
- Tie denied-run Shopping guidance to the first pending effect and reject unknown admission receipt versions.

## 0.0.0-edge.140

- Accept and recover version-2 conditional sequence admission receipts so later runs remain available.

## 0.0.0-edge.139

- Add one conditional choice to advanced automation sequences, with a durable selected path and shared continuation.
- Show both possible paths in preview and the chosen, skipped and retained effects in run history.

## 0.0.0-edge.138

- Add an opt-in Home Assistant calendar showing completed tasks at their recorded times.

## 0.0.0-edge.137

- Add a read-only Home Assistant binary sensor for household attention.

## 0.0.0-edge.136

- Add an opt-in Home Assistant sensor for one member's posted Family points balance.

## 0.0.0-edge.135

- Preserve the Domus address and selected projection when retrying sensor setup.

## 0.0.0-edge.134

- Add an opt-in Home Assistant sensor for one member's posted weekly Family points.

## 0.0.0-edge.133

- Preserve a sequence draft when its Shopping choices cannot be loaded with current access.

## 0.0.0-edge.132

- Request an exact quantity of a Pantry product in a named Shopping list from a sequence.
- Open a committed request from sequence history and distinguish it from manual requests.
- Upgrade to schema 44 while preserving requests, list ownership and pending waits.

## 0.0.0-edge.131

- Start a sequence after a new explicit approval of the selected task.
- Record approvals skipped because the task reopened before the run was admitted.
- Migrate to schema 43 while preserving earlier manual and daily sequences.

## 0.0.0-edge.130

- Include all notices from the published `@vypdev/ha-ui` package.
- Retain schema 42 and existing household data.

## 0.0.0-edge.129

- Update the shared interface components to `@vypdev/ha-ui` `0.1.0-next.6`.
- Retain schema 42 and existing household data.

## 0.0.0-edge.128

- Keep daily sequences available to review and disable when the next time falls outside the supported range.
- Retain schema 42 and existing sequence records.

## 0.0.0-edge.127

- Clear the unavailable notice when a sequence read succeeds on retry.
- Retain schema 42 and existing sequence records.

## 0.0.0-edge.126

- Keep the sequence confirmation close icon legible in light and dark themes.
- Retain schema 42 and existing sequence records.

## 0.0.0-edge.125

- Show the UTC offset and repeated-time choice in daily sequence timing reviews and confirmations.
- Explain when a clock change moves a sequence to the first valid time.
- Retain schema 42 and existing sequence records.

## 0.0.0-edge.124

- Keep the recurring template priority menu open while the task list refreshes.
- Retain schema 42 and existing sequence records.

## 0.0.0-edge.123

- Keep local sequence edits when another member saves the same draft first.
- Show the newer saved plan before retrying against its revision.
- Retain schema 42 and existing sequence records.

## 0.0.0-edge.122

- Create and edit groups of stock conditions, including negation.
- Show the next time under the proposed schedule for the enabled revision.
- Keep task results visible when current access hides their task links.
- Retain schema 42 and existing sequence records.

## 0.0.0-edge.121

- Show whether the current member can run the enabled Manual sequence.
- Distinguish blocked execution from the viewer's access to the run.
- Clear the condition preview when the author changes the condition or opens another draft.
- Retain schema 42 and existing sequence records.

## 0.0.0-edge.120

- Count condition nodes with executable steps when editing a sequence.
- Reject restored sequence failure states that cannot come from failed wait entry.
- Retain schema 42 and existing sequence records.

## 0.0.0-edge.119

- Create Manual and Daily automation sequences with ordered task creation and
  durable waits. Review the saved and enabled revisions before granting execution.
- Inspect the saved deadline and each settled step. Stopping a sequence retains
  tasks already created. Recover an uncertain submission using its original request.
- Upgrade to schema 42 and retain existing Manual and Daily automation records.
  Keep the previous app and its matching cold checkpoint for rollback.

## 0.0.0-edge.118

- Disable both Shopping list selectors while they are loading. Restore focus
  when the selected view is ready and the user has left focus there.
- Show the original named list for a pending withdrawal after a view change
  or reopen. Recover the exact withdrawal without changing its command.

## 0.0.0-edge.117

- Keep the entered list name while its original write is unresolved. After a
  rejection, the same draft is available to correct or discard.
- Keep original-operation lookup available during stale reads. Offer an
  explicit retry once Shopping has current data and write access.

## 0.0.0-edge.116

- Keep an open Shopping list-name draft when a refresh fails. Hold list changes
  until the current information is available and keep keyboard focus during
  ordinary list navigation.

## 0.0.0-edge.115

- Recover the original Shopping receipt after switching request destinations and
  returning to the submitted form. Preserve later drafts and reset the original
  draft after a confirmed save.
- Allow authorized original-operation reads during a read-only Shopping session.
  Resending a named request requires write access and an explicit action.

## 0.0.0-edge.114

- Clear the exact submitted Shopping form when its save completes, including when a
  confirmation arrives before the rendered controls reflect the draft. Preserve
  another destination's draft. Storage remains at schema 41.

## 0.0.0-edge.113

- Create and rename named shared shopping lists and browse each list independently.
- Keep each manual request, draft and original operation with its selected list.
- Keep purchases, Pantry stock, Overview and Home Assistant on the household ledger.
- Upgrade to schema 41 and assign existing manual requests to the default list. Keep the prior app and its compatible cold data together for rollback.

## 0.0.0-edge.112

- Show the original name and piece amount when recovering an older free-text Shopping request.
- Preserve the exact saved request and recover its original result without another write.
- Retain schema 40 and all Shopping, stock, task and original-operation history.

## 0.0.0-edge.111

- Record exact free-text Shopping amounts in pieces, grams or millilitres, with exact kg/litre input scales.
- Preserve unit, note, priority and entered drafts through validation and original-request recovery.
- Keep session units immutable and partial untracked receipts separate from Inventory stock.
- Migrate genuine previous/schema20 data atomically to schema40; retain the prior application with its compatible cold data for rollback.

## 0.0.0-edge.110

- Retire an uncertain template-save message when lost management access removes its protected recovery request.
- Preserve independently authorized task reads and unrelated original-request recovery.
- Retain schema 39 and all task, material, Points and original-operation history.

## 0.0.0-edge.109

- Preserve template recovery focus when the same household workspace returns after checking current access.
- Respect later keyboard or pointer interaction and retain the selected task and its entered content.
- Retain schema 39 and all task, material, Points and original-operation history.

## 0.0.0-edge.108

- Keep the selected task and entered content available while retrying a temporary template read failure.
- Restore keyboard focus to the template or its remaining read recovery action, respecting later interaction.
- Retain schema 39 and all existing task snapshots, material identities and Points history.

## 0.0.0-edge.107

- Require explicit review when restored recurring template values differ, including at the same revision.
- Retain entered fields and reject stale intent before allocating or sending another save.
- Retain schema 39 and all existing task snapshots, material identities and Points history.

## 0.0.0-edge.106

- Edit the current title, instructions and priority of recurring tasks from Tasks.
- Use revised content for later ordinary generation while keeping every existing task snapshot unchanged.
- Retain independent drafts, review concurrent changes explicitly and recover the original save without repeating it.
- Retain schema 39, material identities and all task, stock and Points history.

## 0.0.0-edge.105

- Let Refresh product details recover current Inventory before rereading the selected product after an unavailable catalog read.
- Retain drafts, require current access before writes and never resend a save during read recovery.
- Retain schema 39 and all product, stock and original-operation history.

## 0.0.0-edge.104

- Keep a generic completed-save confirmation when current Inventory access changes, while closing product and receipt details.
- Restore access and refresh to read current details without repeating the save.
- Retain schema 39 and all product, stock and original-operation history.

## 0.0.0-edge.103

- Require explicit review when restored product details differ from a dirty draft baseline, even if the revision is unchanged.
- Preserve later input and untouched fields through historical original recovery; clean editors adopt current values.
- Retain schema 39 and all product, stock and original-operation history.

## 0.0.0-edge.102

- Enable original-save retry only with current management access, retaining the request and explicit read recovery after an unavailable inventory refresh.
- Reject trailing line terminators in published metadata product identifier schemas, matching runtime validation.
- Preserve schema 39, product details and all stock and original-operation history.

## 0.0.0-edge.101

- Publish optional product-change fields without empty-string defaults, so schema-driven clients preserve omitted values.
- Keep explicit clear, literal field validation, revision checks and original-operation recovery unchanged.
- Retain schema 39 and existing product, stock and history data.

## 0.0.0-edge.100

- Keep Brand on one line by rejecting Unicode line and paragraph separators while retaining the invalid draft for correction.
- Publish the exact signed-64-bit metadata revision range and strict single-line brand schema.
- Retain schema 39, existing product details and all stock and original-operation history.

## 0.0.0-edge.99

- Read and edit optional product brand and plain-text description from Inventory.
- Preserve independent drafts, untouched description line endings and deliberate concurrent-change review.
- Recover an unconfirmed original save without an automatic resend or a duplicate change.
- Upgrade to schema 39 while preserving product, location, stock and original-operation history; retain the prior app and its compatible cold data for rollback.

## 0.0.0-edge.98

- Keep independent new-location and rename drafts through a failed inventory refresh.
- Show current read-retry or access guidance while preserving the earlier save result.
- Require fresh review when a recovered location has a newer revision; retain schema 38 and original operations.

## 0.0.0-edge.97

- Preserve every admitted literal location name in saved results and unchanged drafts.
- Keep later typing, navigation and newer editors in control of focus after location feedback.
- Respect task-read access when showing archive hints while retaining every archive safety check.
- Retain schema 38, stock history, current permissions and original-operation recovery.

## 0.0.0-edge.96

- Rename, archive and restore named storage locations while retaining their identity and movement history.
- Explain stock and pending-effect preconditions, preserve rejected drafts and recover original changes without repeating them.
- Keep archive and restore confirmation accessible with English keyboard and narrow Spanish touch controls.
- Keep the previous app and its compatible data together for rollback; older versions cannot open upgraded storage.

## 0.0.0-edge.95

- Offer localized recovery and one deliberate retry for an expired or invalid standalone sign-in.
- Preserve strict API rejection, current verified access, household records and the original authentication limits.
- Keep recovery guidance readable and focused with keyboard and narrow touch layouts.

## 0.0.0-edge.94

- Recover historical task results without trying to open rolled-away tasks or material cycles.
- Preserve original receipts, unrelated drafts and current authorization; retain read retries for genuine failures.

## 0.0.0-edge.93

- Offer reviewed skips only for currently eligible overdue work under the enabled missed-work policy.
- Preserve current preview/apply fences, work history and original-request recovery.
- Keep scheduling controls within their card on narrow screens.

## 0.0.0-edge.92

- Explain schedule-preview collisions without assuming whether the conflicting dates belong to retained work or the proposal itself.
- Keep the same proposal correction, focus ownership and original-request recovery.

## 0.0.0-edge.91

- Retire proposal-specific overlap feedback when selecting another task or entering read-only access.
- Preserve journal errors and original-request recovery across those changes.

## 0.0.0-edge.90

- Explain recognized schedule-preview overlaps in English and Spanish and offer correction without losing the proposal.
- Focus the recovery notice unless newer input, navigation or access changes have taken over.
- Preserve generic rejection, uncertain-request recovery, current permissions and schema-37 work.

## 0.0.0-edge.89

- Keep a saved-change notice and explicit read retry when current task access cannot be loaded.
- Reveal receipt details only after fresh access matches the same household and member.
- Preserve the confirmation across repeated read failures; retire it on navigation, participant changes or lost permissions.
- Focus read recovery for unavailable or invalid responses, preserving drafts and original operations.

## 0.0.0-edge.88

- Keep the focused saved schedule result visible while later task settings expand above it.
- Retire that visibility continuation on newer keyboard, pointer or scroll input, result replacement or removal.
- Remove the embedded review's unused viewport-height space and preserve schema-37 records, drafts and receipts.

## 0.0.0-edge.87

- Refresh the authorized Tasks list and selected occurrence after a saved schedule change or original-apply recovery.
- Retain the saved receipt and unrelated drafts when a current task read fails; retry the read without another mutation.
- Retire late refreshes and receipts after navigation or a verified context change.
- Preserve schema 37, current permissions, original requests and the exact published ha-ui cohort.

## 0.0.0-edge.86

- Preserve complete Unicode names and reasons at their existing limits, retaining overlong drafts for correction.
- Keep full reward histories readable and long reward forms within narrow screens.
- Improve dark primary-action contrast and keep focused reward names below fixed navigation.
- Preserve schema 37, stock quantities, current permissions and original receipts.

## 0.0.0-edge.85

- Reveal the Inventory heading when returning from Shopping work further down the page.
- Keep repeated Inventory entry clear on mobile touch and desktop keyboard layouts.
- Preserve drafts, schema-37 notes, priorities, stock and original receipts.

## 0.0.0-edge.84

- Keep Inventory available when leaving Shopping during its own refresh or item lookup.
- Open current Shopping work when returning, preserving drafts and the original operation.
- Preserve schema-37 notes, priorities, stock and receipts.

## 0.0.0-edge.83

- Retire Shopping navigation queued before a section change, including while the product catalog is loading.
- Keep the destination you opened responsible for its reads and status; a later Shopping entry still refreshes its current list.
- Preserve drafts, original requests, schema-37 notes, priorities, stock and receipts.

## 0.0.0-edge.82

- Keep Stock usable when a former Shopping item read is denied; refresh retained Shopping work only after returning to its current destination.
- Explain the current Shopping, Inventory or combined permissions needed by each rejected operation, while preserving purchase drafts for correction and retry.
- Preserve schema-37 notes, priorities, selections and original-operation identity.

## 0.0.0-edge.81

- Keep Inventory and Shopping available when general household details cannot load but current household/member access remains independently verified.
- Keep the same verified household identity for pending requests and current permission revisions.
- Preserve schema-37 data, literal notes, original receipts and current server permissions.

## 0.0.0-edge.80

- Keep an interrupted Shopping or stock request bound to the verified household and member after reload.
- Preserve the matching owner's exact original request; retire older ownerless or unmatched browser packets without resending them. Committed server receipts remain available.
- Preserve schema-37 notes, priorities, stock and the existing packet format.

## 0.0.0-edge.79

- Keep Shopping headings and selected items visible below fixed navigation after keyboard, touch and history entry.
- Let a later user focus win over a pending item scroll and use Shopping-specific loading guidance.
- Disable source actions on retained data and return from item links to the general shared list.
- Preserve Edge.78 schema-37 records, literal notes, priorities, ledger and original receipts.

## 0.0.0-edge.78

- Open Shopping directly from the localized household tabs, Overview item links and existing shared shopping fragments.
- Keep Inventory for products, stock, locations and materials while preserving same-participant drafts and one original-operation recovery owner.
- Retain last-loaded Shopping information after failed reads, distinguish denied access and restore contextual focus during rapid history navigation.
- Preserve schema 37, the stock ledger, original receipts and the published shared component cohort.

## 0.0.0-edge.76

- Publish the same shopping note character restrictions enforced by the command, including allowed tabs and line breaks.
- Preserve existing note values, validation errors, priorities and schema-37 data.

## 0.0.0-edge.75

- Reject unsupported C1 controls in shopping notes, retain accepted text and allow a corrected retry with the original request key.
- Keep existing schema-37 annotations and original receipts unchanged.

## 0.0.0-edge.74

- Keep shopping note and priority labels in the household interface's font with a generic fallback.
- Preserve the same schema-37 data, annotations and original requests as Edge.73.

## 0.0.0-edge.73

- Retain an optional literal multiline note and priority on each manual shopping request.
- Show independent request annotations in source details and preserve later drafts during original-request recovery.
- Use the published shared note and priority controls with English/Spanish, keyboard and mobile touch support.
- Migrate genuine schema-36/schema-20 data to schema 37; binary rollback requires the compatible image and cold private-data pair.

## 0.0.0-edge.72

- Retain each cancelled trigger's terminal receipt through checkpoint restoration and rollback.

- Enable an explicitly reviewed saved daily task with a narrow household-rule grant.
- Admit scheduled work durably, create tasks without a human session and show actual daily outcomes.
- Recover original controls after lost responses or reload without duplicating a grant or task.
- Keep approved household timing until explicit adoption; skip offline unadmitted times and retain admitted work.
- Preserve enabled daily controls after a new manual draft or loss of task-create permission, including revocation.
- Upgrade supported schema35/20 data to schema36. Rollback requires the protected compatible image/data pair.

## 0.0.0-edge.70

- Keep earlier products selectable while browsing additional material catalog pages.

## 0.0.0-edge.69

- Keep the selected task and earlier material usage when the first settlement detail read fails.
- Preserve the next closed completion without preparing or sending a consumption write.

## 0.0.0-edge.68

- Explain denied material access even before any product is selected.
- Return focus to the retained task title when clearing an unavailable material plan.
- Keep earlier usage and its next page after a temporary settlement preflight failure.

## 0.0.0-edge.67

- Keep current material settlement available when the task itself cannot accept another revision.
- Leave revision-dependent task actions disabled at their existing limit.

## 0.0.0-edge.66

- Preserve the displayed earlier material usage and its next page when settling the current completion.
- Keep that history continuation when recovering the original settlement after a lost reply.

## 0.0.0-edge.65

- Keep focused material choices and outcomes visible below fixed navigation.

## 0.0.0-edge.64

- Respect a newer keyboard target when a material control has a pending focus continuation.
- Retain the selected task, earlier usage and next page after a transient history-read failure.

## 0.0.0-edge.63

- Keep displayed earlier material usage when opening, refreshing or paging material choices.
- Preserve the next closed completion while preparing an unrelated task plan.

## 0.0.0-edge.62

- Keep the focused read-recovery control visible below fixed navigation inside Home Assistant.
- Preserve an unrelated open material draft while checking an already saved creation.

## 0.0.0-edge.61

- Clear the submitted material plan when creation is committed, even if reading the result fails.
- Preserve a later unrelated plan when checking an already saved creation.
- Focus Refresh tasks after a failed post-create read and retain focus while editing the next draft.

## 0.0.0-edge.60

- Keep the next closed completion reachable after settling earlier material usage.
- Preserve this continuation when recovering the original settlement after an interrupted reply.
- Retain the original cycle and intent identities without changing the reopened task.

## 0.0.0-edge.59

- Keep earlier material usage visible and explicitly recoverable after reopening a task.
- Clear the submitted material plan after recovering a committed task creation.
- Keep quantity edits focused without reloading household proof on each keystroke.
- Show exact planned completion decimals with the Spanish separator.
- Include optional Pantry plans, per-line outcomes and published ha-ui next.4 from the unaccepted Edge.58 preview.

## 0.0.0-edge.58

- Plan Pantry materials during ordinary, fixed and relative task creation.
- Show per-line actual consumption and explicitly settle pending usage or record a missing quantity.
- Retain drafts and exact original requests across failures, conflicts and recovery.
- Use published ha-ui next.4 so long mobile product menus preserve their scroll position.

## 0.0.0-edge.57

- Remove shared household/workspace facts when a protected response rejects the current session.
- Focus access verification and retain original requests for deliberate recovery without duplicate writes.
- Fence cancelled or retired responses from newly verified sessions.

## 0.0.0-edge.56

- Retire loaded Inventory data and management controls when current access is rejected.
- Continue a rejected barcode search to Refresh inventory, preserving the input for an authorized retry.

## 0.0.0-edge.55

- Align barcode HTTP validation and published API schemas with the supported printed GTIN lengths.

## 0.0.0-edge.54

- Continue keyboard focus to the current barcode result after confirmed changes and stale-removal review.
- Focus original-request recovery when an association write has an unconfirmed response.

## 0.0.0-edge.53

- Continue keyboard focus to the barcode result or retry control after a submitted search.
- Preserve focus that has moved to another control while the lookup is running.

## 0.0.0-edge.52

- Find a local household product from its printed GTIN barcode digits.
- Review a product association or removal before confirming, with current conflict recovery.
- Retain entered digits through failed reads and recover original writes after interruption.
- Migrate inventory from supported earlier schemas to schema 35. Keep the previous compatible image and cold data checkpoint for rollback.

## 0.0.0-edge.51

- Refresh the task list and selected detail together after a competing progress update.
- Preserve the proposed blocking reason while reviewing current facts.
- Keep the mobile task layout within the available width across system fonts.

## 0.0.0-edge.50

- Start, block and unblock eligible work from Tasks with an explicit confirmation.
- Preserve blocking reasons through conflicts and interrupted responses, with original-request recovery.
- Keep task primary actions readable in light and dark themes.

## 0.0.0-edge.49

- Enable assignment saving after the selected household members change.
- Explain unchanged selections and retain the guard when the same members are selected in a different order.

## 0.0.0-edge.48

- Assign, replace and release planned task assignees through the Tasks workspace.
- Retain selected household members while reviewing a competing update or correcting unavailable choices.
- Recover the original recorded assignment after an interrupted response.

## 0.0.0-edge.47

- Complete explicit runtime cleanup when SIGTERM requests a stop.
- Finish worker shutdown, identity disposal and installation-lease release before exiting successfully.

## 0.0.0-edge.46

- Keep the points-allocation cards readable in dark mode when managing tasks and household defaults.

## 0.0.0-edge.45

- Show every open household task occurrence and its current state in a native read-only Home Assistant list.
- Connect the task list with its own optional installation grant.

## 0.0.0-edge.44

- Show the complete outstanding shared shopping list as a native read-only Home Assistant entity.
- Connect it with its own optional installation grant.

## 0.0.0-edge.43

- Share the complete Overview low-stock product count with the native Home Assistant sensor.
- Use an independent read-only grant for each installation and channel.

## 0.0.0-edge.42

- Save and reopen inactive daily drafts with the exact local time and original receipt.
- Migrate SQLite to schema 34 and preserve the original enabled manual revision.

## 0.0.0-edge.41

- Preview five upcoming daily times with the household time zone and daylight-saving policy.

## 0.0.0-edge.40

- Clear open manual run history when Domus observes a change to the member's current access.

## 0.0.0-edge.39

- Review your previous manual automation runs from the saved rule, including the original task outcome and retained results from before restoration.

## 0.0.0-edge.38

- Enable a saved manual automation revision, run it with an original receipt, and disable future runs.
- Migrate SQLite to schema 33 while preserving saved draft revisions and receipts.

## 0.0.0-edge.37

- Retry a draft conflict review without losing the local edit or saving over a stale revision.

## 0.0.0-edge.36

- Keep the draft editor locked while opening a saved rule or checking for an interrupted save.

## 0.0.0-edge.35

- Show the latest saved condition when reviewing a conflicting draft revision.

## 0.0.0-edge.34

- Match the automation draft API contract to the exact supported revision range.

## 0.0.0-edge.33

- Save and reopen inactive manual automation drafts in Household settings.
- Preserve immutable revisions and recover a save after a lost response.
- Migrate existing data to SQLite schema 32. Keep the compatible backup for rollback.

## 0.0.0-edge.32

- Show the exact number of items still to buy and the first 25 shared-list items on Overview.
- Open the selected item in Inventory with keyboard or touch in English and Spanish.

## 0.0.0-edge.31

- Hide the stock condition selector when the catalog is unavailable and has no choices.

## 0.0.0-edge.30

- Keep manual previews available without a stock condition when the product list fails to load.
- Keep the draft while retrying the product list.

## 0.0.0-edge.29

- Preview a manual task proposal in Household settings in English and Spanish.
- Check an optional product condition against current available stock without creating a task.
- Keep the draft after a recoverable error or a return from another workspace.

## 0.0.0-edge.28

- Refresh the Family summary when the household week changes while Overview is open.

## 0.0.0-edge.27

- Show completed tasks and posted earned points for the current Family week on Overview.
- Open Family from the localized summary to review the full report and pending values.

## 0.0.0-edge.26

- Let people with task configuration permission set optional base points when creating a task.
- Keep the household default for title-only creation and accept localized decimal input.
- Explain how to correct a fractional amount when the current allocation requires whole base points.

## 0.0.0-edge.22

- Show completed tasks and posted earned points for the current Family week on Overview in English and Spanish.
- Open Family from the summary to review pending work and the full report.

## 0.0.0-edge.21

- Use singular units when reviewing an intake of exactly one item in English and Spanish.

## 0.0.0-edge.20

- Show products whose available stock falls below their replenishment minimum on Overview in English and Spanish.
- Keep the exact count and open Inventory to review stock and its available actions.

## 0.0.0-edge.19

- Show open scheduled maintenance for the next seven days on Overview in English and Spanish.
- Keep the effective deadline and open the existing Tasks detail from each item.

## 0.0.0-edge.18

- Reload the preview product list on return to Household settings and keep the draft.
- Let members retry an unavailable product list.

## 0.0.0-edge.17

- Preview a manual task proposal in Household settings in English and Spanish.
- Explain whether an optional stock condition matches using current available stock.

## 0.0.0-edge.16

- Show the effective date-only deadline in the task list and selected task detail.

## 0.0.0-edge.15

- Show exact counts of tasks due today and overdue on Overview in English and Spanish.
- Keep the effective deadline of each timed or date-only task and open its existing protected detail.

## 0.0.0-edge.14

- Use singular units for quantities of exactly one in the shared shopping list and purchase history in English and Spanish.

## 0.0.0-edge.13

- Record an optional store on a purchase session and show it in protected trip history.
- Migrate to schema 31 while preserving the original receipts for existing sessions.

## 0.0.0-edge.12

- Show assigned and unclaimed task summaries on Overview with exact authorized totals.
- Open a selected task through the existing protected Tasks detail in English and Spanish.

## 0.0.0-edge.11

- Use singular English and Spanish stock units when the displayed quantity is exactly one.
- Keep schema 30 and the location and transfer history from Edge.10.

## 0.0.0-edge.10

- Qualify storage locations, exact stock transfers and per-location balances.
- Pin the reviewed runtime and compiled UI for the schema 30 preview.
- Use a compatible pre-upgrade image and data checkpoint for rollback.

## 0.0.0-edge.9

- Recover the caller's original task action using its current recorded task authority, even when
  general operation browsing is disabled; retain the separate browsing permission boundary.
- Enforce shared Unicode code-point limits in task forms, preserve overlong drafts and show the
  field that needs correction; accept the exact limits for astral characters.
- Exercise restricted lost-response recovery and exact Unicode limits in both deployment modes,
  increasing the actual-image campaign to 44 household/task journeys per CPU.
- Replace the earlier Edge.8 candidate with a distinct immutable reviewed runtime.
- Retain schema 9, cold backups and the existing Core API permission scope.

## 0.0.0-edge.8

- Make Tasks the default household screen, with English/Spanish creation, list and detail.
- Claim and complete work as the current participant; approve, reject or reopen the current cycle.
- Review adjustable linked-material quantities without inventing stock or downstream delivery.
- Recover an uncertain original task request through an authorized read, without another command.
- Keep household administration available and move technical task details behind optional disclosure.
- Retain schema 9, cold backups, both CPU families and the existing Core API permission scope.
- Add eight task journeys to the actual-image browser campaign; owner adoption remains separate.

## 0.0.0-edge.7

- Require cold Supervisor backups so the app is stopped while its private SQLite data is copied.
- Document the brief interruption and current-identity revalidation after restart.
- Require explicit stop/backup/state-aware restart when capturing an older preview without this policy.
- Preserve the Edge.6 immutable runtime, schema 9, UI bytes and existing permission scope.
- Keep owner adoption, restore acceptance and required human UX verification pending.

## 0.0.0-edge.6

- Add the English/Spanish household administration workspace for roster, household, member,
  HA mapping/profile, public alias and private preference changes.
- Bind drafts and detached controls to the verified household; preserve exact original revisions
  and require explicit recovery after an uncertain response.
- Include SQLite schema 9 and verified upgrades from the installed Edge.5 schema-7 runtime.
- Preserve original operation history through supported restoration and compatible application/data rollback.
- Freeze Edge.5 independently and exercise the actual pinned Edge.6 image in both CPU jobs.
- Retain the existing private listener, nonroot server and Core API permission scope.
- Mark this configuration/schema boundary as breaking and pin the reviewed source/archive/payload.
- Keep actual owner adoption, required human UX, remaining domains and complete Stable acceptance pending.

## 0.0.0-edge.5

- Translate the technical membership status in both English and Spanish.
- Preserve the setup draft while switching languages with technical details expanded.
- Verify original receipts survive actual browser-tab closure without automatic duplicate work.
- Keep SQLite schema 7 and the existing identity, private listener and Core API permission scope.
- Pin the corrected reviewed source and its verified archive checksum as a distinct immutable build.

## 0.0.0-edge.4

- Add the English/Spanish household entry UI through the existing Ingress session and private listener.
- Require explicit household setup and own membership; retain exact original requests for deliberate recovery.
- Preserve in-flight command evidence when a stale close intent arrives; normal close resumes after completion.
- Build the exact reviewed UI with immutable Node/source inputs and include it in the installed Python wheel.
- Keep Node, browser fixtures and development dependencies out of the runtime image.
- Upgrade verified older data to SQLite schema 7, retaining identity, household records, history and replay guards.
- Mark the schema boundary as breaking; require explicit upgrade and reject old-image downgrade without changing data.
- Keep other domain screens, stable release and complete product acceptance pending.

## 0.0.0-edge.3

- Preserve complete original operation history separately from restored household state in SQLite schema 4.
- Add console-only restore preparation, verification, activation, status and interruption recovery.
- Retain a verified pre-activation source checkpoint; rollback also preserves newer replay evidence.
- Migrate only a verified target during restoration and retain original source data.
- Prevent reusing consumed or canceled recovery approval after restoring an older checkpoint.
- Mark the schema/history boundary as breaking: an older image must not open schema 4 or selected generations.
- Keep the complete product UI, live restore and production acceptance pending.

## 0.0.0-edge.2

- Add private persistent installation identity and SQLite household/member/policy/recovery services.
- Prepare only the app's own private data child, then run the server without root privileges.
- Require one to four fixed Home Assistant browser origins in the app configuration.
- Preserve data and original-operation receipts on restart; keep sessions in memory.
- Include manual snapshot creation/inspection and console-only recovery approval; restore remains pending.
- Keep the full household UI and production acceptance pending.

## 0.0.0-edge.1

- Add the native Home Assistant authentication preview without an additional sign-in.
- Bind the locally built app to reviewed runtime source and locked dependencies.
- Keep household commands, product UI and production acceptance explicitly pending.
