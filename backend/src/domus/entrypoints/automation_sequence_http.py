"""Closed, independently versioned HTTP contracts for sequence commands and reads."""

from collections.abc import Callable
from typing import Annotated, Literal

from fastapi import APIRouter, Query, Request
from fastapi.params import Depends
from pydantic import Field, model_validator

from domus.application.automation_sequences import (
    ADOPT_SEQUENCE_POLICY,
    DISABLE_SEQUENCE,
    ENABLE_SEQUENCE,
    RETRY_SEQUENCE,
    STOP_SEQUENCE,
    SequenceControlRequest,
)
from domus.domain.automation import (
    MAX_SEQUENCE_STEPS,
    MAX_SEQUENCE_WAIT_SECONDS,
    AutomationDraft,
    AutomationSequence,
    ChoiceStep,
    ConditionDecision,
    DailyTrigger,
    SequenceEffectStep,
    SequenceStep,
    SequenceTrigger,
    ShoppingStep,
    TaskApprovalTrigger,
    TaskStep,
    WaitStep,
)
from domus.domain.automation_sequence_progress import (
    AutomationSequenceRun,
    SequenceStatus,
)
from domus.domain.errors import InvalidInput
from domus.domain.inventory import BaseUnit
from domus.domain.task_material_values import MaterialQuantity
from domus.entrypoints.automation_http import (
    _WRITE_HEADERS,
    ConditionBody,
    ControlRevisionText,
    CreateTaskProposalBody,
    DailyTriggerBody,
    ManualTriggerBody,
    RevisionText,
    _condition,
)
from domus.entrypoints.automation_scheduled_http import DailyTimeBody
from domus.entrypoints.household_http import (
    ReceiptResponse,
    _EmptyQuery,
    _JSONRoute,
    _key,
    _receipt,
)
from domus.entrypoints.http_contract import StrictModel
from domus.entrypoints.recurrence_http import _require_context
from domus.entrypoints.task_dto import Identifier, PageQuery, Quantity
from domus.entrypoints.task_http import TaskHTTPContext


class SequenceWaitBody(StrictModel):
    kind: Literal["wait"]
    seconds: int = Field(ge=0, le=MAX_SEQUENCE_WAIT_SECONDS)


class SequenceShoppingBody(StrictModel):
    kind: Literal["shopping.add-extra"]
    product_id: Identifier
    list_id: Identifier
    base_unit: Literal["piece", "gram", "millilitre"]
    quantity: Quantity


class TaskApprovalTriggerBody(StrictModel):
    kind: Literal["task.approved"]
    definition_id: Identifier


type SequenceEffectBody = Annotated[
    CreateTaskProposalBody | SequenceWaitBody | SequenceShoppingBody, Field(discriminator="kind")
]


class SequenceChoiceBody(StrictModel):
    kind: Literal["condition.choose"]
    condition: ConditionBody
    matching: list[SequenceEffectBody] = Field(min_length=1, max_length=MAX_SEQUENCE_STEPS)
    otherwise: list[SequenceEffectBody] = Field(max_length=MAX_SEQUENCE_STEPS)


type SequenceStepBody = Annotated[
    CreateTaskProposalBody | SequenceWaitBody | SequenceShoppingBody | SequenceChoiceBody,
    Field(discriminator="kind"),
]


def _effect(
    step: CreateTaskProposalBody | SequenceWaitBody | SequenceShoppingBody,
) -> SequenceEffectStep:
    if isinstance(step, CreateTaskProposalBody):
        return TaskStep(step.title)
    if isinstance(step, SequenceWaitBody):
        return WaitStep(step.seconds)
    return ShoppingStep(
        step.product_id,
        step.list_id,
        BaseUnit(step.base_unit),
        MaterialQuantity(step.quantity),
    )


