"""Current template facts stay independent of captured work and current write grants."""

from dataclasses import replace
from datetime import date

import pytest
from test_fixed_materialization import configured
from test_relative_materialization import configured as relative_configured
from test_task_queries import queries

from domus.application.recurrence_sources import RecurrenceSourceObservations
from domus.application.relative_lifecycle import RelativeLifecycle
from domus.application.relative_recurrence import RelativeRecurrencePlanner
from domus.application.task_commands import TaskCommands
from domus.application.task_requests import CompleteTask, UpdateTaskDefinition
from domus.domain.errors import Forbidden, NotFound
from domus.domain.identity import Permission, PermissionRule
from domus.domain.recurrence_records import ScheduleState
from domus.domain.recurrence_rules import NominalDate
from domus.domain.task_values import Priority
from domus.infrastructure.sqlite import SQLiteDatabase


@pytest.mark.parametrize(
    "state,revision,changed,code",
    [
        ("active", 1, False, "task_unchanged"),
        ("archived", 1, True, "task_transition_conflict"),
        ("active", 2**63 - 1, True, "task_revision_exhausted"),
        ("archived", 2**63 - 1, False, "task_revision_exhausted"),
    ],
)
def test_existing_template_boundary_codes_and_revision_validation_order_remain_truthful(
    state, revision, changed, code
):
    from test_tasks import definition

    from domus.domain.errors import Conflict
    from domus.domain.task_values import DefinitionState

    value = definition(state=DefinitionState(state), revision=revision)
    work = value.new_occurrence("already-created", 20) if state != "archived" else None
    content = replace(value.content, title="Changed") if changed else value.content
    with pytest.raises(Conflict, match=code):
        value.revise(content, value.overrides, value.state)
    assert value.revision == revision
    if work is not None:
        assert work.definition_snapshot == value


def test_actual_definition_write_failure_rolls_back_recurring_template_work_and_evidence(
    tmp_path, monkeypatch
):
    from test_task_commands import counts

    from domus.domain.errors import StorageFailure
    from domus.infrastructure.sqlite_tasks import SQLiteTasks

    maintenance, store, actor, identifiers, schedule_id, before = configured(tmp_path)
    created = maintenance.step(schedule_id, before)
    with store.read() as unit:
        work = unit.tasks.occurrence("home", created.occurrence_id)
        definition = work.definition_snapshot
    commands = TaskCommands(store, actor, maintenance.clock, identifiers)
    original = SQLiteTasks.save_definition

    def fail(self, value, expected_revision):
        original(self, value, expected_revision)
        raise StorageFailure("injected_template_failure")

    monkeypatch.setattr(SQLiteTasks, "save_definition", fail)
    evidence = counts(store)
    with pytest.raises(StorageFailure, match="injected_template_failure"):
        commands.update_definition(
            "failed-template",
            UpdateTaskDefinition(
                definition.definition_id,
                definition.revision,
                replace(definition.content, title="Never committed"),
                definition.state,
            ),
        )
    assert counts(store) == evidence
    assert (
        queries(store, actor.current()).template(definition.definition_id).definition == definition
    )
    with store.read() as unit:
        assert unit.tasks.occurrence("home", work.occurrence_id) == work


def test_restored_away_template_original_is_historical_and_never_reapplies_its_content(tmp_path):
    from test_activation_compatibility import identity_at
    from test_sqlite_snapshots import Clock

    from domus.infrastructure.owned_storage import open_storage
    from domus.infrastructure.sqlite_activation import SQLiteActivation
    from domus.infrastructure.sqlite_restoration import SQLiteRestorations
    from domus.infrastructure.sqlite_snapshots import SQLiteSnapshots

    root, archive, target = tmp_path / "source", tmp_path / "archive", tmp_path / "prepared"
    root.mkdir(mode=0o700)
    maintenance, store, actor, identifiers, schedule_id, before = configured(root)
    created = maintenance.step(schedule_id, before)
    with store.read() as unit:
        definition = unit.tasks.occurrence("home", created.occurrence_id).definition_snapshot
    identity_at(root, store.installation)
    checkpoint = SQLiteSnapshots(store, archive, store.installation, Clock()).create(
        "before-template"
    )
    request = UpdateTaskDefinition(
        definition.definition_id,
        definition.revision,
        replace(definition.content, title="Restored away"),
        definition.state,
    )
    commands = TaskCommands(store, actor, maintenance.clock, identifiers)
    original = commands.update_definition("template-original", request)
    SQLiteRestorations(store, archive, target, store.installation, Clock(), checkpoint).prepare(
        "restore-template"
    )
    assert SQLiteActivation(root, store.installation, Clock(), target).activate().state == "active"
    selected = open_storage(root, "edge")
    try:
        current = queries(selected.database, actor.current()).template(definition.definition_id)
        historical = queries(selected.database, actor.current()).original(
            "task.definition.update", "template-original"
        )
        assert current.definition == definition and current.recurring
        assert (
            historical.receipt.historical
            and historical.receipt.operation_id == original.operation_id
        )
        replay = TaskCommands(
            selected.database, actor, maintenance.clock, identifiers
        ).update_definition("template-original", request)
        assert replay.historical and replay.result == original.result
        assert (
            queries(selected.database, actor.current())
            .template(definition.definition_id)
            .definition
            == definition
        )
    finally:
        selected.close()


