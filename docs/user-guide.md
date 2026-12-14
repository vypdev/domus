# Intended household journey

The Edge preview includes Overview, Tasks, Calendar, Family, Shopping, Inventory and
Household administration. This guide covers those workflows and the intended first integrated
release. See the [installation guide](installation-home-assistant.md) for the current preview and
the [roadmap](roadmap.md) for remaining work.

Open Domus with your own Home Assistant account. Ingress uses the existing HA session and standalone
offers HA sign-in. English and Spanish are supported. Your role controls permitted actions, with
backend checks applying even when a client presents an outdated button.

Each standalone sign-in attempt lasts five minutes. If Domus shows **Sign-in was not
completed**, choose **Sign in with Home Assistant** to start a fresh attempt and complete
it within five minutes. In Spanish, the screen says **No se ha completado el inicio de
sesión** and offers **Iniciar sesión con Home Assistant**. Household records are retained.
Domus waits for that deliberate action; an existing valid session continues normally.

During explicit setup, choose how administration maps from HA: all HA administrators by default, only the verified administrator completing setup, or an explicitly selected HA user. The default gives each proven HA administrator inherited Domus administration; ordinary users are not promoted by opening the app. An administrator configures household permission profiles and per-member exceptions. Known suspension or revoked authority still blocks access; changing a label or choosing another performer never changes the caller's permission.

## Household navigation

Once household access is verified, **Overview** jumps to your current household status and
**Tasks** opens the task workspace. **Shopping** opens the shared shopping list, purchases,
store sessions and receipts. **Inventory** opens products, stock and locations.
**Household** opens administration. The same links work in Home Assistant Ingress and
standalone. Use Tab and Enter or the browser's Back and Forward actions. Moving between
sections keeps an unsent draft in the current page; reload verifies access again and does
not restore an unsent administration draft.

Switching between Shopping and Inventory keeps your current forms, literal notes,
priority and selected work for the same verified household and participant. Use
**Refresh Shopping** for a fresh read. If a read fails, the last loaded information
and draft remain visible with an explanation; Shopping changes wait for a successful
refresh. Denied access hides private facts. **Check original operation** recovers an
uncertain request using its original identity. It does not clear an unrelated draft.
Signing out or changing household or participant retires protected work. In Spanish,
these controls are **Compras**, **Actualizar Compras** and **Consultar operación original**.

`#shopping` opens Shopping directly. Previously shared `#inventory-shopping/…`
item links still open and focus the matching Shopping row. Unknown or malformed
fragments show Overview without submitting a request.

### Task summary on Overview

**Overdue** shows open tasks past their deadline. **Due today** shows open tasks
due on the current local day whose deadlines are still ahead or due now.
Timed deadlines use the household time zone. Date-only recurring deadlines
use their saved scheduling time zone and stay due through that day.
**Upcoming maintenance** shows open scheduled tasks from tomorrow through
the seventh upcoming local day, in date order.
**Assigned to me** shows your assigned, in-progress, and blocked tasks.
**Unclaimed tasks** shows household work in the available state.

Each group shows an exact total and up to 25 items. Select a task to open
its current details in Tasks. Use **Retry task summary** if the summary
could not be loaded. Access follows your current Tasks read permission.

### Stock summary on Overview

**Products below minimum** shows products whose available stock falls below their configured
replenishment minimum. Available stock accounts for quantities reserved for tasks. Purchased
items count as stock after their physical receipts are posted to Inventory.

The summary shows the exact product count and up to 25 products, with the available and minimum
quantities in each product's base unit. Select **Open Inventory** to review stock and take any
actions your role allows. Use **Retry inventory summary** if the summary could not be loaded.

## Task workspace

- In **Tasks**, open **New task**, enter a title, optional instructions and priority, then choose **Create task**. The title-only flow creates actual work, not a schedule draft.
- If your current access allows linking Pantry products, choose **Add materials** in the creation
  form. Choose a product, then **Add to plan**. **More products** shows the next bounded page;
  selected lines remain in your plan. Edit quantities using the displayed units: pieces use whole
  amounts, while grams and millilitres allow up to six decimal places. A comma decimal separator
  is accepted. Zero means none planned. You can remove individual lines or **Remove material plan**.
  The same plan is available for ordinary, fixed and relative tasks. Planning does not consume stock.
  A failed choice read retains the draft; use **Refresh material choices** to review current products.
  If access changes, private choices disappear and creation waits for you to review or explicitly
  remove the retained plan. Creating a task with only a title remains available under task creation access.
- If you can configure tasks, use **Base points (optional)** to set the amount for this task. Leave it
  empty to use the household default. Enter 0 to 10,000 points with up to two decimal places. The
  saved amount appears with the creation result. If the household conserves total points or gives
  each participant full points at whole-point precision, use a whole amount or ask a points manager
  to select two decimal places. Check **Family** after completing the task for posted points.
