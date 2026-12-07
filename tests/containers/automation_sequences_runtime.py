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
from domus.composition import automation, ingress, server
from domus.domain.automation import AutomationSequence, TaskStep, WaitStep
from domus.domain.automation_sequence_progress import SequenceStatus
from domus.infrastructure.application_runtime import SecureIdentifiers, TimeZoneCatalog
from domus.infrastructure.recurrence_time import PinnedRecurrenceTime
from domus.infrastructure.recurrence_worker import MaintenanceWorker
from domus.infrastructure.sqlite import SCHEMA_VERSION
from domus.infrastructure.task_cursor import TaskCursor


def exercise(mode):
    assert SCHEMA_VERSION == 42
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
            if run.progress.status is status:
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
            plan = AutomationSequence(
                "manual",
                None,
                (TaskStep("First image task"), WaitStep(10), TaskStep("Later image task")),
            )
            draft = sequences.save("draft", None, 0, plan)
            rule = draft.result.decode()["rule_id"]
            sequences.configure("enable", ENABLE_SEQUENCE, SequenceControlRequest(rule, 1, 0))
            admitted = sequences.admit("admit", SequenceControlRequest(rule, 1, 1))
            run_id = admitted.result.decode()["run_id"]
            actor.available = False

            async def first_lifetime():
                async with runtime.app.router.lifespan_context(runtime.app):
                    return await reach(runtime, run_id, SequenceStatus.WAITING)

            waiting, tasks = asyncio.run(first_lifetime())
            assert len(tasks) == 1
            assert waiting.progress.wait_until_ms == clock.now() + 10_000
            original = waiting.results[0].task_operation_id
        finally:
            runtime.close()
        assert not runtime.automation_worker.is_running
        clock.value = waiting.progress.wait_until_ms - 1
        restarted = owned(root)
        try:
            persisted, prior = state(restarted, run_id)
            assert persisted == waiting and len(prior) == 1
            clock.value += 1

            async def restarted_lifetime():
                async with restarted.app.router.lifespan_context(restarted.app):
                    return await reach(restarted, run_id, SequenceStatus.COMPLETED)

            settled, result = asyncio.run(restarted_lifetime())
            assert len(result) == 2 and settled.results[0].task_operation_id == original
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
            }
        )
    )


if __name__ == "__main__":
    exercise(sys.argv[1])
