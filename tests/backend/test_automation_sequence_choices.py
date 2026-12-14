"""A branch has one durable verdict and disjoint identities for both authored paths."""

import sqlite3
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from dataclasses import replace

import pytest
from test_activation_compatibility import identity_at
from test_automation_sequence_execution import advance, enabled
from test_automation_sequence_shopping import target
from test_daily_automation_control import setup

from domus.application.automation_sequence_documents import read_sequence_run, sequence_run_document
from domus.application.automation_sequence_execution import SequenceExecution
from domus.application.automation_sequences import (
    DISABLE_SEQUENCE,
    ENABLE_SEQUENCE,
    RETRY_SEQUENCE,
    STOP_SEQUENCE,
    AutomationSequences,
    SequenceControlRequest,
)
from domus.application.inventory import InventoryCommands
from domus.domain.automation import (
    AutomationSequence,
    ChoiceStep,
    StockCondition,
    TaskStep,
    WaitStep,
)
from domus.domain.automation_sequence_progress import (
    AutomationSequenceRun,
    SequenceBinding,
    SequenceProgress,
    SequenceStatus,
    SequenceStepResult,
    sequence_step_key,
)
from domus.domain.errors import Conflict, Forbidden, InvalidInput, StorageFailure
from domus.domain.identity import Permission, PermissionRule
from domus.domain.inventory import BaseUnit
from domus.domain.recurrence_time import MAX_INSTANT_MS
from domus.domain.storage import CommandKey, Installation, JsonDocument
from domus.domain.task_material_values import MaterialQuantity
from domus.infrastructure.owned_storage import open_storage
from domus.infrastructure.sqlite import SCHEMA_VERSION, SQLiteDatabase
from domus.infrastructure.sqlite_activation import SQLiteActivation
from domus.infrastructure.sqlite_restoration import SQLiteRestorations
from domus.infrastructure.sqlite_snapshots import SQLiteSnapshots, _verify_database
from domus.infrastructure.task_cursor import TaskCursor

pytest_plugins = ("test_automation_sequence_execution",)


def _plan(product: str = "soap") -> AutomationSequence:
    return AutomationSequence(
        "manual",
        None,
        (
            TaskStep("Before"),
            ChoiceStep(StockCondition(product), (TaskStep("Matching"),), (WaitStep(1),)),
            TaskStep("Continue"),
        ),
    )


def test_choice_document_counts_both_paths_and_preserves_legacy_versions():
    plan = _plan()
    document = plan.document()
    assert document.decode()["version"] == 6
    assert AutomationSequence.from_document(document) == plan
    assert plan.choice_position == 1
    assert plan.authored_steps == (
        TaskStep("Before"),
        plan.steps[1],
        TaskStep("Matching"),
        WaitStep(1),
        TaskStep("Continue"),
    )
    assert plan.next_position(1, True) == 2
    assert plan.next_position(2, True) == 4
    assert plan.next_position(1, False) == 3
    assert plan.next_position(3, False) == 4
    assert plan.result_positions_before(4, True) == (0, 2)
    assert plan.result_positions_before(4, False) == (0, 3)
    assert plan.stock_products() == ("soap",)
    assert sequence_step_key("run", 2) != sequence_step_key("run", 3)

    old = AutomationSequence("manual", None, (TaskStep("Legacy"),))
    assert old.document().decode()["version"] == 3
    assert AutomationSequence.from_document(old.document()) == old
    with pytest.raises(InvalidInput, match="invalid_automation_rule"):
        AutomationSequence.from_document(
            JsonDocument.from_value(old.document().decode() | {"version": 6})
        )
    with pytest.raises(InvalidInput, match="invalid_automation_step"):
        AutomationSequence.from_document(
            JsonDocument.from_value(document.decode() | {"version": 5})
        )
    with pytest.raises(InvalidInput, match="invalid_automation_choice"):
        ChoiceStep(StockCondition("soap"), ())
    with pytest.raises(InvalidInput, match="automation_task_limit"):
        AutomationSequence(
            "manual",
            None,
            (
                ChoiceStep(
                    StockCondition("soap"),
                    tuple(TaskStep("Matching") for _ in range(16)),
                    tuple(TaskStep("Otherwise") for _ in range(17)),
                ),
            ),
        )
    with pytest.raises(InvalidInput, match="automation_rule_node_limit"):
        AutomationSequence(
            "manual",
            None,
            (
                ChoiceStep(
                    StockCondition("soap"),
                    tuple(WaitStep(1) for _ in range(32)),
                    tuple(WaitStep(1) for _ in range(32)),
                ),
            ),
        )
    with pytest.raises(InvalidInput, match="invalid_automation_choice"):
        AutomationSequence("manual", None, (plan.steps[1], plan.steps[1]))
    with pytest.raises(InvalidInput, match="invalid_automation_choice"):
        AutomationSequence.from_document(
            JsonDocument.from_value(
                document.decode()
                | {
                    "steps": [
                        *document.decode()["steps"][:1],
                        {
                            "kind": "condition.choose",
                            "condition": None,
                            "matching": [],
                            "otherwise": [],
                            "extra": True,
                        },
                    ]
                }
            )
        )
    with pytest.raises(InvalidInput, match="invalid_automation_step_index"):
        plan.next_position(100, True)
    with pytest.raises(InvalidInput, match="invalid_automation_choice"):
        plan.next_position(plan.choice_position, None)
    assert plan.cursor_allowed(2, "true") is False
    with pytest.raises(InvalidInput, match="invalid_automation_sequence_progress"):
        plan.result_positions_before(3, True)