- Select a task to inspect it. **Claim task** assigns eligible work to your own verified membership. **Mark done now** records you as the performer at the current server-anchored time.
- For work from a current fixed or completion-based recurrence, **Recurring task template** shows
  the current template separately from that task's saved instructions. A task manager can choose
  **Edit template**, change its title, description or priority, then **Save template**. Titles allow
  up to 160 Unicode characters; optional descriptions allow 4,000. For example, correct only the
  title to preserve the exact existing instructions, or deliberately replace the instructions and
  choose High. The change applies to work generated later. Every already generated task keeps its
  saved content, including future tasks. Paused recurrences retain their current template; retired
  recurrences and archived definitions have no edit action.
  An unchanged form cannot be saved. A template at its last revision directs you to the
  installation operator while retaining existing work. **Cancel** closes an unsent draft. A concurrent edit retains
  your input and requires **Review current template** before a separate deliberate save. An
  interrupted reply requires **Check saved request**, which checks the original save and does not
  send it again. A saved confirmation followed by a read failure means the save completed: use
  **Refresh template** to read current facts without saving again. This retry does not depend on
  the task list being available. Read-only access permits viewing; losing management access removes
  the editable draft and protected original while separately authorized Tasks reads remain available.
- When task management is allowed, **Change assignment** opens the current planned
  assignees. Select up to 32 active household members and choose **Save assignment**.
  Saving becomes available when the selected members differ from the current assignment.
  **Clear selection** prepares a release where the task state permits it. A task
  in progress needs at least one assignee. **Cancel** closes the editor.
  If someone else changes the task, your selection remains available. Use
  **Review current assignment**, then save deliberately. **Refresh assignment
  and members** reloads the current task and available people after a read failure.
- **Start task** moves eligible assigned work into progress. **Block task** requires
  a meaningful reason of up to 1000 characters. **Unblock task** returns work to
  its existing assignees, or makes unassigned work available. Review the proposed
  state and choose **Save progress**. **Cancel** closes the confirmation.
  The saved reason remains visible while blocked. If the task changes, your
  proposed action and reason remain available for **Review current task** and a
  separate save. An unavailable action offers refresh and cancellation.
- Restricted performers require adult approval by default. An authorized adult can approve or reject the current cycle; rejection and reopening require a reason. Reopening preserves the previous cycle and its verification evidence.
- If a task already has linked materials, review its quantities before completion. Decimal input is converted exactly, including a comma separator, and the linked unit's precision is enforced. Zero means unused. Separate-recording tasks do not silently submit planned consumption.
- After completion, **Material consumption** shows each product separately, with its planned and
  actual quantity, unit, source and confirmed consumption. An unused zero has no stock movement.
  Task completion, approval and points remain separate from a pending material result. Replenishing
  stock or restoring access does not settle usage automatically. Follow the pending explanation,
  review Inventory if needed, then choose **Settle pending usage** when authorized. For an existing
  task whose actual quantity has not been recorded, enter that quantity and a reason, then choose
  **Record actual usage**. A concurrent change retains your draft and requires **Review current usage**
  before a deliberate save. This interface does not edit consumption that has already posted.
  After reopening, choose **Review earlier usage** to inspect each closed completion, including
  pending consumption. **Next closed completion** advances one bounded page. Settlement still names
  the original cycle and rechecks current authority; it does not complete or approve the reopened task.
- A lost reply leaves a visible saved request. **Check saved request** reads its original result without sending another change. New changes remain blocked while an earlier request is unconfirmed. Resolved browser records can be dismissed without deleting server history.
- **Household** opens identity, participants, preferences and access settings. Task IDs, revisions and resolved recovery records stay in optional details. A saved language preference applies to both workspaces.

The workspace uses the server's current allowed actions. Read-only HA outage grace permits local queries until the original session deadline and blocks changes. A changed account or membership retires the previous private draft.

The Points and Inventory consumers record their own effects. Check Family for posted points and the task material outcome for posted stock movements or pending regularization. Use Family to review contributions and request optional rewards.

## Daily work

The development task API is documented in [task execution](tasks/execution.md), with
[operation/recovery guidance](tasks/operator-recovery.md) and [migration limits](tasks/migration.md).
The following sections combine current task workflows with the intended release scope.

