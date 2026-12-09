# Domus Edge

Development preview of Domus installed as a Home Assistant app. Open it through
HA's Open Web UI using your existing Home Assistant session.

Edge.133 lets automation sequences request an exact quantity of an existing
Pantry product in a named Shopping list. The update uses schema 44.

Edge.131 can start a sequence after approval of a selected task and shows skipped
approvals in run history. The update uses schema 43.

Edge.130 includes the full set of licenses and notices for the updated UI components.
It retains schema 42 and existing household data.

Edge.129 brings in the updated Home Assistant UI components from ha-ui.
It retains schema 42 and existing household data.

Edge.128 keeps daily sequences available to review and disable when the next
time cannot be calculated at the supported date limit. It retains schema 42.

Edge.127 clears the unavailable notice once the sequence information loads.
It retains schema 42.

Edge.126 uses the Domus text color for the sequence confirmation close icon
in both themes. It retains schema 42.

Edge.125 distinguishes the two occurrences of a repeated local time when
reviewing or confirming a daily sequence schedule. It shows the UTC offset and
explains when a clock change moves the next time. It retains schema 42.

Edge.124 keeps the recurring task template priority menu open during task-list
refreshes. It retains schema 42.

Edge.123 keeps local edits when a sequence draft changes elsewhere. Review the
new saved plan and choose to keep your edits before saving the next revision.
It retains schema 42.

Edge.122 adds grouped stock conditions and shows the enabled revision's next
time before adopting a household timing change. Run details show task links
according to current access. It retains schema 42.

Edge.121 shows permission to run the enabled Manual sequence, distinguishes blocked
execution in history and clears stale condition previews. It retains schema 42.

Edge.120 counts condition nodes in the sequence editor and validates failed wait
states when checking a snapshot. It retains schema 42.

Edge.119 adds sequences under **Household**. Add task and wait steps, preview
their condition, save a revision and enable it when ready. Each run keeps its
wait deadline across restart. Use **Run history** to inspect settled work and
stop pending steps. Keep the Edge.118 app with its schema-41 checkpoint for
rollback from the schema-42 upgrade.

Edge.115 includes named shared shopping lists. Use **Shopping view** to browse the
aggregate or a list and **Add a request to** to choose where an extra belongs.
Each draft keeps its request destination. General starts as the default list
and contains the existing manual requests and automatic needs after the
schema-41 upgrade.

Edge.112 shows the original name and piece amount for an interrupted free-text
Shopping request saved by an older client. Check its original operation without
changing the saved request or sending another write. Schema 40 is retained.

Edge.111 adds exact units to free-text Shopping requests and purchases. Choose
pieces, grams, kilograms, millilitres or litres; metric scales convert exactly
to the saved grams/millilitres without rounding. Requests retain their note and
priority, sessions keep each item's unit and untracked receipts never create
Inventory stock. Recover the displayed original before another uncertain write.
Schema 40 preserves prior Shopping and metadata history. Keep the prior app
with its compatible cold data copy; older applications cannot open schema 40.

Edge.110 lets task managers edit a recurring task's current title, instructions
and priority from **Tasks**. Later generated work uses the revised template;
every task already created keeps its saved content. Review competing or restored
content explicitly and recover an interrupted save before another change. A failed
template read keeps the selected task and entered content available for retry.
If management access is removed, the protected recovery request and its matching
prompt close together; other permitted tasks and saved requests remain available.
Schema 39 and existing task, material and Points history are retained.

Edge.105 makes **Refresh product details** recover current Inventory and then
reread the selected product after an unavailable catalog read. Your draft stays
intact; recovering reads never repeats a save. Schema 39 is retained.

Edge.104 keeps a generic confirmation if access changes after a completed save.
Product and receipt details close; restore access and refresh Inventory to check
current details without repeating the write. Schema 39 is retained.

Edge.103 requires explicit review if restored saved details differ from a retained
draft baseline, including when the revision number is unchanged. Your draft stays
intact, and only a deliberate save after review can apply it. Schema 39 is retained.

Edge.102 keeps original-save retry unavailable until current management access
is confirmed, with explicit read recovery and the original draft retained. Its
metadata identifier schemas match the API validation. It retains schema 39.

Edge.101 aligns the public metadata change schema with omission-preserves
behavior. An explicitly empty field still clears that value. It retains schema 39
and the same product editor.

Edge.100 corrects single-line brand validation and the published metadata revision
range. It retains schema 39 and the product details introduced below.

