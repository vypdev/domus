"""Verify ordinary packaged workers preserve a task and one wait across complete shutdown."""

import asyncio
import json
import sys
import time
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from daily_runtime import Actor, Clock

from domus.application.automation_scheduled_planning import DailyAutomationPlanner
from domus.application.automation_sequences import (
    ENABLE_SEQUENCE,
    AutomationSequences,
    SequenceControlRequest,
)
from domus.application.fixed_materialization import MaintenanceScope
from domus.application.household_commands import HouseholdCommands, SetupHousehold
from domus.application.task_commands import (
    CompleteTask,
    CreateTask,
    ReopenTask,
    TaskCommands,
    VerifyTask,
)
from domus.application.task_events import TaskEventFeed
from domus.composition import automation, ingress, server
from domus.domain.automation import AutomationSequence, TaskApprovalTrigger, TaskStep, WaitStep
from domus.domain.automation_sequence_progress import SequenceStatus, sequence_approval_key
from domus.domain.identity import Member, MemberStatus, Role
from domus.domain.task_values import TaskContent, VerificationState
from domus.infrastructure.application_runtime import SecureIdentifiers, TimeZoneCatalog
from domus.infrastructure.recurrence_time import PinnedRecurrenceTime
from domus.infrastructure.recurrence_worker import MaintenanceWorker
from domus.infrastructure.sqlite import SCHEMA_VERSION
from domus.infrastructure.task_cursor import TaskCursor


def exercise(mode, approval):
    assert SCHEMA_VERSION == 44
    clock, actor, identifiers = Clock(), Actor(), SecureIdentifiers()

    def owned(root):
        with (
            patch.object(automation, "SystemClock", lambda: clock),
            patch.object(
                automation,
                "MaintenanceWorker",
                lambda tick, name: MaintenanceWorker(tick, name, interval=0.1),
            ),
        ):
            if mode == "native":
                return ingress.create_owned_runtime(
                    "fixture", "edge", root, ("https://domus.fixture",)
                )
            return server.create_owned_runtime(
                "http://ha.fixture", "https://domus.fixture", "edge", root
            )

    def state(runtime, run_id):
        with runtime.storage.database.read() as unit:
            return unit.automation_sequences.run("home", run_id), unit.tasks.definitions("home")

    async def reach(runtime, run_id, status):
        deadline = time.monotonic() + 10
        while time.monotonic() < deadline:
            run, tasks = state(runtime, run_id)
            if run is not None and run.progress.status is status:
                return run, tasks
            await asyncio.sleep(0.05)
        raise AssertionError("Owned sequence worker did not reach " + status.value)

    with TemporaryDirectory(prefix="sequence-worker-image-") as directory:
        root = Path(directory)
        runtime = owned(root)
        try:
            store = runtime.storage.database
            HouseholdCommands(store, actor, actor, TimeZoneCatalog(), clock, identifiers).setup(
                "setup", SetupHousehold("Fictional sequence image household", "UTC")
            )
            sequences = AutomationSequences(
                store,
                MaintenanceScope(store.installation, "home"),
                actor,
                actor.current,
                clock,
                identifiers,
                DailyAutomationPlanner(PinnedRecurrenceTime()),
                TaskCursor(clock, b"d" * 32),
            )
            trigger = "manual"
            if approval:
                task_commands = TaskCommands(store, actor, clock, identifiers)
                with store.write() as unit:
                    unit.members.save(
                        Member(
                            "restricted",
                            "home",
                            "restricted-fixture",
                            Role.RESTRICTED,
                            MemberStatus.ACTIVE,
                            1,
                        ),
                        0,
                    )
                task = task_commands.create(
                    "source", CreateTask(TaskContent("Image approval source"))
                )
                source = task.result.decode()
                occurrence = source["occurrence_id"]
                trigger = TaskApprovalTrigger(source["definition_id"])
            plan = AutomationSequence(
                trigger,
                None,
                (TaskStep("First image task"), WaitStep(10), TaskStep("Later image task")),
            )
            draft = sequences.save("draft", None, 0, plan)
            rule = draft.result.decode()["rule_id"]
            sequences.configure("enable", ENABLE_SEQUENCE, SequenceControlRequest(rule, 1, 0))
            if approval:
                done = task_commands.complete(
                    "first-completion", CompleteTask(occurrence, 1, ("restricted",), clock.now())
                ).result.decode()["cycle"]["cycle_id"]
                task_commands.verify(
                    "first-approval", VerifyTask(occurrence, 2, done, VerificationState.APPROVED)
                )
                task_commands.reopen("reopen", ReopenTask(occurrence, 3, done, "Repeat the task"))
                done = task_commands.complete(
                    "second-completion", CompleteTask(occurrence, 4, ("restricted",), clock.now())
                ).result.decode()["cycle"]["cycle_id"]
                task_commands.verify(
                    "second-approval", VerifyTask(occurrence, 5, done, VerificationState.APPROVED)
                )
                feed = TaskEventFeed(store, store.installation).read().items
                binding = sequences.view(rule).active.binding
                skipped_id = sequence_approval_key(binding, feed[1].event_key)
                run_id = sequence_approval_key(binding, feed[-1].event_key)
            else:
                admitted = sequences.admit("admit", SequenceControlRequest(rule, 1, 1))
                run_id = admitted.result.decode()["run_id"]
            actor.available = False

            async def first_lifetime():
                async with runtime.app.router.lifespan_context(runtime.app):
                    return await reach(runtime, run_id, SequenceStatus.WAITING)

            waiting, tasks = asyncio.run(first_lifetime())
            assert len(tasks) == 1 + approval
            if approval:
                skipped, _ = state(runtime, skipped_id)
                assert skipped.approval.reopened and not skipped.results
                assert (
                    waiting.approval.occurrence_id == occurrence and not waiting.approval.reopened
                )
            assert waiting.progress.wait_until_ms == clock.now() + 10_000
            original = waiting.results[0].task_operation_id
        finally:
            runtime.close()
        assert not runtime.automation_worker.is_running
        clock.value = waiting.progress.wait_until_ms - 1
        restarted = owned(root)
        try:
            persisted, prior = state(restarted, run_id)
            assert persisted == waiting and len(prior) == 1 + approval
            clock.value += 1

            async def restarted_lifetime():
                async with restarted.app.router.lifespan_context(restarted.app):
                    return await reach(restarted, run_id, SequenceStatus.COMPLETED)

            settled, result = asyncio.run(restarted_lifetime())
            assert len(result) == 2 + approval and settled.results[0].task_operation_id == original
            assert settled.results[1].deadline_ms == waiting.progress.wait_until_ms
        finally:
            restarted.close()
        assert not restarted.automation_worker.is_running
    print(
        json.dumps(
            {
                "completed_steps": 3,
                "task_effects": 2,
                "worker_joined": True,
                "deadline_retained": True,
                "reopened_approval_skipped": approval,
            }
        )
    )


if __name__ == "__main__":
    exercise(sys.argv[1], sys.argv[2] == "approval")