Create a task with only a title, then optionally set category, priority, duration, assignment, materials,
schedule, recurrence and verification. Claim available work or inspect assignments.
When completing, name the actual performers. A task awaiting verification does not award points yet.
For tasks with materials, review the planned amounts, adjust them to actual usage and submit them with completion. An unused material can explicitly have zero usage. The task can instead be configured for separate recording. Insufficient stock keeps the work completed and the affected consumption pending regularization; the result shows which material lines posted and which need review without inventing negative stock. Reopening or rejecting verification does not automatically return consumed supplies.
Adults need no verification by default; restricted performers require authorized-adult approval unless an administrator has explicitly configured a permitted task override. Recording someone else's work does not change that performer's role.
An adult with approval permission may approve work in which they participated by default. Household
configuration or an administrator-authorized task setting may require an adult who did not perform
that work instead. Restricted members cannot approve their own work.

Restricted members may confirm actual usage of the materials linked to a task they are authorized
to complete, without general inventory access. Household/task policy and explicit member denials
still apply. If the required material authority is absent, valid performed work stays recorded and
the result identifies material usage awaiting authorized follow-up. A later permission grant or
task approval does not silently consume that material.

Completing a recurring occurrence leaves its definition intact. Reopening retains history and reverses
awards with visible ledger entries.
If a prerequisite is reopened after dependent work was completed, that dependent keeps its completion and points. Domus marks the changed dependency for review and links the prerequisite; it does not reopen a chain of work automatically.

Calendar labels scheduled work, deadlines and actual completion separately. Fixed schedules keep their anchor
when completed late; relative schedules count from the actual work-completion date even when approval comes later.
By default the next occurrence appears when work is recorded, while any required approval holds its points. An authorized task setting can wait to show the next occurrence until approval, preserving the same due date.
When a daylight-saving change makes a scheduled time nonexistent, Domus keeps that occurrence and moves it forward to the first valid local time. The calendar shows the intended time and its adjustment; a 02:30 task in a 02:00–03:00 gap appears at 03:00.
When autumn repeats a local time, the task executes once at the first appearance by default. A household setting may select the second appearance; preview shows the resolved offset and preserves existing work.
Use month/week/day/agenda and member/category/status/priority/type filters.
Missed occurrences remain visibly pending by default. A per-task policy can change how missed work is handled; explicitly skipping work retains a skipped record and awards no completion points.
With **Allow reviewed skips** enabled, **Skip this overdue occurrence** is offered only for
available or assigned work that has never started and whose effective deadline has passed.
A date-only deadline becomes overdue on the next local date. Moving an occurrence changes the
deadline used for this decision. Completed, cancelled, already skipped and previously performed
work cannot be skipped through this action, including a completed task that has been reopened.
Open the scheduling review again to read current eligibility. Saved original requests remain
available without repeating their effects. See the [skip discovery qualification](evidence/fixed-skip-discovery-qualification.md).
Changing recurrence shows a preview of future changes. Only executions that have not started are updated; work underway and history remain. If someone starts a task after the preview, refresh the plan before applying it. Explicit exceptions and any overlaps remain visible for review.

## Supplies and shopping

### Inventory catalog and Pantry intake

Open **Inventory** to browse your household's registered products. Pantry shows
the recorded stock, the part reserved for work and the amount available after
reservations. Use **Show more products** when the current page is full.

If your household grants inventory management, enter a product name and select
pieces, grams or millilitres under **Register product**. The base unit stays fixed.
For opening stock or later additions, choose **Record stock intake** on the
product, enter the amount in its base unit and review the amount before choosing
**Confirm intake**. Pieces require a whole number. Grams and millilitres allow
up to six decimal places, using a decimal point or comma.

The result shows the amount recorded and its receipt details. If the result is
unconfirmed, choose **Recover original request** in the same tab. The original
key prevents a second stock entry, including after reload. A historical receipt
can be viewed after restoring a backup. Check the current recorded stock before
making another request.

### Product brand and description

Choose **Product details** on a Pantry product to read its brand and description.
These details load for the selected product. With current Inventory management
access, edit **Brand (optional)** and **Description (optional)**, then choose
**Save changes**. The product identity, name, base unit, stock and Shopping work
stay attached to the same product.

Brand accepts up to 160 characters on one line, including rejecting Unicode line and paragraph separators. Description accepts up to 1,000
characters, with line breaks and tabs. Text is literal: markup is never displayed
as HTML. Empty a field to clear it. Save is disabled until something changes;
an invalid draft remains available for correction. Changing only the brand keeps
the saved description exactly, including its original line endings.