Edge.99 adds optional brand and plain-text description under **Product details**
in Inventory. Save only real changes, retain independent drafts and deliberately
review concurrent changes or recover an unconfirmed original save. A brand-only
save preserves the untouched description exactly. Schema 39 upgrades existing
products and location history; keep the prior app with its compatible cold data
copy for rollback because older versions cannot open upgraded storage.

Edge.98 keeps independent location drafts through a failed inventory refresh and
shows current recovery guidance while preserving the earlier save result. A newer
location revision still requires explicit review. It retains schema 38.

Edge.97 preserves literal location names and lets later typing or navigation keep
focus after location feedback. Archive hints respect current task access; every
archive still checks stock and directly bound effects. It retains schema 38.

Edge.96 lets inventory managers rename, archive and restore named storage
locations while retaining their identity and movement history. Move stock out
and resolve directly bound pending effects before archiving. Archived locations
remain available for an explicit restore and leave new transfer choices. Current
permissions and revisions protect changes; rejected or interrupted requests keep
their drafts and original-operation recovery.

Edge.95 explains when standalone sign-in was not completed and offers one action to start again. English and Spanish guidance preserves household records, existing verified access and the original five-minute attempt limit.

Edge.94 keeps recovered task results historical when restoration removed their effect. Checking the original request refreshes current tasks without opening rolled-away work or recreating it. New drafts and genuine read-retry guidance are preserved.

Edge.93 offers reviewed skips only for currently eligible overdue work. Completed, started, previously performed and already skipped occurrences keep their history and original requests. Scheduling controls fit the narrow card.

Edge.92 uses the same recovery guidance for dates that overlap existing scheduled work or each other. The proposed change remains unapplied; correct its dates or pattern and preview again.

Edge.91 retires the previous overlap notice when you select another task or access becomes read-only. Returning to a task opens a fresh review; saved original requests keep their existing recovery.

Edge.90 explains when proposed schedule dates overlap work that must be retained. Change the dates or pattern and preview again; the date, time, pattern and reason stay in the form. The focused notice remains visible unless newer input takes over. A rejected preview offers no apply action.

Edge.89 keeps a saved-change notice when current task access cannot be read. Use **Refresh tasks** to retry without repeating the change. The saved result returns after your access is verified; task details and schedule controls stay hidden until then. Navigation, participant changes and lost permissions retire the previous continuation.

Edge.88 keeps the saved schedule result in view when task settings finish loading later. Any newer keyboard, pointer or scroll input takes over. Embedded schedule reviews use only their content's height. Tasks, original receipts, drafts and schema-37 data are preserved.

Edge.87 refreshes Tasks after a saved schedule change or original-request recovery. The selected task and list show current facts while the saved receipt and unrelated drafts are retained. If reading tasks fails, use the focused **Refresh tasks** control without repeating the change. Navigation and verified participant changes retire the previous continuation. Schema 37, current permissions and original operations are preserved.

Edge.86 preserves complete Unicode names and reasons at their existing limits. Correct an overlong value without losing it. Long reward forms fit narrow screens, and their primary action and focused name remain legible in both themes. Stock, schema-37 data and original operations are preserved.

Edge.85 reveals the Inventory heading when you return from Shopping work further down the page. Reopening the Inventory tab also brings its heading into view. Drafts and original operations stay intact.

Edge.84 keeps Inventory available when you leave Shopping while it is refreshing. Returning opens the current Shopping work. Drafts and original operations stay intact.

Edge.83 keeps Inventory available when you switch to it while Shopping is waiting for product information. Return to Shopping to read its current list. Drafts and original requests are preserved.

Edge.82 refreshes retained Shopping work only after returning from Inventory. A Stock refresh does not repeat a hidden Shopping read. Denied operations explain the relevant Shopping, Inventory or combined access, while purchase drafts remain available for correction and retry. Saved notes, stock, selections and original receipts are preserved.

Edge.81 keeps Inventory and Shopping available when general household details cannot load but current access is independently verified. **Refresh status** retries those details. Existing permissions still control every action; saved notes, stock and receipts are preserved.

Edge.80 keeps each interrupted Shopping or stock request with its verified household and member after reload. An older pending browser request that cannot establish its owner is retired without resending it; review the current records before making another change. Existing server receipts and schema-37 data are preserved.

Edge.79 opens **Shopping / Compras** directly, keeps its heading and selected items visible below navigation, and returns item links to the general shared list. Inventory keeps products and stock. Switching between these two destinations preserves drafts and original-operation recovery. Failed reads retain entered work and offer **Refresh Shopping**; denied access hides private information. This update preserves schema-37 notes, priorities, stock and receipts.

