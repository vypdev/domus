"""Verify Shopping sequence effect authority, atomicity and durable provenance."""

import sqlite3
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from dataclasses import replace

import pytest
from test_activation_compatibility import identity_at
from test_automation_sequence_execution import advance, enabled
from test_automation_sequence_execution import ready as ready

from domus.application.automation_sequence_execution import SequenceShoppingAuthority
from domus.application.automation_sequences import (
    ADMIT_SEQUENCE,
    DISABLE_SEQUENCE,
    ENABLE_SEQUENCE,
    STOP_SEQUENCE,
    SequenceControlRequest,
)
from domus.application.commands import AtomicCommands
from domus.application.inventory import InventoryCommands
from domus.application.shopping_requests import ShoppingRequest
from domus.domain.automation import (
    SHOPPING_REQUEST_ACTION,
    AutomationSequence,
    ShoppingStep,
    WaitStep,
)
from domus.domain.automation_sequence_progress import (
    SequenceProgress,
    SequenceStepResult,
    ShoppingStepResult,
    sequence_step_key,
)
from domus.domain.errors import Conflict, DatabaseRejected, Forbidden, InvalidInput, StorageFailure
from domus.domain.identity import Permission, PermissionRule
from domus.domain.inventory import BaseUnit
from domus.domain.shopping_needs import ShoppingAutomationSource, ShoppingExtra
from domus.domain.storage import CommandKey, JsonDocument
from domus.domain.task_material_values import MaterialQuantity
from domus.infrastructure.owned_storage import open_storage
from domus.infrastructure.sqlite import SCHEMA_VERSION, SQLiteDatabase
from domus.infrastructure.sqlite_activation import SQLiteActivation
from domus.infrastructure.sqlite_automation_sequences import (
    SQLiteAutomationSequences,
    verify_automation_sequences,
)
from domus.infrastructure.sqlite_receipts import SQLiteReceipts
from domus.infrastructure.sqlite_restoration import SQLiteRestorations
from domus.infrastructure.sqlite_snapshots import SQLiteSnapshots, _verify_database


def target(service, store, clock):
    inventory = InventoryCommands(store, service.actor, clock, service.identifiers)
    product = inventory.register("flour", "Flour", BaseUnit.GRAM).result.decode()["product_id"]
    named = inventory.create_shopping_list("list", "Baking").result.decode()["list_id"]
    return ShoppingStep(product, named, BaseUnit.GRAM, MaterialQuantity("12.125"))


def test_shopping_rule_and_result_documents_reject_mixed_or_malformed_provenance():
    amount = MaterialQuantity("2")
    step = ShoppingStep("product", "list", BaseUnit.GRAM, amount)
    plan = AutomationSequence("manual", None, (step,))
    canonical = plan.document().decode()
    with pytest.raises(InvalidInput, match="invalid_automation_rule"):
        AutomationSequence.from_document(JsonDocument.from_value({**canonical, "version": 3}))
    with pytest.raises(InvalidInput, match="invalid_inventory_unit"):
        ShoppingStep("product", "list", "gram", amount)
    with pytest.raises(Conflict, match="automation_sequence_shopping_unavailable"):
        SequenceProgress(plan).finish_shopping()
    with pytest.raises(InvalidInput, match="invalid_automation_sequence_result"):
        SequenceStepResult(
            0,
            100,
            task_operation_id="task-operation",
            shopping=ShoppingStepResult("extra-operation", "extra", "list"),
        )
    with pytest.raises(InvalidInput, match="invalid_shopping_automation_source"):
        ShoppingAutomationSource("rule", 1, "run", -1)
    source = ShoppingAutomationSource("rule", 1, "run", 0)
    with pytest.raises(InvalidInput, match="invalid_shopping_extra_origin"):
        ShoppingExtra(
            "extra", "product", "Flour", BaseUnit.GRAM, 2_000_000, "member", 100, automation=source
        )
    with pytest.raises(InvalidInput, match="invalid_shopping_extra_origin"):
        ShoppingExtra(
            "extra", None, "Flour", BaseUnit.GRAM, 2_000_000, None, 100, automation=source
        )