If another member saves first, Domus retains your draft and shows the current
saved values. Choose **Review current values** before saving again. Your changed
fields stay in the editor; untouched fields adopt the current saved values.
Restoring a backup can also change the saved values; review them before saving
your retained draft, even if the revision number is unchanged.
If access changes after a confirmed save, a generic message keeps that completed
fact clear. Product facts and receipt details stay closed. Restore access and
refresh Inventory to read the current details; this does not repeat the save.
If an Inventory refresh fails, **Refresh product details** first rechecks Inventory
and then reads the selected product again. Your draft is retained and no save is
repeated automatically.
Each product keeps its own draft while you switch between product details in
the same verified household and member session. Closing or navigating the editor
does not cancel an admitted save. Changing the verified owner retires private
drafts and access to earlier pending work.

If current details cannot load, the editor preserves any existing draft and
offers **Refresh product details**. Saving requires current details and current
permission. An earlier saved-result message does not confirm that the current
read succeeded. If the save result is unconfirmed, use **Recover original
request**. This looks up the original save without sending it again. Only when
that original is confirmed missing does **Retry the original save** explicitly
send the same request and key. Historical results after a restore do not apply
the old change again; inspect current details before any new change.

In Spanish, the controls are **Detalles del producto**, **Marca (opcional)**,
**Descripción (opcional)**, **Guardar cambios**, **Revisar valores actuales**,
**Recuperar la solicitud original** and **Reintentar el guardado original**.

### Find a product by its printed barcode

In **Inventory**, enter the digits below the barcode and choose **Find product**.
Keep leading zeroes. Supported numbers have 8, 12, 13 or 14 digits and a valid
check digit. A match offers **Open product stock**. The lookup uses your current
household's local catalog and works with external internet access unavailable.

For an unlinked code, an inventory manager chooses a product from the Pantry
cards below. Use **Show more products** as needed. Choose **Associate barcode
with** that product, review its name and barcode, then choose **Confirm barcode
association**. Register the product first if it is absent from the catalog.

To change an association, choose **Remove barcode association**, review and
confirm the removal, then choose the replacement product. If someone changes
the association first, review the refreshed match before confirming again.
Use **Retry barcode lookup** after an unavailable read. The entered digits stay
in the field. A lost write response offers **Recover original request**, including
after reloading the same tab.

In Spanish, the main controls are **Buscar producto**, **Asociar código a**,
**Confirmar asociación del código** and **Reintentar búsqueda del código**.

### Movement history and corrections

Choose **Show movement history** on a product. Each entry shows its signed
quantity, unit, source, author and date in UTC. **Show older movements**
continues the current view. **Refresh inventory** shows newer entries. Movement
details identify the original and compensating entries when a correction is linked.

If you have inventory management access, choose **Adjust stock** in the history.
Enter a positive or negative quantity and explain the physical count or other
change. To undo an erroneous intake, use **Reverse this intake** on the original
entry and confirm the full removal with a reason. When the original quantity was
wrong, record the replacement quantity through normal intake after reversal.
Both actions use the product's existing unit and precision. Stock needed by
active reservations stays reserved. Review task usage and pending
regularization in **Tasks**.

If a reply is lost, choose **Recover original request** in the same tab, even
after reloading. A historical receipt can refer to a movement that was recorded
after the restored backup. Check the current history and balance before
submitting a new request.

### Storage locations and transfers

Choose **Show movement history** to see the product's recorded, reserved and
available stock at each location and across the household. Pantry remains the
location used by ordinary intake, adjustments, Shopping receipts and Pantry
replenishment.

With inventory management access, enter a name under **Storage locations** and
choose **Add location**. On the product, choose **Move stock**, select the origin
and destination, and enter the amount in its base unit. The form shows how much
stock is available at the origin after reservations. Choose **Review transfer**
and check the locations and amount before choosing **Confirm transfer**.

The two linked entries show where the stock moved, the amount and who recorded
it. If the quantity exceeds the available stock, revise it and try again. If
the result is unconfirmed, choose **Recover original request** before sending
another transfer. Check current balances when a restored request is historical.

Under **Storage locations**, choose **Rename** beside a named location to correct
its name. Review the current name and choose **Save name**. This keeps the same
location, stock and linked movements. Pantry keeps its built-in localized name.

Choose **Archive** for an empty location you no longer use, then confirm. First
move any recorded stock elsewhere and explicitly resolve any pending effect
bound to that location. General product demand without a location does not
prevent archiving. Archiving retains the name and movement history and removes
the location from new transfer choices. Expand **Archived locations** and choose
**Restore**, then confirm, to use that same location again. Archived names remain
reserved and count towards the 32 named locations.

If another change wins first, your draft stays in the form. Choose **Review
current location** before confirming against the new revision. An unconfirmed
write must be recovered through **Recover original request**. A historical
receipt after restoration does not repeat the old change; inspect the current
location and explicitly review a new change when needed. These actions require
current inventory management access; readers can still inspect the locations.

### Pantry replenishment

