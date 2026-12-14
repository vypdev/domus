"""Canonical persisted sequence facts and the versioned run result."""

from datetime import date
from typing import cast

from domus.application.automation_scheduled_documents import planned_document, read_planned
from domus.domain.automation import AutomationSequence
from domus.domain.automation_sequence_progress import (
    AutomationSequenceRun,
    SequenceActivation,
    SequenceApproval,
    SequenceBinding,
    SequenceHalt,
    SequenceProgress,
    SequenceStepResult,
    ShoppingStepResult,
)
from domus.domain.errors import InvalidInput, StorageFailure
from domus.domain.recurrence_time import ResolvedTime
from domus.domain.storage import Installation, JsonDocument, JsonObject, JsonValue


def _time_value(value: ResolvedTime | None) -> JsonObject | None:
    return None if value is None else planned_document(value).decode()


def _time(value: JsonValue) -> ResolvedTime | None:
    return None if value is None else read_planned(JsonDocument.from_value(value))


def binding_value(value: SequenceBinding) -> JsonObject:
    return {
        "installation_id": value.installation.instance_id,
        "channel": value.installation.channel,
        "household_id": value.household_id,
        "rule_id": value.rule_id,
        "rule_revision": value.rule_revision,
        "control_revision": value.control_revision,
        "grant_id": value.grant_id,
    }


def _binding(value: JsonValue) -> SequenceBinding:
    data = cast(JsonObject, value)
    return SequenceBinding(
        Installation(cast(str, data["installation_id"]), cast(str, data["channel"])),
        cast(str, data["household_id"]),
        cast(str, data["rule_id"]),
        cast(int, data["rule_revision"]),
        cast(int, data["control_revision"]),
        cast(str, data["grant_id"]),
    )


def activation_document(value: SequenceActivation) -> JsonDocument:
    return JsonDocument.from_value(
        {
            "version": 1,
            "binding": binding_value(value.binding),
            "plan_fingerprint": value.plan.document().fingerprint,
            "next_time": _time_value(value.next_time),
            "startup_cutoff_ms": value.startup_cutoff_ms,
            "last_nominal": value.last_nominal.isoformat()
            if value.last_nominal is not None
            else None,
            **(
                {"approval_cursor": value.approval_cursor}
                if value.approval_cursor is not None
                else {}
            ),
        }
    )


def read_activation(encoded: str, plan: AutomationSequence) -> SequenceActivation:
    try:
        data = JsonDocument(encoded).decode()
        frontier = data["last_nominal"]
        value = SequenceActivation(
            _binding(data["binding"]),
            plan,
            _time(data["next_time"]),
            cast(int | None, data["startup_cutoff_ms"]),
            None if frontier is None else date.fromisoformat(cast(str, frontier)),
            cast(int | None, data.get("approval_cursor")),
        )
        if activation_document(value).encoded != encoded:
            raise InvalidInput("invalid_automation_sequence_activation")
        return value
    except InvalidInput, KeyError, TypeError, ValueError:
        raise StorageFailure("invalid_automation_sequence_activation") from None


def _result_value(value: SequenceStepResult) -> JsonObject:
    result: JsonObject = {
        "index": value.index,
        "completed_at": value.completed_at,
        "task_operation_id": value.task_operation_id,
        "task_occurrence_id": value.task_occurrence_id,
        "deadline_ms": value.deadline_ms,
    }
    if value.shopping is not None:
        result["shopping"] = {
            "operation_id": value.shopping.operation_id,
            "extra_id": value.shopping.extra_id,
            "list_id": value.shopping.list_id,
        }
    return result


def _result(data: JsonObject) -> SequenceStepResult:
    shopping = cast(JsonObject | None, data.get("shopping"))
    return SequenceStepResult(
        cast(int, data["index"]),
        cast(int, data["completed_at"]),
        cast(str | None, data["task_operation_id"]),
        cast(str | None, data["task_occurrence_id"]),
        cast(int | None, data["deadline_ms"]),
        None
        if shopping is None
        else ShoppingStepResult(
            cast(str, shopping["operation_id"]),
            cast(str, shopping["extra_id"]),
            cast(str, shopping["list_id"]),
        ),
    )


def sequence_run_document(value: AutomationSequenceRun) -> JsonDocument:
    progress = value.progress
    approval = value.approval
    branching = progress.plan.choice_position is not None
    approval_fields: JsonObject = {}
    if approval is not None:
        approval_fields["approval"] = {
            "event_key": approval.event_key,
            "occurrence_id": approval.occurrence_id,
            "reopened": approval.reopened,
        }
    results: list[JsonValue] = [_result_value(result) for result in value.results]
    return JsonDocument.from_value(
        {
            "version": 2 if branching else 1,
            "binding": binding_value(value.binding),
            "run_id": value.run_id,
            "admitted_at": value.admitted_at,
            "admitted_by": value.admitted_by,
            "admission_actor": value.admission_actor,
            "admission_key": value.admission_key,
            "planned": _time_value(value.planned),
            "plan": progress.plan.document().encoded,
            "index": progress.index,
            "condition_matched": progress.condition_matched,
            **({"choice_matched": progress.choice_matched} if branching else {}),
            "wait_until_ms": progress.wait_until_ms,
            "halt_reason": progress.halt_reason.value if progress.halt_reason is not None else None,
            "status": progress.status.value,
            "results": results,
            "revision": value.revision,
            **approval_fields,
        }
    )


def read_sequence_run(encoded: str) -> AutomationSequenceRun:
    try:
        data = JsonDocument(encoded).decode()
        version = data["version"]
        if type(version) is not int or version not in (1, 2):
            raise InvalidInput("invalid_automation_sequence_run")
        halt = data["halt_reason"]
        approval = cast(JsonObject | None, data.get("approval"))
        value = AutomationSequenceRun(
            _binding(data["binding"]),
            cast(str, data["run_id"]),
            cast(int, data["admitted_at"]),
            SequenceProgress(
                AutomationSequence.from_document(JsonDocument(cast(str, data["plan"]))),
                cast(int, data["index"]),
                cast(bool | None, data["condition_matched"]),
                cast(int | None, data["wait_until_ms"]),
                None if halt is None else SequenceHalt(cast(str, halt)),
                cast(bool | None, data["choice_matched"]) if version == 2 else None,
            ),
            cast(str | None, data["admitted_by"]),
            cast(str | None, data["admission_actor"]),
            cast(str | None, data["admission_key"]),
            _time(data["planned"]),
            tuple(_result(item) for item in cast(list[JsonObject], data["results"])),
            cast(int, data["revision"]),
            None
            if approval is None
            else SequenceApproval(
                cast(str, approval["event_key"]),
                cast(str, approval["occurrence_id"]),
                cast(bool, approval["reopened"]),
            ),
        )
        if sequence_run_document(value).encoded != encoded:
            raise InvalidInput("invalid_automation_sequence_run")
        return value
    except InvalidInput, KeyError, TypeError, ValueError:
        raise StorageFailure("invalid_automation_sequence_run") from None