def test_choice_run_document_keeps_verdict_and_refuses_a_skipped_result():
    plan = _plan()
    binding = SequenceBinding(
        Installation("047cc6fb-dfb0-4fa4-b3c3-e0fe54d116b6", "edge"),
        "home",
        "rule",
        1,
        1,
        "grant",
    )
    queued = AutomationSequenceRun(
        binding,
        "run",
        10,
        SequenceProgress(plan),
        admitted_by="member",
        admission_actor="person",
        admission_key="key",
    )
    started = queued.advance(queued.progress.record_condition(True))
    before = started.advance(
        started.progress.finish_task(),
        SequenceStepResult(0, 11, "operation-0", "occurrence-0"),
    )
    chosen = before.advance(before.progress.record_choice(True))
    assert chosen.progress.index == 2 and chosen.progress.choice_matched is True
    assert chosen.results == before.results
    matching = chosen.advance(
        chosen.progress.finish_task(),
        SequenceStepResult(2, 12, "operation-2", "occurrence-2"),
    )
    assert matching.progress.index == 4
    document = sequence_run_document(matching)
    assert document.decode()["version"] == 2
    assert read_sequence_run(document.encoded) == matching
    with pytest.raises(InvalidInput, match="invalid_automation_sequence_run"):
        replace(
            matching,
            results=(*matching.results[:1], SequenceStepResult(3, 12, deadline_ms=12)),
        )
    with pytest.raises(StorageFailure, match="invalid_automation_sequence_run"):
        read_sequence_run(
            JsonDocument.from_value(document.decode() | {"choice_matched": None}).encoded
        )
    with pytest.raises(StorageFailure, match="invalid_automation_sequence_run"):
        read_sequence_run(JsonDocument.from_value(document.decode() | {"version": 3}).encoded)
    with pytest.raises(Conflict, match="automation_sequence_choice_unavailable"):
        started.progress.record_choice(True)
    with pytest.raises(InvalidInput, match="invalid_automation_condition"):
        before.progress.record_choice(1)