class SequencePlanBody(StrictModel):
    version: Literal[3, 4, 5, 6]
    trigger: Annotated[
        ManualTriggerBody | DailyTriggerBody | TaskApprovalTriggerBody, Field(discriminator="kind")
    ]
    condition: ConditionBody | None
    steps: list[SequenceStepBody] = Field(min_length=1, max_length=MAX_SEQUENCE_STEPS)

    @model_validator(mode="before")
    @classmethod
    def _integer_version(cls, value: object) -> object:
        if not isinstance(value, dict) or type(value.get("version")) is not int:
            raise ValueError("automation version must be an integer")
        return value

    def domain(self) -> AutomationSequence:
        trigger: SequenceTrigger
        match self.trigger:
            case TaskApprovalTriggerBody(definition_id=definition_id):
                trigger = TaskApprovalTrigger(definition_id)
            case DailyTriggerBody(time=local_time):
                trigger = DailyTrigger(local_time)
            case _:
                trigger = "manual"
        steps: list[SequenceStep] = []
        for step in self.steps:
            if isinstance(step, SequenceChoiceBody):
                steps.append(
                    ChoiceStep(
                        _condition(step.condition),
                        tuple(_effect(child) for child in step.matching),
                        tuple(_effect(child) for child in step.otherwise),
                    )
                )
            else:
                steps.append(_effect(step))
        plan = AutomationSequence(
            trigger, None if self.condition is None else _condition(self.condition), tuple(steps)
        )
        if plan.document().decode()["version"] != self.version:
            raise InvalidInput("invalid_automation_rule")
        return plan


class SequencePreviewDetail(StrictModel):
    matched: bool
    conditions: tuple[ConditionDecision, ...]
    choice_matched: bool | None = None
    choice_conditions: tuple[ConditionDecision, ...] | None = None


class SequenceSaveBody(SequencePlanBody):
    rule_id: Identifier | None
    expected_revision: ControlRevisionText


class SequenceDraftSummary(StrictModel):
    rule_id: Identifier
    revision: RevisionText
    title: str | None
    steps: int
    requests_shopping: Literal[True] | None = None

    @classmethod
    def fields(cls, value: AutomationDraft[AutomationSequence]) -> dict[str, object]:
        title = next(
            (step.title for step in value.rule.effect_steps if isinstance(step, TaskStep)), None
        )
        return {
            "rule_id": value.rule_id,
            "revision": str(value.revision),
            "title": title,
            "steps": len(value.rule.effect_steps),
            **({"requests_shopping": True} if value.rule.requests_shopping else {}),
        }


class SequenceDraftDetail(SequenceDraftSummary):
    plan: str = Field(max_length=65_536, description="Canonical JSON of the versioned plan.")

    @classmethod
    def of(cls, value: AutomationDraft[AutomationSequence]) -> SequenceDraftDetail:
        return cls.model_validate({**cls.fields(value), "plan": value.rule.document().encoded})


class SequenceDraftPageDetail(StrictModel):
    drafts: tuple[SequenceDraftSummary, ...]
    next_cursor: str | None


class SequenceControlBody(StrictModel):
    revision: RevisionText
    expected_control_revision: ControlRevisionText
    reviewed_time: DailyTimeBody | None = None

    def domain(self, rule_id: str) -> SequenceControlRequest:
        return SequenceControlRequest(
            rule_id,
            int(self.revision),
            int(self.expected_control_revision),
            None if self.reviewed_time is None else self.reviewed_time.domain(),
        )


class SequenceControlDetail(StrictModel):
    rule_revision: RevisionText
    control_revision: RevisionText
    enabled: bool


class SequenceViewDetail(StrictModel):
    draft: SequenceDraftDetail
    control: SequenceControlDetail | None
    active_trigger: Literal["manual", "daily", "task.approved"] | None
    approved_next: DailyTimeBody | None
    proposed_next: DailyTimeBody | None
    adoption_next: DailyTimeBody | None
    may_grant_tasks: bool
    may_admit_manual: bool
    approval_title: str | None = None
    may_grant_shopping: bool = False


class SequenceRunSummary(StrictModel):
    rule_id: Identifier
    rule_revision: RevisionText
    run_id: Identifier
    revision: RevisionText
    status: SequenceStatus
    admitted_at: int
    wait_until_ms: int | None
    settled_steps: int
    total_steps: int
    chosen_path: Literal["matching", "otherwise"] | None = None
    skipped_steps: int = 0
    approval_reopened: Literal[True] | None = None

    @classmethod
    def fields(cls, run: AutomationSequenceRun) -> dict[str, object]:
        choice = next(
            (step for step in run.progress.plan.steps if isinstance(step, ChoiceStep)), None
        )
        chosen = run.progress.choice_matched
        chosen_path = None if chosen is None else "matching" if chosen else "otherwise"
        skipped_steps = (
            0
            if choice is None or chosen is None
            else len(choice.otherwise if chosen else choice.matching)
        )
        return {
            "rule_id": run.binding.rule_id,
            "rule_revision": str(run.binding.rule_revision),
            "run_id": run.run_id,
            "revision": str(run.revision),
            "status": run.progress.status,
            "admitted_at": run.admitted_at,
            "wait_until_ms": run.progress.wait_until_ms,
            "settled_steps": len(run.results),
            "total_steps": len(run.progress.plan.effect_steps),
            **(
                {
                    "chosen_path": chosen_path,
                    "skipped_steps": skipped_steps,
                }
                if choice is not None
                else {}
            ),
            **(
                {"approval_reopened": True}
                if run.approval is not None and run.approval.reopened
                else {}
            ),
        }