def test_rule_owned_shopping_step_commits_once_after_wait_and_writer_restart(ready, monkeypatch):
    service, engine, store, clock = ready
    step = target(service, store, clock)
    _, request = enabled(service, AutomationSequence("manual", None, (WaitStep(1), step)))
    run_id = service.admit("run", request).result.decode()["run_id"]
    assert advance(engine, run_id).status == "running"
    assert advance(engine, run_id).status == "waiting"
    waiting = service.run(run_id)
    with store.write() as unit:
        member = unit.members.by_user("home", service.read_actor().ha_user_id)
        unit.members.save(
            replace(
                member,
                revision=member.revision + 1,
                exceptions=(PermissionRule(Permission.SHOPPING_REQUEST, False),),
            ),
            member.revision,
        )
    with pytest.raises(Forbidden, match="permission_denied"):
        service.admit("new-human-run", request)
    with pytest.raises(Forbidden, match="permission_denied"):
        service.original(ADMIT_SEQUENCE, "run")
    restarted = replace(engine, transactions=SQLiteDatabase(store.path, store.installation))
    clock.now.return_value = waiting.progress.wait_until_ms
    assert advance(restarted, run_id).status == "running"
    command = CommandKey(
        "home", waiting.binding.principal, SHOPPING_REQUEST_ACTION, sequence_step_key(run_id, 1)
    )

    def reject_save(*_):
        raise StorageFailure("simulated_checkpoint_failure")

    with monkeypatch.context() as patch:
        patch.setattr(SQLiteAutomationSequences, "save", reject_save)
        with pytest.raises(StorageFailure, match="simulated_checkpoint_failure"):
            advance(restarted, run_id)
    with store.read() as unit:
        assert unit.receipts.get(command) is None
        assert unit.shopping.extras("home", step.product_id, list_id=step.list_id) == ()

    with ThreadPoolExecutor(2) as pool:
        evidence = tuple(pool.map(lambda worker: advance(worker, run_id), (engine, restarted)))
    assert [result.status for result in evidence] == ["completed", "completed"]
    assert sum(result.receipt is not None for result in evidence) == 1
    with store.read() as unit:
        receipt = unit.receipts.get(command)
        (extra,) = unit.shopping.extras("home", step.product_id, list_id=step.list_id)
        result = service.run(run_id).results[1].shopping
        assert result.operation_id == receipt.operation_id
        assert result.extra_id == extra.extra_id
        assert extra.quantity == 12_125_000 and extra.automation.run_id == run_id
    with store.write() as unit:
        member = unit.members.by_user("home", service.read_actor().ha_user_id)
        unit.members.save(
            replace(
                member,
                revision=member.revision + 1,
                exceptions=(PermissionRule(Permission.HOUSEHOLD_READ, False),),
            ),
            member.revision,
        )
    with pytest.raises(Forbidden, match="permission_denied"):
        service.run_view(run_id)
    with closing(sqlite3.connect(store.path, autocommit=True)) as db:
        db.row_factory = sqlite3.Row
        assert _verify_database(db, store, previous=False) == SCHEMA_VERSION
        with pytest.raises(StorageFailure, match="invalid_automation_sequence_shopping_proof"):
            verify_automation_sequences(db, store.installation, allow_shopping=False)
        db.execute("UPDATE shopping_extras SET automation_rule_revision=2")
        with pytest.raises(DatabaseRejected, match="invalid_snapshot_records"):
            _verify_database(db, store, previous=False)