Edge.75 rejects unsupported control characters in a shopping note while preserving
the accepted text for correction and retry.

Edge.74 keeps the note and priority labels aligned with the household interface's
typography, including when a named font is unavailable.

Edge.73 lets each manual shopping request keep an optional plain-text note and
a Low, Normal, High or Urgent priority. Notes accept up to 1,000 Unicode
characters, including multiple lines. Source details retain each request's own
note, priority and quantity. Correcting an error keeps the entered fields;
recovering an earlier request preserves a later unrelated draft.

Edge.72 enables saved daily task automations after reviewing the exact revision,
conditions and timing. The narrow permission belongs to the household rule and
continues without an open browser or its activating member. Daily history shows
actual tasks, unmet conditions and cancelled work. Recover interrupted controls
by checking the original daily request. Household timing changes retain the approved
schedule until explicit adoption; times missed while stopped are skipped, while
already admitted work is preserved. Disable future work without removing prior tasks.

Edge.70 lets Tasks plan existing Pantry materials for ordinary, fixed and relative
creation, review per-line usage and explicitly settle pending consumption. Reopening
retains each completion's earlier usage. **More products** keeps earlier catalog choices available
so a plan can combine products across pages. **Next closed completion** remains available
after settlement or original-request recovery, without changing the reopened task.
A saved creation clears its submitted material plan even if reading the result fails.
Use the focused **Refresh tasks** control to recover; checking an already saved creation
preserves a later unrelated plan. The recovery control stays visible below fixed
navigation, including when a long creation draft remains open. Opening, refreshing
or paging material choices preserves the earlier usage and next completion being reviewed.
A temporary history-read failure keeps the selected task and its continuation available for retry.
A later keyboard action keeps focus when a material control has a pending focus continuation.
Focused material choices and outcomes stay visible below fixed navigation.
Settling the current completion also preserves the earlier usage page and its next completion.

A denied material catalog explains how to recover even when the plan is empty.
Clearing a retained denied plan returns focus to the task title and preserves its text.
A temporary initial task-detail or closed-cycle read failure before settlement retains the earlier usage and next page;
no consumption is submitted until you explicitly retry.

Edge.32 shows the outstanding shopping count and the first 25 rows in Overview.
Select a row to open the matching item in the shared list in Inventory.

In Household settings, preview a manual task proposal and optionally check available
stock against a product's minimum. Edge.33 saves that rule as an inactive draft,
retains immutable revisions and lets you check the original save after a lost response.

Edge.38 enables an exact saved revision for an explicit manual run. Check the
original outcome after an interruption and open the created task from its receipt.

Edge.47 completes requested stops through explicit runtime cleanup. Restarting the
app retains its installation identity and original household operations.

Edge.48 lets task managers assign active household members, replace the selected
people and release eligible work from Tasks. A competing update retains the draft
for explicit review. Saved requests recover an interrupted assignment response.

Edge.49 enables assignment saving after the selected members change and explains
when the current selection already matches the task.

Edge.50 adds Start, Block and Unblock to Tasks, with a required blocking reason,
explicit conflict review and recovery of the original progress request.
Edge.51 refreshes both the list and detail after a competing progress update and
keeps the mobile task layout within the available width.

Edge.52 finds household products from manually entered barcode digits. Inventory
managers review a local product association or its removal before confirming.
Original-request recovery and current conflict review retain the entered code.

Edge.53 continues keyboard focus to the barcode result or retry control after a
submitted search.

Edge.54 continues keyboard focus after confirmed barcode changes and moves it to
original-request recovery when a write response is unconfirmed.

Edge.55 aligns barcode HTTP validation and published API schemas with the same
supported printed lengths.

Edge.56 retires loaded Inventory data when current access is rejected and focuses
Refresh inventory. An authorized refresh preserves the entered barcode digits.

Edge.57 hides all household information when the current session is rejected and
focuses **Reopen Domus**. Existing records and original requests are retained.
After verifying access, recover an interrupted request explicitly; reopening the
interface never repeats it automatically. Granular permission denials still offer
the corresponding workspace's current recovery action.

The current candidate uses SQLite schema 44. Keep a
compatible image and cold data backup before upgrading a previous preview.
See [installation and operation](https://github.com/vypdev/domus/blob/develop/addon-edge/DOCS.md) for the source pin and rollback
instructions.