class SequenceShoppingResultDetail(StrictModel):
    operation_id: Identifier
    extra_id: Identifier | None
    list_id: Identifier | None
    product_id: Identifier | None


class SequenceStepDetail(StrictModel):
    index: int
    completed_at: int
    task_operation_id: Identifier | None
    task_occurrence_id: Identifier | None
    deadline_ms: int | None
    shopping: SequenceShoppingResultDetail | None = None


class SequenceRunDetail(SequenceRunSummary):
    plan: str = Field(max_length=65_536, description="Canonical JSON of the pinned versioned plan.")
    planned: DailyTimeBody | None
    condition_matched: bool | None
    choice_matched: bool | None = None
    results: tuple[SequenceStepDetail, ...]
    available_tasks: tuple[Identifier, ...]
    source_task_id: Identifier | None = None


class SequenceRunPageDetail(StrictModel):
    runs: tuple[SequenceRunSummary, ...]
    next_cursor: str | None


class SequenceRunBody(StrictModel):
    revision: RevisionText


_PREVIEW_HEADERS = {"parameters": _WRITE_HEADERS["parameters"][1:]}
_CONTROL = {"enable": ENABLE_SEQUENCE, "disable": DISABLE_SEQUENCE, "adopt": ADOPT_SEQUENCE_POLICY}
_CHANGE_RUN = {"stop": STOP_SEQUENCE, "retry": RETRY_SEQUENCE}