def test_worker_rejects_mismatched_shopping_proof_and_rolls_back_unexpected_write_error(
    ready, monkeypatch
):
    service, engine, store, clock = ready
    step = target(service, store, clock)
    _, request = enabled(service, AutomationSequence("manual", None, (step,)))
    run_id = service.admit("run", request).result.decode()["run_id"]
    assert advance(engine, run_id).status == "running"
    run = service.run(run_id)
    command = CommandKey(
        "home", run.binding.principal, SHOPPING_REQUEST_ACTION, sequence_step_key(run_id, 0)
    )
    with store.read() as unit, pytest.raises(Forbidden, match="automation_sequence_grant_denied"):
        SequenceShoppingAuthority(engine.scope, run, replace(step, list_id="other")).require(
            command, unit
        )

    def reject_write(*_):
        raise InvalidInput("unexpected_shopping_write_error")

    with monkeypatch.context() as patch:
        patch.setattr(ShoppingRequest, "add", reject_write)
        with pytest.raises(InvalidInput, match="unexpected_shopping_write_error"):
            advance(engine, run_id)
    original_get = SQLiteReceipts.get

    def falsify_target(receipts, key):
        receipt = original_get(receipts, key)
        if key == command and receipt is not None:
            return replace(
                receipt, result=JsonDocument.from_value({"extra_id": "extra", "list_id": "wrong"})
            )
        return receipt

    original_write = AtomicCommands.in_unit

    def falsify_confirmation(commands, unit, key, payload, apply):
        receipt = original_write(commands, unit, key, payload, apply)
        return replace(
            receipt, result=JsonDocument.from_value({"extra_id": "extra", "list_id": "wrong"})
        )

    with monkeypatch.context() as patch:
        patch.setattr(AtomicCommands, "in_unit", falsify_confirmation)
        with pytest.raises(StorageFailure, match="invalid_automation_sequence_shopping_proof"):
            advance(engine, run_id)
    with store.read() as unit:
        assert unit.receipts.get(command) is None
        assert unit.shopping.extras("home", step.product_id) == ()

    # Persisted proof is checked independently during snapshot verification.
    completed = advance(engine, run_id)
    with closing(sqlite3.connect(store.path, autocommit=True)) as db:
        db.row_factory = sqlite3.Row
        with monkeypatch.context() as patch:
            patch.setattr(SQLiteReceipts, "get", falsify_target)
            with pytest.raises(StorageFailure, match="invalid_automation_sequence_shopping_proof"):
                verify_automation_sequences(db, store.installation)
        assert completed.receipt is not None
    with store.write() as unit:
        receipt = unit.receipts.get(command)
        extra = unit.shopping.extra("home", receipt.result.decode()["extra_id"])
        unit.shopping.add_extra(
            "home",
            replace(
                extra, extra_id="orphan", automation=replace(extra.automation, run_id="unknown-run")
            ),
            list_id=step.list_id,
        )
    with closing(sqlite3.connect(store.path)) as db:
        db.row_factory = sqlite3.Row
        with pytest.raises(StorageFailure, match="invalid_automation_sequence_shopping_proof"):
            verify_automation_sequences(db, store.installation)


def test_revoked_permission_blocks_grant_and_missing_destination_denies_the_step(ready):
    service, engine, store, clock = ready
    step = target(service, store, clock)
    plan = AutomationSequence("manual", None, (step,))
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
    run = service.admit("run", replace(request, expected_control_revision=1))
    run_id = run.result.decode()["run_id"]
    with closing(sqlite3.connect(store.path, autocommit=True)) as db:
        db.execute("DELETE FROM shopping_lists WHERE list_id=?", (step.list_id,))
    assert advance(engine, run_id).status == "running"
    assert advance(engine, run_id).status == "denied"
    assert service.run(run_id).results == ()
    with store.read() as unit:
        assert unit.shopping.extras("home", step.product_id) == ()