Each Pantry product shows its minimum, target and current amount to replenish
in the base unit. Available stock is recorded stock minus active reservations.
When available stock falls below the minimum, Pantry shows the amount needed
to reach the target. At the minimum or above it shows that replenishment is
satisfied. Refresh Inventory after stock or reservations change.

With inventory management access, choose **Edit replenishment** on the product.
Enter a nonnegative minimum and a target at least as large. Pieces use whole
numbers. Grams and millilitres allow up to six decimal places. Use a minimum of
zero to turn replenishment off. If another edit wins first, review the current
values and reopen the editor. If the reply is lost, choose **Recover original
request**.

### Shared shopping list

In **Overview**, **Items to buy** shows the exact number of outstanding items
and the first 25 in shared-list order, with their quantities and units.
Select an item to open **Shopping** and focus that row in the shared list.
If the item has been covered or removed, Shopping opens the current list with an explanation.
After a load failure, use **Retry shopping summary** to refresh the count.
In Spanish, these controls are **Artículos por comprar** and
**Volver a cargar el resumen de compras**.

Open **Shopping** to see the shared list. Use **Refresh Shopping** to read it again.
Each Pantry product shows the amount to buy and the contribution from Pantry,
Tasks and manual extras. Choose **Show shopping sources** to see the Task
material plans, matched reservations, available stock and incoming purchases
that affect the total. Task information appears for members who can read Tasks.

With shopping request access, add a Pantry product in its saved base unit or enter a
free-text name, amount and **Unit for this amount**. Choose pieces, grams, kilograms,
millilitres or litres. Pieces must be whole. Grams and millilitres allow six decimal
places; kilograms and litres allow nine and convert exactly to grams or millilitres.
Use a decimal point or comma, without grouping separators. An amount that is too
small or too precise is rejected; nothing is rounded. Free-text requests stay separate even when
their names match a Pantry product. A shopping manager can clear an untracked
extra from the list or a tracked extra from its source details. Changes to
stock, reservations and purchases recalculate automatic needs. Extras stay on
the list until a manager clears them. Use **Check original operation** if an
add or clear response is lost.

Each manual request can include **Note (optional)** and a **Priority**: Low,
Normal, High or Urgent. Normal is the default. A note can contain up to 1,000
Unicode characters, including emoji, line breaks and tabs. Its spacing is kept
and its text is displayed literally. The note and priority belong to that
request: tracked products show them on each manual source, while a free-text
extra shows its own. They do not change quantities or the list order.

If validation fails, correct the indicated field and submit again; the other
fields stay filled. After an uncertain response, recover the original request
before making another one. Checking an earlier result does not clear an
unrelated draft. In Spanish the fields are **Nota (opcional)** and **Prioridad**,
with Baja, Normal, Alta and Urgente as the choices.

In Spanish, choose **Unidad de esta cantidad**: unidades, gramos, kilogramos,
mililitros or litros. Lists, purchases and receipts show the saved canonical unit
(unidades, gramos or mililitros). After an uncertain response, **Original request**
or **Solicitud original** identifies the original name and canonical amount to check.

### Purchase sessions

In the shared shopping list, a shopping manager can choose **Add to purchase
session** on two to sixteen different items. Review the quantities you actually
bought, enter a name in **Store (optional)** if known, and choose
**Record purchase session**. Tracked quantities use each
product's base unit. Untracked extras keep the unit of their original request;
enter session amounts in the unit shown beside each item. Buying does not clear or
partially rewrite the manual request. If any selected
tracked product already has an open purchase, review that purchase and adjust
the selection before saving the session again.

Choose **Show purchase sessions** to browse trips by shopper and time, with the
store shown when provided. Open a session to see the store and the amounts
purchased, received, still due and awaiting Pantry
posting for each item. Use **Show physical receipts** on an item to record an
arrival, cancel the outstanding balance, or post a receipt to Pantry with the
required access. Manage manual extras
using their existing clear controls.

If the session response is lost, choose **Check original operation** and then
**Show recorded session** to open the saved trip.

### Shopping and physical receipts

In **Shopping**, choose **Show purchases**. With shopping
management access, select a Pantry product or enter an untracked item and record
the quantity bought. Tracked purchases keep the product's saved base unit. Untracked
items have the same unit choices and precision rules as free-text requests. A product can have one open purchase while some units
are still due or awaiting Pantry posting. The amount still to buy for Pantry
accounts for those incoming units.

Choose **Show physical receipts** on a purchase. Record the amount that arrived,
up to the amount still due. The purchase keeps its original quantity and shows
how much arrived and how much is still due. An untracked arrival is complete at
this point. For a tracked item, an inventory manager chooses **Post to Pantry**
on each physical receipt. The receipt then shows the linked stock movement.