def create_automation_sequence_router(
    context: Callable[[Request], TaskHTTPContext], *, security: Depends
) -> APIRouter:
    router = APIRouter(
        prefix="/api/v1/automation/sequences",
        dependencies=[security, Depends(_require_context)],
        route_class=_JSONRoute,
    )

    @router.get("", response_model=SequenceDraftPageDetail, response_model_exclude_unset=True)
    def drafts(request: Request, query: Annotated[PageQuery, Query()]) -> SequenceDraftPageDetail:
        page = context(request).automation_sequences.drafts(query.limit, query.cursor)
        return SequenceDraftPageDetail(
            drafts=tuple(
                SequenceDraftSummary.model_validate(SequenceDraftSummary.fields(draft))
                for draft in page.drafts
            ),
            next_cursor=page.next_cursor,
        )

    @router.post("", response_model=ReceiptResponse, openapi_extra=_WRITE_HEADERS)
    def save(
        request: Request, body: SequenceSaveBody, query: Annotated[_EmptyQuery, Query()]
    ) -> ReceiptResponse:
        return _receipt(
            context(request).automation_sequences.save(
                _key(request), body.rule_id, int(body.expected_revision), body.domain()
            )
        )

    @router.post(
        "/preview",
        response_model=SequencePreviewDetail,
        response_model_exclude_unset=True,
        openapi_extra=_PREVIEW_HEADERS,
    )
    def preview(
        request: Request, body: SequencePlanBody, query: Annotated[_EmptyQuery, Query()]
    ) -> SequencePreviewDetail:
        sampled = context(request).automation_sequences.preview(body.domain())
        return SequencePreviewDetail.model_validate(
            {
                "matched": sampled.matched,
                "conditions": sampled.conditions,
                **(
                    {
                        "choice_matched": sampled.choice.matched,
                        "choice_conditions": sampled.choice.conditions,
                    }
                    if sampled.choice is not None
                    else {}
                ),
            }
        )

    @router.get("/requests/{action}/{key}", response_model=ReceiptResponse)
    def original(
        request: Request,
        action: Literal[
            "automation.sequence.save",
            "automation.sequence.enable",
            "automation.sequence.disable",
            "automation.sequence.adopt",
            "automation.sequence.admit",
            "automation.sequence.stop",
            "automation.sequence.retry",
        ],
        key: Identifier,
        query: Annotated[_EmptyQuery, Query()],
    ) -> ReceiptResponse:
        return _receipt(context(request).automation_sequences.original(action, key))

    @router.get("/{rule_id}", response_model=SequenceViewDetail, response_model_exclude_unset=True)
    def view(
        request: Request, rule_id: Identifier, query: Annotated[_EmptyQuery, Query()]
    ) -> SequenceViewDetail:
        value = context(request).automation_sequences.view(rule_id)
        control, active = value.control, value.active
        detail = SequenceViewDetail(
            draft=SequenceDraftDetail.of(value.draft),
            control=None
            if control is None
            else SequenceControlDetail(
                rule_revision=str(control.rule_revision),
                control_revision=str(control.control_revision),
                enabled=control.enabled,
            ),
            active_trigger=None
            if active is None
            else "manual"
            if active.plan.trigger == "manual"
            else "task.approved"
            if isinstance(active.plan.trigger, TaskApprovalTrigger)
            else "daily",
            approved_next=None
            if active is None or active.next_time is None
            else DailyTimeBody.of(active.next_time),
            proposed_next=None if value.proposed is None else DailyTimeBody.of(value.proposed),
            adoption_next=None if value.adoption is None else DailyTimeBody.of(value.adoption),
            may_grant_tasks=value.may_grant_tasks,
            may_admit_manual=value.may_admit_manual,
        )
        extensions: dict[str, object] = {}
        if isinstance(value.draft.rule.trigger, TaskApprovalTrigger):
            extensions["approval_title"] = value.approval_title
        if value.draft.rule.requests_shopping or (
            active is not None and active.plan.requests_shopping
        ):
            extensions["may_grant_shopping"] = value.may_grant_shopping
        return detail.model_copy(update=extensions)

    @router.post(
        "/{rule_id}/commands/{action}", response_model=ReceiptResponse, openapi_extra=_WRITE_HEADERS
    )
    def control(
        request: Request,
        rule_id: Identifier,
        action: Literal["enable", "disable", "adopt", "admit"],
        body: SequenceControlBody,
        query: Annotated[_EmptyQuery, Query()],
    ) -> ReceiptResponse:
        service = context(request).automation_sequences
        if action == "admit":
            return _receipt(service.admit(_key(request), body.domain(rule_id)))
        return _receipt(service.configure(_key(request), _CONTROL[action], body.domain(rule_id)))

    @router.get(
        "/{rule_id}/runs", response_model=SequenceRunPageDetail, response_model_exclude_unset=True
    )
    def history(
        request: Request, rule_id: Identifier, query: Annotated[PageQuery, Query()]
    ) -> SequenceRunPageDetail:
        page = context(request).automation_sequences.history(rule_id, query.limit, query.cursor)
        return SequenceRunPageDetail(
            runs=tuple(
                SequenceRunSummary.model_validate(SequenceRunSummary.fields(run))
                for run in page.runs
            ),
            next_cursor=page.next_cursor,
        )

    @router.get(
        "/runs/{run_id}", response_model=SequenceRunDetail, response_model_exclude_unset=True
    )
    def run(
        request: Request, run_id: Identifier, query: Annotated[_EmptyQuery, Query()]
    ) -> SequenceRunDetail:
        view = context(request).automation_sequences.run_view(run_id)
        value = view.run
        return SequenceRunDetail.model_validate(
            {
                **SequenceRunSummary.fields(value),
                "plan": value.progress.plan.document().encoded,
                "planned": None if value.planned is None else DailyTimeBody.of(value.planned),
                "condition_matched": None
                if value.approval is not None and value.approval.reopened
                else value.progress.condition_matched,
                **(
                    {"choice_matched": value.progress.choice_matched}
                    if value.progress.plan.choice_position is not None
                    else {}
                ),
                "results": view.results,
                "available_tasks": view.available_tasks,
                **({"source_task_id": view.source_task_id} if value.approval is not None else {}),
            }
        )

    @router.post(
        "/runs/{run_id}/{action}", response_model=ReceiptResponse, openapi_extra=_WRITE_HEADERS
    )
    def change_run(
        request: Request,
        run_id: Identifier,
        action: Literal["stop", "retry"],
        body: SequenceRunBody,
        query: Annotated[_EmptyQuery, Query()],
    ) -> ReceiptResponse:
        return _receipt(
            context(request).automation_sequences.change_run(
                _key(request), _CHANGE_RUN[action], run_id, int(body.revision)
            )
        )

    return router