def test_worker_uses_current_facts_once_and_restores_both_paths(ready):
    service, engine, store, clock = ready
    inventory = InventoryCommands(store, service.actor, clock, service.identifiers)
    product = inventory.register("soap", "Soap", BaseUnit.PIECE).result.decode()["product_id"]
    inventory.configure_replenishment(
        "minimum", product, MaterialQuantity("1"), MaterialQuantity("2"), 0
    )
    plan = _plan(product)
    preview = service.preview(plan)
    assert preview.matched and preview.choice is not None and preview.choice.matched
    rule, request = enabled(service, plan)
    first = service.admit("first", request).result.decode()["run_id"]
    assert advance(engine, first).status == "running"
    assert advance(engine, first).status == "running"
    assert advance(engine, first).status == "running"
    decided = service.run(first)
    assert decided.progress.choice_matched is True and decided.progress.index == 2
    assert [result.index for result in decided.results] == [0]
    inventory.intake("restock", product, MaterialQuantity("2"))
    assert service.preview(plan).choice.matched is False
    assert advance(engine, first).receipt is not None
    assert advance(engine, first).status == "completed"
    true_run = service.run(first)
    assert [result.index for result in true_run.results] == [0, 2, 4]
    assert true_run.progress.choice_matched is True

    second = service.admit("second", request).result.decode()["run_id"]
    assert advance(engine, second).status == "running"
    assert advance(engine, second).status == "running"
    assert advance(engine, second).status == "running"
    assert service.run(second).progress.choice_matched is False
    assert advance(engine, second).status == "waiting"
    deadline = service.run(second).progress.wait_until_ms
    assert deadline is not None
    reopened = SQLiteDatabase(store.path, store.installation)
    worker = replace(engine, transactions=reopened, startup_ms=deadline - 1)
    clock.now.return_value = deadline - 1
    assert advance(worker, second).status == "waiting"
    clock.now.return_value = deadline
    assert advance(worker, second).status == "running"
    assert advance(worker, second).status == "completed"
    false_run = service.run(second)
    assert [result.index for result in false_run.results] == [0, 3, 4]
    assert false_run.progress.status is SequenceStatus.COMPLETED
    assert service.history(rule, 10, None).runs == (false_run, true_run)
    with closing(sqlite3.connect(store.path)) as db:
        db.row_factory = sqlite3.Row
        assert _verify_database(db, store, previous=False) == SCHEMA_VERSION


def test_empty_alternate_rejoins_after_a_wait_using_facts_at_the_choice(ready):
    service, worker, store, clock = ready
    inventory = InventoryCommands(store, service.actor, clock, service.identifiers)
    product = inventory.register("soap", "Soap", BaseUnit.PIECE).result.decode()["product_id"]
    inventory.configure_replenishment(
        "minimum", product, MaterialQuantity("1"), MaterialQuantity("2"), 0
    )
    plan = AutomationSequence(
        "manual",
        None,
        (
            WaitStep(1),
            ChoiceStep(StockCondition(product), (TaskStep("Only if low"),)),
            TaskStep("Always"),
        ),
    )
    _, request = enabled(service, plan)
    run_id = service.admit("first", request).result.decode()["run_id"]
    assert advance(worker, run_id).status == "running"
    assert advance(worker, run_id).status == "waiting"
    inventory.intake("restock", product, MaterialQuantity("2"))
    deadline = service.run(run_id).progress.wait_until_ms
    assert deadline is not None
    clock.now.return_value = deadline
    assert advance(worker, run_id).status == "running"
    assert advance(worker, run_id).status == "running"
    assert service.run(run_id).progress.choice_matched is False
    assert service.run(run_id).progress.index == 3
    assert advance(worker, run_id).status == "completed"
    result = service.run(run_id)
    assert [item.index for item in result.results] == [0, 3]
    with store.read() as unit:
        assert [task.content.title for task in unit.tasks.definitions("home")] == ["Always"]


def test_stopping_after_the_verdict_keeps_only_committed_effects(ready):
    service, worker, store, clock = ready
    inventory = InventoryCommands(store, service.actor, clock, service.identifiers)
    product = inventory.register("soap", "Soap", BaseUnit.PIECE).result.decode()["product_id"]
    inventory.configure_replenishment(
        "minimum", product, MaterialQuantity("1"), MaterialQuantity("2"), 0
    )
    rule, request = enabled(service, _plan(product))
    run_id = service.admit("first", request).result.decode()["run_id"]
    assert advance(worker, run_id).status == "running"
    assert advance(worker, run_id).receipt is not None
    assert advance(worker, run_id).status == "running"
    decided = service.run(run_id)
    assert decided.progress.choice_matched is True
    service.change_run("stop", STOP_SEQUENCE, run_id, decided.revision)
    stopped = service.run(run_id)
    assert stopped.progress.status is SequenceStatus.CANCELLED
    assert [item.index for item in stopped.results] == [0]
    assert advance(worker, run_id).receipt is None
    assert service.history(rule, 10, None).runs == (stopped,)
    next_id = service.admit("next", request).result.decode()["run_id"]
    for _ in range(5):
        advance(worker, next_id)
    assert [item.index for item in service.run(next_id).results] == [0, 2, 4]
    assert service.run(run_id) == stopped