If Pantry cannot accept the full receipt, make space and post that saved receipt
again. If a response is lost, choose **Check original operation**. After a
snapshot restoration, check the current receipt and stock before making a new
request.

### Voiding a physical receipt

With shopping management access, open **Show physical receipts** on a tracked
purchase with its balance still active. On the mistaken receipt, choose
**Void receipt**, review the quantity, enter a reason and confirm.

The original receipt stays in history with the reason, shopper and time of
the void. Its quantity returns to **Still due**. Use **Record physical
receipt** to enter the amount that actually arrived. An inventory manager can
then post the new receipt to Pantry. If the void response is lost, choose
**Check original operation**.

### Correcting a receipt already posted to Pantry

With both shopping and inventory management access, open **Show physical
receipts** on a tracked purchase with its balance still active. Choose
**Correct posted receipt**, review the full quantity, enter a reason and
confirm. The correction records a linked negative Pantry movement and
returns the same quantity to **Still due**. You can then record and post the
actual arrival.

The receipt history shows both movement identifiers, the reason, author and
time. Inventory shows the original entry and its compensating movement.
Review active reservations and any other open purchase for the product if a
correction is rejected. If the response is lost, choose **Check original
operation**.

A previous reversal made directly in Inventory is labeled separately in
receipt history. Its original operation remains available for recovery.

### Recording a physical return

With both shopping and inventory management access, open **Show physical
receipts** for a fully received and posted purchase item. On the receipt,
choose **Record physical return**, review the full quantity, enter a reason
and confirm.

Shopping keeps the original purchased and received amounts and shows the
return reason, author and time. Pantry records the exact withdrawal with a
link to the original intake. The shared list uses the resulting stock when
calculating replenishment.

Review active reservations if a return is rejected. A receipt already
corrected or returned has its history available for review. Choose **Check
original operation** when a return response is lost.

### Cancelling an outstanding purchase balance

With shopping management access, open **Show physical receipts** for the
purchase item. Choose **Cancel outstanding balance**, review the exact quantity
to cancel, enter a reason, and choose **Confirm cancellation**.

The item keeps its purchased quantity and receipt history. Its details show
the cancelled quantity, reason, shopper and time. Inventory managers can still
post any physical receipts that were already recorded. Cancelling the balance
removes that quantity from incoming supply so unmet Pantry and Task demand
can return to the shared list. If the response is lost, choose **Check
original operation**.

### Subsequent supplies workflows

Add products independently from package formats and locations. Receive physical quantities into their base unit.
Record consumption explicitly in Tasks.
Scan a barcode with the camera or enter it manually. Domus searches local products first. If an administrator configures Internet product lookup, you may retrieve a candidate and review its source before importing it. External unavailability does not block local search or manual creation.

## Participation

**Your participation this week** on Overview shows your completed tasks and posted earned points
for the current Family week. The week starts on Monday in the household time zone. Select
**Open Family** for the full report, including work awaiting verification and approved points
awaiting posting.

Open Family to see your balance, point history and recorded work. Select a week or
month using a date in that period. The household time zone determines where the
work belongs. Sunday work stays in Sunday's week if it is approved on Monday.
The report separates estimated points awaiting verification and points awaiting
posting. Points become available when posted.

History shows the work, approval and posting times separately. A reversal stays
linked to its original award and corrects the earned points in the work period.
Family shows elapsed time for completions with a recorded start and identifies
how many completions contributed to that estimate.

Administrators can change the household default under **Family → Points allocation**
or set a **Task override** on a task. **Use household default** clears the override
for future completions. Choose a conserved split, equal shares with an explicit
rounding rule, full points for every participant, or administrator-entered manual
shares. Choose whole points or two decimal places.

Open **Preview points** in the task completion form. Select the participants who
performed the work and check the base points, individual amounts, and actual total
before recording it. The form asks for a new preview when the participants or
amounts change. Family history retains the applied policy, its revision, and the
actual amounts when you change settings or reopen a task.
Rewards are optional and do not control access to normal household responsibilities.
### Rewards

In **Family → Rewards**, check the catalog and the available balance. Select an
eligible reward and review its cost and remaining available points before
confirming. The request reserves its original cost. Posted points, active
reservations, and available points are shown separately.

Share the request code with a points administrator for review and delivery.
Administrators can enable rewards, manage catalog eligibility and prices, and use
a shared code to approve a request or record physical delivery. The request
history stays in the requesting member's workspace. Cancelling an open request
requires a reason and releases its reservation.

An approved reward may enter funding hold after a reversal. Family shows the
remaining shortfall, retained approval, and reservation. New earned points can
restore backing. The administrator records physical delivery as a separate action.
Delivery records one spending entry and releases the reservation. Spending is
shown in its posting period, while earned points belong to the work period.

