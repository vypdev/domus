# Installation and operation

The current Edge package contains the immutable runtime declared in
[artifact.json](artifact.json).

Edge.141 adds one conditional choice to an advanced automation sequence. The
Simple view summarizes branching rules without rewriting them. Preview shows
both possible paths; run history distinguishes the chosen path, skipped steps
and retained effects. Edge.141 recovers the version-2 admission receipt after a
lost response, shows both paths during concurrent-change review and guides a
denied run from its first pending effect. This candidate keeps storage schema 44. Stop the prior
Edge app and retain its compatible cold private-data copy before updating.
See the [automation user guide](../docs/user-guide.md#automation-sequences) and
[qualification record](../docs/evidence/automation-conditional-choices-qualification.md).

Edge.133 includes Shopping request steps to automation sequences and uses schema 44.
Stop Edge.131 and keep its matching schema-43 cold backup before upgrading.
Restore that backup with Edge.131 if you must roll back. See the
[automation user guide](../docs/user-guide.md#automation-sequences) for selecting a product,
choosing a list and opening the committed request from run history.

Edge.131 adds task-approval sequence triggers and uses schema 43. Before
upgrading from Edge.130, stop the app and preserve a matching schema-42
cold backup. Roll back by restoring Edge.130 and that backup together.
See the [automation user guide](../docs/user-guide.md#automation-sequences) for
selection, activation and the approval outcome in run history.

Edge.115 includes **Shopping view / Vista de compras** and **Add a request to /
Añadir una solicitud a**. Choose a view to browse existing needs and a
destination to enter an extra. Drafts follow their own destination. Household
Shopping managers can create or rename a list. A renamed default keeps its
role and existing requests. Check an unresolved original operation before
deliberately retrying it. A completed save clears its submitted request form
even after switching away and back. Other drafts stay available. Read-only
sessions can check the original receipt when authorized. Resending a named
request requires current write access and a deliberate action.

Schema 41 assigns historical manual requests to General, the household
default. Existing item identifiers, notes, priorities, stock, purchase and
receipt facts remain available. Stop the app and preserve its compatible cold
backup before updating. Roll back by restoring Edge.112 with the corresponding
schema-40 cold backup. See the [lists qualification](../docs/evidence/shopping-named-lists-qualification.md)
for the migration inputs and test coverage.

Edge.112 also displays the original name and piece amount when an older client
left a free-text Shopping request unresolved. **Check original operation / Consultar
operación original** checks that exact saved request without rewriting it or
sending another command. Schema 40 and the existing compatible cold backup
requirement are unchanged.

Edge.111 adds **Unit for this amount / Unidad de esta cantidad** to free-text
Shopping requests and purchases: pieces, grams, kilograms, millilitres or litres.
Grams/millilitres allow six decimal places and kg/litres nine; conversion is exact
and excessive precision rejects without rounding. Lists, sessions and physical
receipts display canonical pieces/grams/millilitres. Product and selected-request
units cannot be overridden. Buying does not clear an independent manual request.
An untracked receipt creates no Inventory stock or pending Pantry posting.

Schema 40 preserves old rows, notes, metadata and original requests. Before updating,
stop the app and retain its compatible cold backup. An older app refuses schema 40;
rolling back requires the prior app paired with its prior data. A prior browser
retains a new unit-bearing pending request and blocks another write. Re-upgrade
and use **Check original operation / Consultar operación original** before sending
anything new. See [the unit qualification](../docs/evidence/shopping-free-text-units-qualification.md)
for the distinct source, installed wheel, CPU image and Home Assistant gates.

Edge.110 lets task managers edit a recurring task's current title, instructions
and priority from **Tasks / Tareas**. Changes apply to work generated later;
every existing task keeps its saved content, including future tasks. A competing
change or restored content requires explicit review, even when its revision number
is unchanged. Your entered fields stay available. Check an unconfirmed original
save before another write; read recovery never repeats it automatically.
If a template read temporarily fails, the selected task stays available.
**Refresh template / Actualizar plantilla** retries the template read without
repeating a save. Keyboard focus returns to the template, or to its retry action
if the read remains unavailable, unless you have interacted elsewhere.
If template management access is removed, its protected recovery request and
matching uncertain-save guidance retire together. Independently permitted task
reads and unrelated saved requests remain available.
That candidate retained schema 39 and existing task, material and Points history.
Rolling application code back does not undo committed template edits or work
already generated. Keep the prior compatible application and its cold data copy.

Edge.105 retains schema 39 and optional **Product details / Detalles del producto**.
Inventory managers can edit Brand (160 Unicode codepoints on one line) and
Description (1,000 codepoints with line breaks and tabs), or clear either field.
Unicode line and paragraph separators are invalid in Brand; the entered draft
is retained. Changed details use their own bounded revision. Review a conflict
explicitly, including when a restoration selects different values with the same
revision, and recover an unconfirmed original request before another save.
Neither metadata editing nor recovery creates stock movements. The API publishes
these optional change fields without defaults: omit a field to preserve it, or
explicitly send an empty string to clear it. Original-save retry waits until current
management access is confirmed; refresh Inventory after an unavailable read.
If access changes after a completed save, generic completion wording remains
while product facts and receipt details close. Restore access and refresh to
read current details without repeating the write.
After an unavailable Inventory read, **Refresh product details** first recovers
current Inventory and then rereads the selected product. Your draft stays intact;
no original save is resent during this read recovery.

Before upgrading from schema 38, retain the prior Edge.98 application and its
compatible cold data together. Older applications cannot open schema 39. Updating
Edge.100/101/102/103/104 to Edge.105 preserves existing details without another schema upgrade.

In **Inventory / Inventario**, managers can **Rename / Renombrar** a named
location, or explicitly confirm **Archive / Archivar** and **Restore / Restaurar**.
Pantry keeps its built-in name. Archive requires an empty location with no live
effect directly bound to it; resolve those effects explicitly first. General
unlocated product demand and settled movement history do not block archive.
Names and identities remain reserved, and restoring makes the same location
available for new transfers. An unconfirmed write must be recovered through
**Recover original request / Recuperar la solicitud original** before another
write. A changed revision requires deliberate review and retains the draft.

Edge.98 retains schema 38. Failed inventory reads keep independent location
drafts within the same verified household. **Refresh inventory / Actualizar
inventario** reads current facts without repeating a change. If a recovered
location has a newer revision, review it explicitly before saving.

Edge.97 retains schema 38. Literal admitted names survive saved results and
unchanged drafts, and later typing or navigation keeps focus. Task-derived archive
hints require current task-read access; an archive still checks all directly bound
effects. Resolve a refused archive with a household administrator before retrying.

Edge.96 upgrades storage to schema 38 and is listed in `breaking_versions`.
Before upgrading, retain the previous Edge.95 application together with a cold,
compatible copy of its schema-37 owned data. An older application cannot open
the upgraded storage. Keep identity and generation journals with that data;
rollback needs the compatible application/data pair. The
[location lifecycle qualification](../docs/evidence/storage-location-lifecycle-qualification.md)
records the candidate and migration scope.

If standalone sign-in expires or its attempt is no longer valid, Domus offers localized recovery.
Choose **Sign in with Home Assistant / Iniciar sesión con Home Assistant** to start a fresh
attempt and complete it within five minutes. Household records and existing verified access are
retained. See the [sign-in recovery qualification](../docs/evidence/standalone-sign-in-recovery-qualification.md).

After restoration, checking an earlier task request keeps its original result clearly historical when its effect is absent. Current tasks refresh without reopening rolled-away work or creating it again. New-task drafts stay available. A genuine failure to read current tasks still offers **Refresh tasks / Actualizar tareas**. See the [task history recovery qualification](../docs/evidence/task-history-recovery-qualification.md).

In **Tasks / Tareas**, an enabled reviewed-skip policy offers the action only for
current unstarted overdue work. Reopening performed work does not make it eligible.
Saved original requests retain their read-only recovery. See the
[skip discovery qualification](../docs/evidence/fixed-skip-discovery-qualification.md).

Open **Shopping / Compras** directly for the shared
list, manual extras, store sessions, purchases and physical receipts. Open
**Inventory / Inventario** for products, Pantry, locations, materials and stock.
Overview item links and previously shared shopping fragments focus the same item
in Shopping. Unknown fragments fall back to Overview without a command.

A saved schedule change refreshes the currently authorized Tasks list and selected
task, including after checking the original apply request. The saved receipt and
unrelated drafts remain available. If reading current tasks fails, the focused
**Refresh tasks / Actualizar tareas** control retries that read without repeating
the change. A preview, an unconfirmed or rejected write, and a historical receipt
do not trigger this refresh. Leaving Tasks or changing the verified participant
retires the old continuation. See the [schedule refresh qualification](../docs/evidence/task-schedule-refresh-qualification.md).
The saved result stays visible if task settings finish loading later. Moving
focus, typing, touching or scrolling retires that visibility continuation.

If a temporary session or permission read fails after a saved change, a notice
keeps the read retry available without revealing the receipt details or offering
schedule commands. **Refresh tasks** verifies current access and restores the
result only for the same household and member. Losing access, changing the
verified owner or leaving Tasks retires that continuation.

If a schedule preview would create overlapping work, Domus explains that no change was
made. Adjust the dates or pattern and preview again. The entered date, time,
pattern and reason stay available, and a rejected preview offers no apply action.
The notice receives focus unless newer input has taken over. Selecting another task
or entering read-only access retires that proposal’s overlap notice. See the
[overlap feedback qualification](../docs/evidence/recurrence-overlap-feedback-qualification.md).

Switching between Shopping and Inventory keeps same-participant drafts, literal
notes, priorities, selected work and interrupted-operation identity. Use
**Refresh Shopping / Actualizar Compras** after a read fails. The last loaded
information and draft remain visible; Shopping changes wait for a fresh read.
Denied access hides private facts. **Check original operation / Consultar operación
original** checks the same original request and preserves unrelated work. Logout
or a verified participant/household change retires protected state. Navigation
itself never creates, posts, cancels or repeats a command.

A pending operation belongs to the verified household and member even after reload. The same owner keeps the original request bytes and key. Browser packets from an older version that cannot establish that owner, or that belong to another owner, follow the existing incompatible-scope retirement without a lookup or resend. Previously committed server receipts remain unchanged; review current records before submitting another change.

Returning from Shopping reveals the Inventory heading, even after working further down the page. Reopening either tab also brings its heading into view.

Leaving Shopping while its product information is loading or refreshing keeps the section you open responsible for its current status. Return to Shopping to read its current list and selected work. Drafts and original operations remain with the verified participant.

Stock refresh does not repeat a hidden Shopping read. Returning to Shopping revalidates its retained work with the current route. A rejected operation names the relevant Shopping, Inventory or combined access; purchase drafts remain available for explicit correction and retry.

If general household details cannot load, **Refresh status** retries them. Inventory and Shopping can continue only after current household/member access is independently verified. Existing server permissions remain authoritative for each read and change.

Product, Shopping and reward names retain up to 160 Unicode characters, including emojis. Location names keep their 80-character limit, stock and Shopping reasons 240, and reward-cancellation and schedule-change reasons 1,000. Correct an overlong value without losing the draft. A completed registration clears its validation and retains the chosen base unit for the next product. Long reward lists remain readable. The [Unicode qualification](../docs/evidence/unicode-text-limits-qualification.md) separates source, actual-image and installed acceptance.

Manual extras retain optional notes of up to 1,000 Unicode characters, including
line breaks and tabs, and Low, Normal, High or Urgent priority. Unsupported
controls remain rejected. Current permissions still independently authorize
shopping requests, shopping management and stock management. This presentation
earlier Shopping navigation change retained schema 37, ledger and original
receipts; it introduced no migration.
The [Shopping navigation qualification](../docs/evidence/shopping-workspace-navigation-qualification.md)
separates executed source checks from actual images and installed acceptance.

Schema 37 adds the two annotation columns while preserving existing manual
extras, daily controls and original receipts. Edge.73 is a breaking-version
boundary: retain the compatible Edge.72 image with its cold schema-36 private
data. An older image refuses upgraded data; restoring a household snapshot does
not downgrade that data. Current qualification and pending acceptance are
recorded in the [shopping annotation qualification](../docs/evidence/shopping-manual-annotations-qualification.md).

In Household, save a Daily draft, review its exact
task, conditions and next five resolved times, then explicitly grant daily execution.
This rule-owned permission does not depend on its activating member remaining present.
The worker runs without an open browser. **Check original daily request** recovers an
interrupted enable, disable or timing adoption, including after reload. **Show daily
history** distinguishes actual task creation from unmet conditions, waiting, cancelled
or denied work. New household timing is adopted only after explicit review.
Offline unadmitted times are skipped; admitted work keeps its original facts.
The prior daily-execution increment and its independent installed acceptance are
recorded in the [daily qualification](../docs/evidence/daily-automation-execution-qualification.md).

In Tasks, **Add materials** plans existing Pantry products
for ordinary, fixed and relative creation. Review actual quantities with their displayed units,
including zero for unused materials. **More products** keeps earlier choices available while you browse later pages.
Refreshing material choices checks the catalog again and retains draft quantities. Each result shows confirmed, unused or pending consumption
separately from task completion and points. After reviewing stock or access, choose
**Settle pending usage** explicitly. Existing separate-recording tasks offer **Record actual usage**
with a quantity and reason. Failed reads, competing changes and interrupted replies retain the
draft or exact original request for deliberate recovery.
After reopening, **Review earlier usage** keeps pending consumption reachable under its original
completion cycle. Local material quantity edits retain focus without reloading household proof.
Spanish planned quantities use a comma while retaining their exact stored amount.
After settling a closed completion, **Next closed completion** remains available when
another page exists, including after recovering an interrupted settlement.
Settling the current completion preserves the displayed earlier completion and its next page too.
A committed creation clears its submitted material plan before any follow-up read.
If that read fails, use the focused **Refresh tasks** control. A later unrelated plan
is preserved when checking the already saved creation. The focused recovery control
remains visible below fixed navigation, even with a long draft open. Loading or paging
material choices preserves the displayed earlier completion and its next page.
A transient detail or history read failure retains the selected task, displayed completion and
continuation for an explicit retry. Deferred material focus respects a newer keyboard target and keeps its result visible
below fixed navigation.

If material access is denied before selection, the empty planner explains access review and
**Refresh tasks**. Removing the retained plan or its last unavailable line preserves the task
text and returns focus to the title when no material control is available. A temporary
initial task-detail or closed-cycle read failure before settlement keeps the displayed earlier
usage and its next page; retry explicitly. A denied session still hides private task and history facts.

If a protected response rejects your session, Domus hides
household information and offers **Reopen Domus**. Existing records and original requests
are retained. After verifying your access, recover an interrupted request explicitly;
opening the interface never repeats it automatically. Overview shows the signed-in member's completed tasks and
posted earned points for the current Family week. Open Family for the full report.
In Household settings, authorized members can preview a manual task proposal and
see whether an optional stock condition matches. Preview leaves tasks and stock unchanged.
Save a draft to reopen its exact definition or append a revision.
Use the original save receipt after an interrupted response. The editor
waits while Domus checks for a pending save or opens a draft.
Review the latest saved condition before keeping your edits after a conflict.
If the latest revision fails to load, retry the review from the same draft.
If the product list fails to load, the title-only preview remains available and
the draft is preserved while reloading the list.
People with task configuration permission can set optional base points when creating a task.
Leaving the field empty uses the household default. Home Assistant can read
the due-today and overdue task counts shown on Overview through a dedicated installation
grant. Enable the [native deadline sensors](../docs/tasks/ha-deadline-sensors.md) using
the optional `ha_deadline_digest` setting. Schedule uses `ha_calendar_digest`.
The optional [completion history calendar](../docs/tasks/ha-completion-history.md)
uses a separate `ha_completion_history_digest` and requires audience confirmation
before sharing recorded task titles and actual performance times. The [low-stock sensor](../docs/tasks/ha-low-stock-sensor.md)
uses `ha_stock_digest` to read the count from Overview. The optional
`ha_attention_digest` shares only the overdue-task and low-stock reasons in one
[read-only household alert](../docs/tasks/ha-attention.md). Confirm the receiving
Home Assistant audience before enabling it. The
[native shopping list](../docs/tasks/ha-shopping-list.md) uses `ha_shopping_digest`
for outstanding items and quantities. The
[open-task list](../docs/tasks/ha-open-tasks.md) uses `ha_tasks_digest` for
the titles and current states of all open household occurrences. The
[weekly Family points sensor](../docs/tasks/ha-weekly-family-points.md) uses
`ha_family_points_member` and `ha_family_points_digest` to share one member's
posted earnings after they approve the Home Assistant audience. The
[Family points balance sensor](../docs/tasks/ha-family-points-balance.md) uses
`ha_family_balance_member` and `ha_family_balance_digest` to share an active
member's posted balance with their separately confirmed audience. These
projections share the private app port `8100` and each requires its own
installation grant.

In Tasks, authorized managers can use **Change assignment** to choose active
household members and **Save assignment** to confirm a changed selection. The editor
explains when the chosen members already match the current assignment. Clearing it
prepares a state-permitted release. A competing update retains the draft for
explicit review. **Check saved request** recovers an interrupted assignment.

In Tasks, **Start task**, **Block task** and **Unblock task** confirm the currently
permitted progress change before **Save progress**. Blocking requires a reason
within 1000 characters and shows that saved reason beside the blocked task.
A competing update retains your proposal for **Review current task** and a
separate save. The list and selected detail refresh together after a competing
progress update. **Check saved request** recovers an interrupted progress change.

In Inventory, enter the digits below a barcode and choose **Find product**.
Keep leading zeroes. Supported GTIN values have 8, 12, 13 or 14 digits with a
valid check digit. A match offers **Open product stock**. An inventory manager
can choose a Pantry product, review its code and confirm the association.
Review and remove the current association before choosing a replacement.
Use **Retry barcode lookup** after an unavailable read or **Recover original
request** after an unconfirmed write. A submitted search continues keyboard
focus to its result or retry control when the read finishes. After a confirmed
change, focus continues to the current result. If a write reply is unconfirmed,
focus continues to **Recover original request**.

Edge.55 aligns HTTP validation and the published API shapes with the supported
printed barcode lengths. It retains schema 35 and the compatible Edge.54 data.

Edge.56 hides the loaded catalog, history and management controls when current
access is rejected. The submitted barcode search focuses **Refresh inventory**.
Refresh checks current access before showing stock again and retains the entered
digits. An unresolved original write remains available for recovery.

Edge.52 uses SQLite schema 35 and is listed in `breaking_versions`.
Keep a compatible image together with its cold schema-34 data for rollback.

Edge.47 completes explicit runtime cleanup when Home Assistant requests Stop.
Workers finish before identity disposal and installation-lease release. Standalone
shutdown reports its bounded delegated-grant cleanup result in the server log.

Enable a saved revision in Manual automation and confirm it before running.
The run receipt links to its task when the stock condition matches. Check
the original request after an interrupted response. Show run history lists
your own previous runs of the selected rule, with older pages on demand.
Daily schedule preview resolves five upcoming times in the household zone, including
the spring gap and the repeated-time setting.
Daily titles, conditions and local times can be saved and reopened as inactive drafts.
Edge.42 uses SQLite schema 34 and is listed in `breaking_versions`.
Edge.38 introduced SQLite schema 33.
Keep a compatible image and stopped-app backup before
upgrading from an earlier schema. A binary that expects the earlier schema
requires its compatible data backup.
A separate Supervisor repository source creates an independent app and data
directory. Check the source, installed version and app slug before using
a preview.


Install Domus Edge from the reviewed Domus development repository. In Configuration, set
public_origins to the URLs used to open HA, for example http://homeassistant.local:8123. Enter one to
four distinct origins without paths, credentials, queries or fragments, then start and select Open Web UI.
No password, copied token, OAuth callback or host port configuration is needed. The first installation
builds the reviewed runtime from an immutable source commit and frozen dependencies; allow the build
to finish before opening the UI.

The interface shows current verified household access in English or Spanish. It creates one private
installation identity and SQLite schema, retaining both across restart/update. It never implicitly
creates a household or member. The household/member/policy APIs and console-approved recovery are
included. Household setup and own membership require an explicit reviewed action; opening or
refreshing the page never creates either. The default setup maps current HA administrators to Domus
administrators. Pending membership does not grant household access. Original-request recovery reuses
the exact original key after fresh access checks; it never automatically repeats a command. Close
is available after the bounded in-flight command settles; it clears owned browser recovery data
and does not revoke HA sign-in. A stale close intent during a command is refused, not queued.
Existing sessions have bounded local read access
during HA outages; writes require fresh proof. Failure never grants default administrator access.

The container requests Core API access to verify individual HA users. HA grants this technical
connection administrator privileges, which the app never treats as the human's permissions.
It requests no Supervisor management API, host port, host network, privileged capabilities, devices
or host-directory mounts. A short container-root launcher prepares only /data/domus and then clears
supplementary groups and executes the server as UID/GID 65532. Existing data must already have the
correct private ownership/mode; there is no recursive repair or root server fallback. Domus reads the Supervisor-provided
credential into private runtime memory and does not write it into its web page, logs or business
storage. HA/Supervisor owns provisioning and the credential's platform lifecycle.

Stop the app to close its local sessions and release storage locks. Household records and original
operation receipts remain in /data/domus. Do not remove the installation marker, copy SQLite alone
or share this data with Stable. Edge.3 includes console-only restoration to a new verified generation;
it preserves later operation evidence without reapplying rolled-away effects. Stop the app before
restore preparation/activation. Inspect and resume the same activation ID after an uncertain result.
The retained source-checkpoint supports deliberate rollback reconciled against the latest history.
Do not switch root pointers or run an older image manually. See the
[restoration guide](https://github.com/vypdev/domus/blob/93d7d77b98a196640bf0049bca36a3d90b7a5857/docs/restoration.md)
for the exact console commands. Restore is not available from the household entry interface.
App removal with data
deletion removes the app's private records; use deliberate operator backup procedures before removal.
Changing public_origins requires a restart. Edge.2, Edge.3 and Edge.4 are marked as breaking versions
so an unattended update cannot cross their configuration and schema/history boundaries. Edge.4
migrates existing verified schema 3/4 data to schema 7. Old Edge.2/3 images must refuse the new data
without changing it; they cannot be used directly as a downgrade. Recovery requires a compatible
image/data checkpoint pair. Preserve the original pre-upgrade data checkpoint for deliberate
rollback. A passing build is separate from actual upgrade, restore and owner adoption evidence.
Edge.5 keeps schema 7 and supports the same owned Edge.4 data without a schema transition. It
localizes the technical state as well as the main heading. Its reviewed immutable source is a new
build; the previously published Edge.4 source pin is not changed.

Edge.6 adds the household administration workspace and upgrades supported owned data to schema 9.
An authorized participant can inspect permitted roster facts, review household/member/access-policy
changes and manage their own private preferences. An optional alias changes presentation while the
canonical HA account remains the identity. Each form preserves its independent original revision.
A changed or missing verified household clears private drafts, including detached confirmation controls.
Opening, translating or refreshing a view sends no household mutation.

Edge.6 is listed in breaking_versions because it crosses the schema-9 boundary. Home Assistant
requires attention before automatic updates install or cross a listed version; see its
[app configuration reference](https://contributors.home-assistant.io/apps/reference/configuration/).
Preserve a complete owned pre-upgrade checkpoint, installation marker and operation history.
Restoring an earlier household state uses the schema-9 console workflow with the compatible runtime,
retaining later original-operation evidence. A verified compatible application/data pair supports
binary rollback. Old Edge.5 and earlier images refuse schema 9 without changing its files; choosing
an earlier household snapshot does not make a schema-9 generation readable by those images.

The Edge.9 artifact declaration fixed the reviewed source/archive and all 151 Python/four UI
file fingerprints. Application CI builds the actual pinned installer image on amd64 and aarch64,
checks those bytes, exercises its native restart/authority boundary and standalone UI, and runs
the installed Edge.5 upgrade/replay/restore cycle. The separate current-source image retains its
complete household administration and task browser campaign. These fixtures use isolated owned data; actual owner
adoption and required human UX are additional acceptance steps.

Edge.7 retains the Edge.6 runtime/schema and declares `backup: cold`. Supervisor stops Domus while
copying its private data, causing a brief interruption. In-memory sessions close; after restart,
reopening the interface verifies the current HA identity. No backup hooks or data exclusions apply.
See the [Supervisor backup policy](https://contributors.home-assistant.io/apps/reference/configuration/#backups).
For an older preview without this declaration, explicitly stop it before a pre-update app backup,
verify the stopped state and backup completion, and restart only if it was running beforehand.
A readable archive/hash alone does not prove a consistent SQLite capture during concurrent writes.
An app backup also does not preserve later operations by itself; use the console restoration protocol
when reconciling newer original-operation evidence. Never replace a live data directory manually.

The build fetches exact reviewed source, compiles with pinned Node/pnpm and includes the UI in the
installed Python wheel. Node and browser test controls are absent from the runtime image. The
interface uses the same private listener and accepted Ingress prefix; no extra port, credential,
Supervisor API permission or host mount is added. The candidate package is not a stable release.

Stopping does not sign out your HA frontend. There is no Domus OAuth
grant to revoke for this native mode. Remove the development app/repository after its owned test;
do not migrate production household data into this preview. A stable package will be published
separately when its acceptance gates pass.


Edge.8 makes Tasks the default screen. Create a task with a title, optional description and priority;
open it to claim and mark your own work done. Current authorized reviewers can approve/reject the
current cycle or reopen it with a reason. Linked material quantities respect their unit precision;
a recorded completion never fabricates stock or downstream point delivery. Uncertain requests
remain inspectable by their original key without automatically sending another command. Technical
identifiers are under optional details. Household settings remain in the Household tab.

This increment keeps schema 9 and the existing installation options. It adds no breaking-version
boundary, host exposure or Core API permission. The immutable artifact fixes the published runtime;
both CPU jobs exercise all 44 household/task browser journeys in the current-source image. The
calendar, full recurrence editors, points/rewards and supplies screens are still being developed.
Actual owner installation and usability review are separate from isolated browser fixtures.


Edge.9 corrects task-specific original recovery so it checks current task-read and the recorded
command grants without requiring operations.read for general browsing. The general operation-by-ID
query keeps that separate permission. Form-level title, description and reason limits count Unicode
code points, retain invalid input with a visible error and prevent submission until corrected. Both
deployments exercise restricted lost-response recovery and exact astral-character bounds. This is
a distinct immutable preview from Edge.8; it retains the same schema and permission scope.