@pytest.mark.parametrize("stop_by", ["cancel", "disable"])
def test_stopping_a_shopping_run_preserves_only_the_committed_request(ready, stop_by):
    service, worker, store, clock = ready
    step = target(service, store, clock)
    _, request = enabled(service, AutomationSequence("manual", None, (step, step)))
    run_id = service.admit("first-run", request).result.decode()["run_id"]
    assert advance(worker, run_id).status == "running"
    observed = service.run(run_id)

    def stop():
        if stop_by == "cancel":
            return service.change_run("stop", STOP_SEQUENCE, run_id, observed.revision)
        return service.configure("stop", DISABLE_SEQUENCE, request)

    with ThreadPoolExecutor(2) as pool:
        effect = pool.submit(advance, worker, run_id)
        stopped = pool.submit(stop)
        completed_step = effect.result().receipt
        assert stopped.result() is not None
    assert advance(worker, run_id).status == "cancelled"
    previous = service.run(run_id)
    assert len(previous.results) == int(completed_step is not None)
    with store.read() as unit:
        extras = unit.shopping.extras("home", step.product_id, list_id=step.list_id)
        assert [extra.extra_id for extra in extras] == [
            item.shopping.extra_id for item in previous.results
        ]

    if stop_by == "disable":
        service.configure(
            "enable-again", ENABLE_SEQUENCE, replace(request, expected_control_revision=2)
        )
        request = replace(request, expected_control_revision=3)
    fresh_id = service.admit("fresh-run", request).result.decode()["run_id"]
    assert advance(worker, fresh_id).status == "running"
    assert advance(worker, fresh_id).status == "running"
    assert advance(worker, fresh_id).status == "completed"
    assert advance(worker, run_id).receipt is None
    with store.read() as unit:
        extras = unit.shopping.extras("home", step.product_id, list_id=step.list_id)
        assert sum(extra.automation.run_id == fresh_id for extra in extras) == 2
        assert sum(extra.automation.run_id == run_id for extra in extras) == len(previous.results)


@pytest.mark.parametrize("includes_effect", [False, True])
def test_restored_run_keeps_shopping_receipt_without_reapplying_demand(tmp_path, includes_effect):
    root = tmp_path / "source"
    root.mkdir(mode=0o700)
    service, worker, store, clock = ready.__wrapped__(root)
    identity_at(root, store.installation)
    step = target(service, store, clock)
    _, request = enabled(service, AutomationSequence("manual", None, (step, WaitStep(0))))
    run_id = service.admit("run", request).result.decode()["run_id"]
    assert advance(worker, run_id).status == "running"
    if includes_effect:
        assert advance(worker, run_id).receipt is not None
    archive, prepared = tmp_path / "archive", tmp_path / "prepared"
    checkpoint = SQLiteSnapshots(store, archive, store.installation, clock).create("saved-run")
    if not includes_effect:
        assert advance(worker, run_id).receipt is not None
    for status in ("waiting", "completed"):
        assert advance(worker, run_id).status == status
    result = service.run(run_id).results[0].shopping
    with store.read() as unit:
        original_extra = unit.shopping.extra("home", result.extra_id)
    SQLiteRestorations(store, archive, prepared, store.installation, clock, checkpoint).prepare(
        "restore-shopping"
    )
    assert SQLiteActivation(root, store.installation, clock, prepared).activate().state == "active"
    with closing(open_storage(root, "edge")) as selected:
        restored = replace(service, transactions=selected.database)
        effect = restored.run_view(run_id).results[0]["shopping"]
        assert effect["operation_id"] == result.operation_id
        assert effect["extra_id"] == (result.extra_id if includes_effect else None)
        advanced = advance(replace(worker, transactions=selected.database), run_id)
        assert advanced.status == "completed" and advanced.receipt is None
        with selected.database.read() as unit:
            assert len(unit.shopping.extras("home", step.product_id)) == int(includes_effect)
        new_archive = tmp_path / "restored-snapshot"
        verified = SQLiteSnapshots(
            selected.database, new_archive, store.installation, clock
        ).create("restored-shopping")
        assert verified.schema_version == 44
        if not includes_effect:
            with selected.database.write() as unit:
                unit.shopping.add_extra("home", original_extra, list_id=step.list_id)
            with selected.database._connection() as db:
                with pytest.raises(
                    StorageFailure, match="invalid_automation_sequence_shopping_proof"
                ):
                    verify_automation_sequences(db, store.installation)