A reversal can leave a negative posted balance after delivery. The delivered
reward remains recorded, and later earned points cover the deficit.

## Clear state and recovery

Loading does not mean zero records. A saved task with a pending HA update is still saved.
A conflict keeps your entered values; review the latest record before resubmitting.
If the server is unavailable, your unsaved screen draft is not falsely labeled as committed or queued for offline sync.
Use the operation/history link to inspect what succeeded and what remains.

## Household automation

In **Household**, open **Automation preview**. Enter the title of the task the manual
rule would propose. To preview a stock condition, select an existing product under
**Stock below minimum (optional)**. Choose **Preview rule** to see the proposed task
and whether the product's available stock is below its configured minimum.

Previewing makes no changes. Update the title or condition and preview again to use
current stock. If the preview is temporarily unavailable, retry with the same draft.
If the product list fails to load, you can preview without a stock condition or
choose **Try again** to reload the list with your title intact.
Your current household grants control access to the form.

Choose **Save draft** under **Automation drafts** to record the first revision.
Choose **Open** beside a draft to load its latest revision. Saving edits appends a
revision. **Review latest revision** shows a conflicting edit so you can decide
whether to keep your own changes on the new revision. If the save could not be
confirmed, choose **Check original save** to recover the operation without
creating a duplicate. Grouped conditions are available to read and preview.

### Run a saved revision manually

Open or save a draft and find **Manual automation**. Choose **Enable saved revision**
and confirm the title and revision. **Run manually** opens a confirmation for the
enabled revision. Saving another draft revision leaves the enabled revision available
until you explicitly enable a different revision or choose **Disable future runs**.

Domus checks current grants and stock when you confirm **Run this revision**.
When the stock condition matches, **Open created task** opens the task from the run.
When it does not match, the receipt explains why the run created no task. If the
revision changed while you were confirming, review the current rule and confirm again.

If the result was interrupted, choose **Check original request**. The same request can
recover its receipt after reload. Following restoration, a historical receipt shows the
original outcome and its operation ID. Disabling continues to preserve committed runs
and their tasks. See the [automation specification](../specs/household-automation.md)
for the remaining editor, runtime and Home Assistant work.

### Review previous manual runs

Open a saved rule in **Household** and choose **Show run history**. The list
shows your latest runs for that rule, with the recorded time, revision and
task outcome. Choose **Older runs** for earlier results or **Recent runs**
to refresh the first page. Use **Try again** if an older page is temporarily
unavailable. Return to **Recent runs** if the page has expired.

A retained result is marked as being from before restoration. **Open created
task** opens the original task when it belongs to the active household data
and you can still read it.

### Preview a daily schedule

In **Household**, open **Daily schedule preview**. Enter **Time each day** in
24-hour format, such as `07:30`, then choose **Preview daily times**. The five
upcoming dates use the household time zone and the current server time.

During a spring clock change, the preview shows the requested time and the
first valid time after it. During an autumn clock change, it labels the first
or second occurrence according to the household's repeated-time setting. Use
**Try again** to refresh a failed preview with the same time. The preview
leaves your saved automation rules and household records untouched.

### Save an inactive daily draft

Enter the proposed task title in **Automation preview** and choose **Daily**
under **Trigger** in **Automation drafts**. Use **Daily schedule preview** to
enter the time and check the five upcoming dates. **Save draft** records the
time with the task proposal and its optional stock condition. Reopening the
draft restores its saved time.

Saving a daily draft leaves the existing enabled revision unchanged. A previously
enabled manual revision keeps its original run and history controls. Use **Check original save** after an
interrupted response. When another edit saved first, **Review latest revision**
shows its trigger and saved time so you can review it before choosing whether
to keep your own edit.

### Enable and manage a daily task

Open a saved Daily draft and find **Daily automation**. Review the saved task,
conditions, revision and five upcoming times, then choose **Enable this daily
revision** and **Confirm**. Unsaved edits do not change that reviewed revision.
Enabling replaces any enabled revision of the same rule.

```mermaid
flowchart LR
  Save[Save Daily draft] --> Review[Review task and timing]
  Review --> Enable[Confirm daily permission]
  Enable --> Run[Domus checks each eligible day]
  Run --> History[Review daily history and task]
```

The permission belongs to the household rule. The rule keeps running if the
person who enabled it leaves or loses permission. Creating or renewing that
permission requires automation administration and task creation. An automation
administrator can still disable an enabled rule without permission to create
tasks. The browser can be closed while Domus runs the rule.

If the result is unknown, choose **Check original daily request**, including after
reloading. A recovered success keeps its original rule and operation reference.
**Refresh daily review** reads its current state without enabling it again. Your
other unsaved draft is preserved; open the saved rule explicitly to edit it.