@pytest.mark.parametrize("stop_by", ["cancel", "disable"])
def test_stopping_races_the_selected_effect_and_never_starts_the_continuation(ready, stop_by):
    service, worker, store, clock = ready
    inventory = InventoryCommands(store, service.actor, clock, service.identifiers)
    product = inventory.register("soap", "Soap", BaseUnit.PIECE).result.decode()["product_id"]
    inventory.configure_replenishment(
        "minimum", product, MaterialQuantity("1"), MaterialQuantity("2"), 0
    )
    plan = AutomationSequence(
        "manual",
        None,
        (
            ChoiceStep(StockCondition(product), (TaskStep("Chosen"),), (TaskStep("Skipped"),)),
            TaskStep("Continuation"),
        ),
    )
    rule, request = enabled(service, plan)
    run_id = service.admit("race", request).result.decode()["run_id"]
    assert advance(worker, run_id).status == "running"
    assert advance(worker, run_id).status == "running"
    decided = service.run(run_id)
    assert decided.progress.choice_matched is True

    def stop():
        if stop_by == "cancel":
            return service.change_run("stop", STOP_SEQUENCE, run_id, decided.revision)
        return service.configure("disable", DISABLE_SEQUENCE, request)

    with ThreadPoolExecutor(2) as pool:
        effect = pool.submit(advance, worker, run_id)
        stopped = pool.submit(stop)
        effect_result = effect.result()
        assert stopped.result() is not None
    assert advance(worker, run_id).status == "cancelled"
    result = service.run(run_id)
    assert result.progress.choice_matched is True
    assert result.progress.status is SequenceStatus.CANCELLED
    assert [item.index for item in result.results] == ([1] if effect_result.receipt else [])
    with store.read() as unit:
        assert [item.content.title for item in unit.tasks.definitions("home")] == (
            ["Chosen"] if effect_result.receipt else []
        )
    if stop_by == "disable":
        service.configure(
            "enable-again", ENABLE_SEQUENCE, replace(request, expected_control_revision=2)
        )
        assert advance(worker, run_id).status == "cancelled"
        assert service.history(rule, 10, None).runs == (result,)


def test_missing_condition_product_denies_at_the_choice_after_a_prior_effect(ready):
    service, worker, store, clock = ready
    inventory = InventoryCommands(store, service.actor, clock, service.identifiers)
    product = inventory.register("soap", "Soap", BaseUnit.PIECE).result.decode()["product_id"]
    _, request = enabled(service, _plan(product))
    run_id = service.admit("first", request).result.decode()["run_id"]
    assert advance(worker, run_id).status == "running"
    assert advance(worker, run_id).receipt is not None
    with closing(sqlite3.connect(store.path, autocommit=True)) as db:
        db.execute("DELETE FROM inventory_products WHERE product_id=?", (product,))
    assert advance(worker, run_id).status == "denied"
    denied = service.run(run_id)
    assert denied.progress.choice_matched is None
    assert [item.index for item in denied.results] == [0]


def test_racing_workers_keep_one_verdict_and_one_effect_per_branch_position(ready):
    service, worker, store, clock = ready
    inventory = InventoryCommands(store, service.actor, clock, service.identifiers)
    product = inventory.register("soap", "Soap", BaseUnit.PIECE).result.decode()["product_id"]
    inventory.configure_replenishment(
        "minimum", product, MaterialQuantity("1"), MaterialQuantity("2"), 0
    )
    _, request = enabled(service, _plan(product))
    run_id = service.admit("first", request).result.decode()["run_id"]
    assert advance(worker, run_id).status == "running"
    assert advance(worker, run_id).receipt is not None
    with ThreadPoolExecutor(2) as pool:
        outcomes = list(pool.map(lambda _: advance(worker, run_id), range(2)))
    assert all(outcome.status in ("running", "completed") for outcome in outcomes)
    while service.run(run_id).progress.status.pending:
        advance(worker, run_id)
    finished = service.run(run_id)
    assert finished.progress.choice_matched is True
    assert [item.index for item in finished.results] == [0, 2, 4]
    assert len({item.task_operation_id for item in finished.results}) == 3
    with store.read() as unit:
        assert len(unit.tasks.definitions("home")) == 3