def test_selected_template_reads_current_definition_without_rewriting_materialized_work(tmp_path):
    maintenance, store, actor, identifiers, schedule_id, before = configured(tmp_path, count=3)
    before = NominalDate(date(2026, 4, 2))
    first = maintenance.step(schedule_id, before)
    already_future = maintenance.step(schedule_id, before)
    with store.read() as unit:
        original = unit.tasks.occurrence("home", first.occurrence_id)
        future = unit.tasks.occurrence("home", already_future.occurrence_id)
        definition = original.definition_snapshot
        original_rule = unit.recurrence.schedule("home", schedule_id)
    commands = TaskCommands(store, actor, maintenance.clock, identifiers)
    commands.update_definition(
        "edit-template",
        UpdateTaskDefinition(
            definition.definition_id,
            definition.revision,
            replace(definition.content, title="Later instructions", priority=Priority.HIGH),
            definition.state,
        ),
    )
    current = queries(store, actor.current()).template(definition.definition_id)
    assert current.definition.revision == definition.revision + 1
    assert current.definition.content.title == "Later instructions"
    assert current.recurring and current.can_manage
    generated = maintenance.step(schedule_id, before)
    assert generated.status == "created"
    with store.read() as unit:
        assert unit.tasks.occurrence("home", first.occurrence_id) == original
        assert unit.tasks.occurrence("home", already_future.occurrence_id) == future
        assert unit.recurrence.schedule("home", schedule_id) == original_rule
        later = unit.tasks.occurrence("home", generated.occurrence_id)
        assert later.definition_snapshot == current.definition
        assert later.occurrence_id not in (original.occurrence_id, future.occurrence_id)


def test_template_read_does_not_confuse_paused_or_retired_schedule_with_old_work(tmp_path):
    maintenance, store, actor, _, schedule_id, _ = configured(tmp_path)
    with store.write() as unit:
        rule = unit.recurrence.schedule("home", schedule_id)
        unit.recurrence.save_schedule(replace(rule, state=ScheduleState.PAUSED, revision=2), 1)
    service = queries(store, actor.current())
    assert service.template(rule.definition_id).recurring
    with store.write() as unit:
        paused = unit.recurrence.schedule("home", schedule_id)
        unit.recurrence.save_schedule(replace(paused, state=ScheduleState.RETIRED, revision=3), 2)
    assert not service.template(rule.definition_id).recurring


def test_management_revocation_keeps_independently_authorized_current_template_read(tmp_path):
    maintenance, store, actor, _, schedule_id, _ = configured(tmp_path)
    with store.read() as unit:
        definition_id = unit.recurrence.schedule("home", schedule_id).definition_id
    with store.write() as unit:
        member = unit.members.by_user("home", actor.current().ha_user_id)
        unit.members.save(
            replace(
                member,
                exceptions=(PermissionRule(Permission.TASKS_MANAGE, False),),
                revision=member.revision + 1,
            ),
            member.revision,
        )
    current = queries(store, actor.current()).template(definition_id)
    assert current.recurring and not current.can_manage
    assert current.definition == queries(store, actor.current()).definition(definition_id)


def test_template_missing_foreign_and_revoked_reads_disclose_no_definition(tmp_path):
    _, store, actor, _, _, _ = configured(tmp_path)
    service = queries(store, actor.current())
    with pytest.raises(NotFound, match="task_definition_missing"):
        service.template("missing")
    with pytest.raises(Forbidden):
        replace(service, household_id="foreign").template("missing")
    with store.write() as unit:
        member = unit.members.by_user("home", actor.current().ha_user_id)
        unit.members.save(
            replace(
                member,
                exceptions=(PermissionRule(Permission.TASKS_READ, False),),
                revision=member.revision + 1,
            ),
            member.revision,
        )
    with pytest.raises(Forbidden):
        service.template("missing")


@pytest.mark.parametrize("timed", [False, True])
def test_relative_successor_after_restart_uses_current_template_and_preserves_prior_work(
    tmp_path, timed
):
    initial, store, actor, identifiers, schedule_id, commands = relative_configured(
        tmp_path, timed=timed
    )
    bootstrap = initial.initial(schedule_id)
    with store.read() as unit:
        prior = unit.tasks.occurrence("home", bootstrap.occurrence_id)
        member = unit.members.list("home")[0]
        schedule = unit.recurrence.relative_schedule("home", schedule_id)
    definition = prior.definition_snapshot
    commands.update_definition(
        "later-template",
        UpdateTaskDefinition(
            definition.definition_id,
            definition.revision,
            replace(
                definition.content,
                title="Later relative instructions",
                description="Exact\r\n\t🧹",
                priority=Priority.URGENT,
            ),
            definition.state,
        ),
    )
    completed = commands.complete(
        "actual-work", CompleteTask(prior.occurrence_id, prior.revision, (member.member_id,), 90)
    )
    with store.read() as unit:
        old_work = unit.tasks.occurrence("home", prior.occurrence_id)
        old_cycle = unit.tasks.cycles("home")[0]
    restarted = SQLiteDatabase(store.path, store.installation)
    source = RecurrenceSourceObservations(restarted, initial.scope)
    (record,) = source.ingest().items
    assert record.event.event_id == completed.operation_id
    lifecycle = RelativeLifecycle(
        restarted,
        initial.scope,
        RelativeRecurrencePlanner(initial.times),
        initial.clock,
        identifiers,
    )
    result = lifecycle.consume(schedule_id, record.event.event_key)
    assert result.status == "generated"
    current = queries(restarted, actor.current()).template(definition.definition_id)
    with restarted.read() as unit:
        later = unit.tasks.occurrence("home", result.occurrence_id)
        assert later.definition_snapshot == current.definition
        assert old_work.definition_snapshot == definition
        assert unit.tasks.occurrence("home", prior.occurrence_id) == old_work
        assert unit.tasks.cycle("home", old_cycle.cycle_id) == old_cycle
        assert unit.recurrence.relative_schedule("home", schedule_id) == schedule
    assert lifecycle.consume(schedule_id, record.event.event_key) == result