Choose **Show daily history** to distinguish an admitted run that is still waiting,
a created task, an unmet condition, a cancelled run and a denied run. **Open created
task** is available only when that task exists in the current data and you can read
it. A failed history read offers **Try again**; it does not mean no runs exist.
Records from before restoration are labelled and never activate old work.

Times missed while Domus is stopped are skipped. Work already admitted is kept.
Changing the household time zone or repeated-time setting leaves the approved
schedule in use. **Review new household timing** compares both policies and their
resolved dates before explicit adoption. An unavailable approved policy cannot
silently switch to another policy.

Choose **Disable daily automation** and confirm to stop new effects and waiting
runs. Existing tasks and history remain. Saving a later manual draft does not
hide the enabled daily rule or change its grant. Re-enabling uses a newly reviewed
future time and does not resume a cancelled queue.

### Automation sequences

Open **Household**, find **Automation sequences**, and choose **Show sequences**.
Choose **Manual**, **Daily** or **When a task is approved** and add task, wait or Shopping request
steps in the order you want them to run. For an approval trigger, pick the task
definition under **Task to watch**. Use **Move up** and **Move down** to reorder steps. A wait uses whole
seconds. For example, enter `7200` for a two-hour wait. **Preview** checks the
condition with current household data. Enter a product ID to check whether its
stock is below the household minimum. **Group or negate this condition** lets
you require all or any members of a group, or reverse a condition. Use **Add
stock condition** inside a group to add another product check. The worker checks
the condition again when the run starts and keeps that decision for the rest of
the run.

The **Simple editor** is the default. Choose **Advanced editor** to add one
**conditional choice** among the ordered steps. Enter a stock condition, then
add at least one task, wait or Shopping request under **If condition matches**.
**Otherwise** is optional; an empty alternate continues to the next step.
Both paths can be reordered within themselves, and steps after the choice run
regardless of the chosen path. Preview shows both possible paths and which
condition is true with the current stock. That sample does not start a run:
Domus evaluates the condition again when execution reaches the choice, even
after a wait, and records the result before starting either path.

Both editor views use the same local draft and saved revision. When a plan has
a choice, Simple shows a read-only summary and **Open Advanced editor**; it
cannot save a shortened version of that plan. Switching views keeps unsaved
edits. The plan allows one choice, no nested choices, at most 64 semantic
nodes including its trigger, steps and condition nodes, at most 32 task
creations across both paths, and waits of
up to 2,592,000 seconds each. Save rejects an incomplete path or exceeded
limit without replacing the saved draft.

To request something from Shopping, choose **Add Shopping request**. Select a
Pantry product, a destination list and a positive quantity in the unit shown.
Review the amount and list before enabling the revision. The household rule
needs permission to add Shopping requests. When the step completes, the list
shows the new demand with its automation source. It changes no stock and leaves
the buying decision with the household.

**Save draft** keeps the plan inactive. Open the saved revision and choose
**Enable revision** to grant it permission. For a Daily sequence, review the
first scheduled time. When the household time policy changes, review the proposed
time for the enabled revision before choosing **Adopt new timing**. Run a Manual
sequence with **Run sequence**.

For an approval sequence, review the selected task before enabling. Only explicit
approvals recorded after activation can start a run. Completing a task without
review and rejecting a completion leave the sequence idle. If a task reopens
before Domus admits the run, history records the skipped approval. An approval
of a later completion can start a separate run.

If someone saves the same draft first, Domus keeps your edits and shows the
latest saved plan. Review both and choose **Keep my edits for the next
revision**, then save again when ready.

**Run history** shows the pinned revision, the saved wait deadline and each
settled step. A conditional run shows the chosen path, skipped steps and
the common continuation separately. An unfinished run keeps pending steps
visible; a stopped or failed run keeps prior effects and marks steps that
never ran. **Open request in Shopping** shows the settled request in its
destination list while the result is available. **Stop run** stops later work
and keeps the tasks and Shopping requests already created.
Replacing or disabling an enabled revision stops its pending runs. To recover
an uncertain request, choose **Check original request**. Domus offers to resend
the same request after it confirms the original is absent.

The [task sequence specification](../specs/automation-task-sequences.md) describes
the limits, saved timing and execution permissions. The [approval trigger specification](../specs/automation-task-approval-sequences.md)
describes the activation boundary and recovery rules. The [conditional choice
specification](../specs/automation-task-conditional-choices.md) describes
the two paths and durable decision.

## Channels and privacy

Stable is production; Edge is experimental and has separate data, credentials and HA identities.
No AI or external catalog is required. External calendar/export functions remain off unless explicitly configured.