def test_alternate_shopping_effect_needs_a_grant_and_retains_its_branch_identity(ready):
    service, worker, store, clock = ready
    shopping = target(service, store, clock)
    plan = AutomationSequence(
        "manual",
        None,
        (ChoiceStep(StockCondition(shopping.product_id), (WaitStep(0),), (shopping,)),),
    )
    saved = service.save("save", None, 0, plan)
    rule = saved.result.decode()["rule_id"]
    request = SequenceControlRequest(rule, 1, 0)
    with store.write() as unit:
        member = unit.members.by_user("home", service.read_actor().ha_user_id)
        denied = replace(
            member,
            revision=member.revision + 1,
            exceptions=(PermissionRule(Permission.SHOPPING_REQUEST, False),),
        )
        unit.members.save(denied, member.revision)
    assert service.view(rule).may_grant_shopping is False
    with pytest.raises(Forbidden, match="permission_denied"):
        service.configure("enable-denied", ENABLE_SEQUENCE, request)
    with store.write() as unit:
        unit.members.save(replace(member, revision=denied.revision + 1), denied.revision)
    service.configure("enable", ENABLE_SEQUENCE, request)
    admitted = service.admit("first", replace(request, expected_control_revision=1))
    run_id = admitted.result.decode()["run_id"]
    assert advance(worker, run_id).status == "running"
    assert advance(worker, run_id).status == "running"
    assert advance(worker, run_id).status == "completed"
    finished = service.run(run_id)
    assert finished.progress.choice_matched is False
    assert [item.index for item in finished.results] == [2]
    with store.read() as unit:
        (extra,) = unit.shopping.extras("home", shopping.product_id, list_id=shopping.list_id)
        assert extra.automation.run_id == run_id and extra.automation.step_index == 2


def test_revoking_the_selected_branch_grant_stops_new_effects_without_erasing_history(ready):
    service, worker, store, clock = ready
    shopping = target(service, store, clock)
    plan = AutomationSequence(
        "manual",
        None,
        (ChoiceStep(StockCondition(shopping.product_id), (WaitStep(0),), (shopping,)),),
    )
    rule, request = enabled(service, plan)
    run_id = service.admit("first", request).result.decode()["run_id"]
    assert advance(worker, run_id).status == "running"
    assert advance(worker, run_id).status == "running"
    assert service.run(run_id).progress.choice_matched is False
    with store.write() as unit:
        activation = unit.automation_sequences.activation("home", rule)
        unit.automation_sequences.save_activation(
            replace(activation, binding=replace(activation.binding, grant_id="revoked-grant"))
        )
    assert advance(worker, run_id).status == "denied"
    denied = service.run(run_id)
    assert denied.progress.choice_matched is False
    assert denied.results == ()
    with store.read() as unit:
        assert unit.shopping.extras("home", shopping.product_id, list_id=shopping.list_id) == ()
    with store.write() as unit:
        unit.automation_sequences.save_activation(activation)
    assert advance(worker, run_id).status == "denied"
    assert service.run(run_id) == denied
    assert service.history(rule, 10, None).runs == (denied,)


