"""Immutable revisions of household automation drafts."""

import sqlite3
from dataclasses import dataclass
from typing import cast

from domus.domain.automation import (
    APPROVAL_SEQUENCE_RULE_VERSION,
    CHOICE_SEQUENCE_RULE_VERSION,
    SEQUENCE_AUTOMATION_RULE_VERSION,
    SHOPPING_SEQUENCE_RULE_VERSION,
    AutomationDraft,
    AutomationRule,
    AutomationSequence,
    TaskApprovalTrigger,
)
from domus.domain.errors import Conflict, InvalidInput, StorageFailure
from domus.domain.storage import JsonDocument

AUTOMATION_DRAFT_TABLE = "automation_draft_revisions"
AUTOMATION_DRAFT_STATEMENT = (
    "CREATE TABLE automation_draft_revisions("
    "household_id TEXT NOT NULL REFERENCES households(household_id), "
    "rule_id TEXT NOT NULL, revision INTEGER NOT NULL "
    "CHECK(typeof(revision)='integer' AND revision>=1), definition TEXT NOT NULL, "
    "PRIMARY KEY(household_id,rule_id,revision))"
)
_SEQUENCE_VERSION = (
    "CASE WHEN json_valid(definition) THEN "
    f"coalesce(json_extract(definition,'$.version'),0) IN "
    f"({SEQUENCE_AUTOMATION_RULE_VERSION},{APPROVAL_SEQUENCE_RULE_VERSION},"
    f"{SHOPPING_SEQUENCE_RULE_VERSION},{CHOICE_SEQUENCE_RULE_VERSION}) "
    "ELSE 0 END"
)


def _draft[Definition: AutomationRule | AutomationSequence](
    row: sqlite3.Row,
    decoder: type[Definition],
) -> AutomationDraft[Definition]:
    try:
        rule = cast(Definition, decoder.from_document(JsonDocument(row["definition"])))
        return AutomationDraft(row["rule_id"], row["revision"], rule)
    except InvalidInput:
        raise StorageFailure("invalid_automation_draft_record") from None


@dataclass
class SQLiteAutomationDrafts:
    connection: sqlite3.Connection

    def _find[Definition: AutomationRule | AutomationSequence](
        self,
        household_id: str,
        rule_id: str,
        revision: int | None,
        decoder: type[Definition],
    ) -> AutomationDraft[Definition] | None:
        version = int(decoder is AutomationSequence)
        row = self.connection.execute(
            "SELECT rule_id,revision,definition FROM automation_draft_revisions "
            f"WHERE household_id=? AND rule_id=? AND ({_SEQUENCE_VERSION})=? "
            "AND (? IS NULL OR revision=?) ORDER BY revision DESC LIMIT 1",
            (household_id, rule_id, version, revision, revision),
        ).fetchone()
        return _draft(row, decoder) if row is not None else None

    def latest(self, household_id: str, rule_id: str) -> AutomationDraft | None:
        return self._find(household_id, rule_id, None, AutomationRule)

    def revision(self, household_id: str, rule_id: str, revision: int) -> AutomationDraft | None:
        return self._find(household_id, rule_id, revision, AutomationRule)

    def sequence_latest(
        self, household_id: str, rule_id: str
    ) -> AutomationDraft[AutomationSequence] | None:
        return self._find(household_id, rule_id, None, AutomationSequence)

    def sequence_revision(
        self, household_id: str, rule_id: str, revision: int
    ) -> AutomationDraft[AutomationSequence] | None:
        return self._find(household_id, rule_id, revision, AutomationSequence)

    def _page[Definition: AutomationRule | AutomationSequence](
        self,
        household_id: str,
        after: str,
        limit: int,
        decoder: type[Definition],
    ) -> tuple[AutomationDraft[Definition], ...]:
        version = int(decoder is AutomationSequence)
        return tuple(
            _draft(row, decoder)
            for row in self.connection.execute(
                "SELECT d.rule_id,d.revision,d.definition FROM automation_draft_revisions d "
                "JOIN (SELECT rule_id,max(revision) AS revision FROM automation_draft_revisions "
                f"WHERE household_id=? AND rule_id>? AND ({_SEQUENCE_VERSION})=? "
                "GROUP BY rule_id ORDER BY rule_id LIMIT ?) "
                "AS heads ON d.rule_id=heads.rule_id AND d.revision=heads.revision "
                "WHERE d.household_id=? ORDER BY d.rule_id",
                (household_id, after, version, limit, household_id),
            )
        )

    def page(self, household_id: str, after: str, limit: int) -> tuple[AutomationDraft, ...]:
        return self._page(household_id, after, limit, AutomationRule)

    def sequence_page(
        self, household_id: str, after: str, limit: int
    ) -> tuple[AutomationDraft[AutomationSequence], ...]:
        return self._page(household_id, after, limit, AutomationSequence)

    def append(
        self, household_id: str, draft: AutomationDraft[AutomationRule | AutomationSequence]
    ) -> None:
        changed = self.connection.execute(
            "INSERT INTO automation_draft_revisions(household_id,rule_id,revision,definition) "
            "SELECT ?,?,?,? WHERE coalesce((SELECT max(revision) FROM automation_draft_revisions "
            "WHERE household_id=? AND rule_id=?),0)=?",
            (
                household_id,
                draft.rule_id,
                draft.revision,
                draft.rule.document().encoded,
                household_id,
                draft.rule_id,
                draft.revision - 1,
            ),
        ).rowcount
        if changed != 1:
            raise Conflict("revision_conflict")


def verify_automation_drafts(
    connection: sqlite3.Connection,
    *,
    allow_daily: bool,
    allow_sequences: bool = False,
    allow_approvals: bool = False,
    allow_shopping: bool = False,
) -> None:
    previous: tuple[str, str] | None = None
    revision = 0
    for row in connection.execute(
        f"SELECT *,({_SEQUENCE_VERSION}) AS is_sequence FROM automation_draft_revisions "
        "ORDER BY household_id,rule_id,revision"
    ):
        scope = row["household_id"], row["rule_id"]
        revision = revision + 1 if scope == previous else 1
        if row["is_sequence"]:
            if not allow_sequences:
                raise StorageFailure("invalid_automation_draft_record")
            draft: AutomationDraft[AutomationRule | AutomationSequence] = _draft(
                row, AutomationSequence
            )
        else:
            draft = _draft(row, AutomationRule)
        if (
            draft.revision != revision
            or draft.rule.document().encoded != row["definition"]
            or (not allow_daily and draft.rule.trigger != "manual")
            or (not allow_approvals and isinstance(draft.rule.trigger, TaskApprovalTrigger))
            or (
                not allow_shopping
                and isinstance(draft.rule, AutomationSequence)
                and draft.rule.requests_shopping
            )
        ):
            raise StorageFailure("invalid_automation_draft_record")
        previous = scope
