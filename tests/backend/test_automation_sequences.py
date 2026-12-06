"""The v3 plan is closed, bounded and compatible with the legacy rule codec."""

import pytest

from domus.domain.automation import (
    AutomationRule,
    AutomationSequence,
    ConditionGroup,
    DailyTrigger,
    NegatedCondition,
    StockCondition,
    TaskStep,
    WaitStep,
    evaluate_conditions,
)
from domus.domain.errors import InvalidInput
from domus.domain.storage import JsonDocument
from domus.domain.task_values import TaskContent


@pytest.mark.parametrize("trigger", ["manual", DailyTrigger("23:59")])
def test_sequence_roundtrips_exact_order_and_reuses_grouped_conditions(trigger):
    condition = ConditionGroup(
        "all",
        (
            StockCondition("product-a"),
            ConditionGroup(
                "any",
                (StockCondition("product-a"), NegatedCondition(StockCondition("product-b"))),
            ),
        ),
    )
    rule = AutomationSequence(
        trigger,
        condition,
        (TaskStep("First 𐐷"), WaitStep(0), WaitStep(2_592_000), TaskStep("Follow-up")),
    )
    document = rule.document()
    assert AutomationSequence.from_document(document) == rule
    assert AutomationSequence.from_document(document).document().fingerprint == document.fingerprint
    assert rule.stock_products() == ("product-a", "product-b")
    assert evaluate_conditions(condition, lambda product: product == "product-a").matched
    assert document.decode()["steps"] == [
        {"kind": "task.create", "title": "First 𐐷"},
        {"kind": "wait", "seconds": 0},
        {"kind": "wait", "seconds": 2_592_000},
        {"kind": "task.create", "title": "Follow-up"},
    ]


def test_exact_semantic_node_limit_includes_trigger_conditions_and_executable_steps():
    tasks = (TaskStep("𐐷" * 160),) * 32
    rule = AutomationSequence("manual", None, tasks + (WaitStep(1),) * 31)
    assert AutomationSequence.from_document(rule.document()) == rule
    assert rule.stock_products() == ()

    condition = ConditionGroup("all", (StockCondition("p"),) * 30)
    deepest = StockCondition("p")
    for _ in range(7):
        deepest = NegatedCondition(deepest)
    for valid in (
        AutomationSequence("manual", condition, tasks),
        AutomationSequence("manual", deepest, (WaitStep(0),) * 55),
    ):
        assert AutomationSequence.from_document(valid.document()) == valid

    with pytest.raises(InvalidInput, match="automation_rule_node_limit"):
        AutomationSequence("manual", condition, tasks + (WaitStep(0),))
    with pytest.raises(InvalidInput, match="automation_condition_depth"):
        AutomationSequence("manual", NegatedCondition(deepest), tasks)
    with pytest.raises(InvalidInput, match="automation_task_limit"):
        AutomationSequence("manual", None, tasks + (TaskStep("Excess"),))


@pytest.mark.parametrize(
    ("trigger", "steps", "error"),
    [
        ("unexpected", (WaitStep(0),), "invalid_automation_rule"),
        ("manual", (), "invalid_automation_steps"),
        ("manual", (WaitStep(0),) * 64, "invalid_automation_steps"),
        ("manual", [WaitStep(0)], "invalid_automation_steps"),
        ("manual", (object(),), "invalid_automation_step"),
    ],
)
def test_invalid_in_memory_sequence_cannot_be_serialized(trigger, steps, error):
    with pytest.raises(InvalidInput, match=error):
        AutomationSequence(trigger, None, steps)


@pytest.mark.parametrize("seconds", [-1, 2_592_001, 0.5, True, "1"])
def test_wait_requires_exact_whole_seconds(seconds):
    with pytest.raises(InvalidInput, match="invalid_automation_wait"):
        WaitStep(seconds)


@pytest.mark.parametrize(
    "changes",
    [
        {"version": 4},
        {"version": True},
        {"trigger": {"kind": "manual", "time": "00:00"}},
        {"steps": None},
        {"steps": []},
        {"steps": [{"kind": "wait", "seconds": 0}] * 64},
        {"steps": [{"kind": "wait", "seconds": True}]},
        {"steps": [{"kind": "wait", "seconds": 1.0}]},
        {"steps": [{"kind": "task.create", "title": "A", "priority": "high"}]},
        {"steps": [{"kind": "task.create", "title": "\n"}]},
        {"steps": [{"kind": "wait", "seconds": 0, "task": "unexpected"}]},
        {"steps": [{"kind": "repeat", "steps": [{"kind": "wait", "seconds": 0}]}]},
        {"condition": {"kind": "all", "children": []}},
        {"action": {"kind": "task.create", "title": "Residual legacy action"}},
    ],
)
def test_sequence_document_rejects_unknown_or_invalid_fields(changes):
    value = AutomationSequence("manual", None, (WaitStep(0),)).document().decode()
    with pytest.raises(InvalidInput):
        AutomationSequence.from_document(JsonDocument.from_value({**value, **changes}))


@pytest.mark.parametrize(
    ("version", "trigger", "trigger_value"),
    [
        (1, "manual", {"kind": "manual"}),
        (2, DailyTrigger("23:59"), {"kind": "daily", "time": "23:59"}),
    ],
)
def test_legacy_definition_bytes_and_fingerprints_are_unchanged(version, trigger, trigger_value):
    condition = StockCondition("p")
    rule = AutomationRule(version, trigger, condition, TaskContent("Original 𐐷"))
    original = JsonDocument.from_value(
        {
            "version": version,
            "trigger": trigger_value,
            "condition": {"kind": "stock_below_minimum", "product_id": "p"},
            "action": {"kind": "task.create", "title": "Original 𐐷"},
        }
    )
    assert rule.document().encoded == original.encoded
    assert rule.document().fingerprint == original.fingerprint
    assert AutomationRule.from_document(original) == rule
    with pytest.raises(InvalidInput, match="invalid_automation_rule"):
        AutomationSequence.from_document(original)
    with pytest.raises(InvalidInput, match="invalid_automation_rule"):
        AutomationRule.from_document(AutomationSequence("manual", None, (WaitStep(0),)).document())