def test_failed_selected_path_retries_without_reapplying_its_committed_effect(ready):
    service, worker, store, clock = ready
    inventory = InventoryCommands(store, service.actor, clock, service.identifiers)
    product = inventory.register("soap", "Soap", BaseUnit.PIECE).result.decode()["product_id"]
    inventory.configure_replenishment(
        "minimum", product, MaterialQuantity("1"), MaterialQuantity("2"), 0
    )
    plan = AutomationSequence(
        "manual",
        None,
        (
            ChoiceStep(
                StockCondition(product),
                (TaskStep("Committed"), WaitStep(1), TaskStep("After recovery")),
                (TaskStep("Skipped"),),
            ),
        ),
    )
    rule, request = enabled(service, plan)
    run_id = service.admit("first", request).result.decode()["run_id"]
    assert advance(worker, run_id).status == "running"
    assert advance(worker, run_id).status == "running"
    assert service.run(run_id).progress.choice_matched is True
    first_effect = advance(worker, run_id)
    assert first_effect.receipt is not None
    clock.now.return_value = MAX_INSTANT_MS
    assert advance(worker, run_id).status == "failed"
    failed = service.run(run_id)
    assert failed.progress.choice_matched is True
    assert [item.index for item in failed.results] == [1]
    assert failed.results[0].task_operation_id == first_effect.receipt.operation_id
    clock.now.return_value = 10_000
    service.change_run("retry", RETRY_SEQUENCE, run_id, failed.revision)
    assert advance(worker, run_id).status == "waiting"
    deadline = service.run(run_id).progress.wait_until_ms
    assert deadline == 11_000
    clock.now.return_value = deadline
    assert advance(worker, run_id).status == "running"
    assert advance(worker, run_id).status == "completed"
    completed = service.run(run_id)
    assert [item.index for item in completed.results] == [1, 2, 3]
    assert completed.results[0] == failed.results[0]
    assert service.history(rule, 10, None).runs == (completed,)
    with store.read() as unit:
        assert [item.content.title for item in unit.tasks.definitions("home")] == [
            "Committed",
            "After recovery",
        ]


@pytest.mark.parametrize("after_branch_effect", [False, True])
def test_restored_branch_checkpoint_preserves_verdict_and_committed_effects(
    tmp_path, after_branch_effect
):
    root = tmp_path / "source"
    root.mkdir(mode=0o700)
    prior, store, actor, clock = setup(root)
    identity_at(root, store.installation)
    service = AutomationSequences(
        store,
        prior.scope,
        actor,
        actor.current,
        clock,
        prior.identifiers,
        prior.planner,
        TaskCursor(clock, b"choice-cursor-key".ljust(32, b"-")),
    )
    worker = SequenceExecution(
        store, prior.scope, clock, prior.identifiers, prior.planner, clock.now()
    )
    inventory = InventoryCommands(store, service.actor, clock, service.identifiers)
    product = inventory.register("soap", "Soap", BaseUnit.PIECE).result.decode()["product_id"]
    inventory.configure_replenishment(
        "minimum", product, MaterialQuantity("1"), MaterialQuantity("2"), 0
    )
    _, request = enabled(service, _plan(product))
    run_id = service.admit("first", request).result.decode()["run_id"]
    assert advance(worker, run_id).status == "running"
    assert advance(worker, run_id).receipt is not None
    assert advance(worker, run_id).status == "running"
    assert service.run(run_id).progress.choice_matched is True
    if after_branch_effect:
        assert advance(worker, run_id).receipt is not None
    before = service.run(run_id)
    assert [item.index for item in before.results] == ([0, 2] if after_branch_effect else [0])
    archive, target = tmp_path / "checkpoint", tmp_path / "prepared"
    checkpoint = SQLiteSnapshots(store, archive, store.installation, clock).create(
        "choice-checkpoint"
    )
    SQLiteRestorations(store, archive, target, store.installation, clock, checkpoint).prepare(
        "restore-choice"
    )
    assert SQLiteActivation(root, store.installation, clock, target).activate().state == "active"
    with closing(open_storage(root, "edge")) as selected:
        restored = replace(service, transactions=selected.database)
        resumed = replace(worker, transactions=selected.database)
        assert restored.run(run_id) == before
        while restored.run(run_id).progress.status.pending:
            advance(resumed, run_id)
        result = restored.run(run_id)
        assert result.progress.choice_matched is True
        assert [item.index for item in result.results] == [0, 2, 4]
        with selected.database.read() as unit:
            assert len(unit.tasks.definitions("home")) == 3
            for step in (0, 2, 4):
                key = CommandKey(
                    "home", result.binding.principal, "task.create", sequence_step_key(run_id, step)
                )
                receipt = unit.receipts.get(key)
                assert receipt is not None
                assert receipt.operation_id == next(
                    item.task_operation_id for item in result.results if item.index == step
                )
