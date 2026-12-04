# Named shopping lists qualification

[Shopping specification](../../specs/shopping-named-lists.md) · [Issue #167](https://github.com/vypdev/domus/issues/167)

The shopping view can show all lists, the household default, or a named list.
The request form displays its own destination. Switching views or destinations
keeps each draft with its original list. Existing purchases and Pantry stock
continue to use the household ledger. Overview and Home Assistant read the
aggregate.

## Compatibility inputs

- [Schema 40 SQL](../../tests/fixtures/sqlite/v40-shopping-source.sql) and its
  [provenance](../../tests/fixtures/sqlite/v40-shopping-source.provenance.json)
  come from the accepted Edge.112 runtime. They include free-text quantities
  with units, Unicode annotations, cleared requests, purchase sessions,
  partial receipts, and original receipts.
- The [schema 20 SQL](../../tests/fixtures/sqlite/v20-inventory-history-source.sql)
  independently exercises the longer upgrade path. The migration tests compare
  every original column and row and check the new default-list foreign key.
- The [Edge.112 journal slice](../../frontend/tests/fixtures/edge112-inventory-journal.mjs)
  and its [provenance](../../frontend/tests/fixtures/edge112-inventory-journal.provenance.json)
  preserve the original journal encoder and recovery controller.

A synthetic local rollback check ran the accepted Edge.112 wheel
(`8991e2dfcc47ba2b9a8f26583f76d7958378e78c9fc35b8a6415981ce02017ac`)
against the same database before and after the candidate source migration.
All eight aggregate items, identifiers and quantities matched between schemas
40 and 41. Edge.112 rejected the upgraded database with `unsupported_schema`
and left its bytes unchanged. The compatible cold copy reopened in Edge.112
with the same aggregate.

## Edge.118 candidate

The [artifact manifest](../../addon-edge/artifact.json) pins runtime
`e7db0cd7d6ec184aa4756eb50abc3e75d8de406d` and storage schema 41. The
[machine-readable qualification](shopping-named-lists.json) records the source
archive, wheel and compiled UI hashes. The installed wheel matched all 254
Python files and four UI files before product import, both actual OpenAPI
compositions, and the schema-20 and schema-40 application exercises. The
installed console activated a synthetic checkpoint and its generated cold
source checkpoint in sequence. Both operations preserved exact receipt
recovery and the authoritative list state.

The installed wheel passed 32 Shopping journeys, including all four named-list
journeys with English desktop keyboard and Spanish 390px touch across both
compositions. All 2,634 unit tests passed with complete authored frontend
coverage. Exact CPU image and installed Home Assistant observations are
recorded on [PR #193](https://github.com/vypdev/domus/pull/193) as they complete.

Edge.113 was superseded before installation after two browser unit cases
showed that a fast, confirmed save could leave its old form values visible.
Edge.114 clears the exact submitted form and preserves the other list's draft
when the confirmation arrives after a destination switch.
The Edge.114 review recreated a case where switching back to the original
destination remounted its form before recovery. Edge.115 retires the confirmed
draft by destination and draft identity, and keeps authorized receipt lookup
available to read-only sessions.

Edge.116 retains the open create or rename editor for the same household when
Shopping displays its last loaded information. The draft stays visible while
list actions are disabled. After a successful refresh, the same draft is ready
for review and save. An access denial retires the editor.

Edge.117 keeps the editor open while its original write is unresolved. After an
explicit retry receives a duplicate-name rejection, the original label is still
available to correct or discard. A stale view can check an original operation.
Retry requires a successful refresh and current write authority.

Edge.118 disables the list selectors during a read and gives keyboard focus
back after loading if focus has remained with that control. A clear started
from a named view records that list in the browser's original-operation
journal. Switching views or reopening Shopping keeps the original list
identifiable. The exact clear command and its receipt retain their existing
shape.

## Scenario evidence

| Cases | Executable evidence |
| --- | --- |
| C01–C05 | [Protected name validation and exact originals](../../tests/backend/test_named_shopping_lists.py) and [list editor tests](../../frontend/tests/named-shopping-lists.test.ts). |
| C06–C09 | Concurrent writes, late-effect rollback, current permissions, no foreign-label disclosure and missing-list recovery in the backend list tests. |
| C10–C15 | Exact legacy and explicit request intents, current list and source paging, Unicode notes, independent clears and verified list lookup in the backend and browser-client tests. |
| C16–C19 | Aggregate totals, HA UIDs, outstanding purchases, stock posting, cancellation and scoped source isolation in the backend list tests. |
| C20–C22 | Per-target drafts and original-only recovery in the client tests, including packets from the frozen predecessor, unchanged bytes on a client that cannot decode them, a retained label after an uncertain rename is rejected and an original clear identified across navigation and reopen. |
| C23–C25 | [Genuine 40 and 20 migrations, previous data and transactional failures](../../tests/backend/test_shopping_unit_migration.py). |
| C26 | Restart, snapshot activation, original replay and rolled-away ownership in the backend list tests. |
| C27 | Actual [standalone schema](../contracts/household-api.openapi.json) and [Ingress schema](../contracts/native-household-api.openapi.json) checked in both API compositions. |
| C28–C29 | [Compiled Chromium journeys](../../frontend/tests/e2e/named-shopping-lists.spec.ts) in both compositions with English keyboard and Spanish 390px touch, long names, source details, purchase and clear. The editor tests exercise stale revision review and literal input retention after a failed refresh. |
| C30 | The existing exact `@vypdev/ha-ui@0.1.0-next.5` selector, field and button components. The independent Python and frontend coverage gates measure the complete authored-source inventories. |
| C31 | [Packaged migrations on both CPUs](../../tests/containers/test_named_shopping_lists_image.py), [the previous image and cold-pair rollback](../../tests/containers/test_app_compatibility.py), and the compiled Chromium journeys from each current image. |
| C32 | The exact Edge candidate, installed Home Assistant observations and post-merge evidence are recorded on the pull request. |
