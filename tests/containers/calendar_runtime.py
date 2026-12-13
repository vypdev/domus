"""Disposable installed-runtime seed for the packaged calendar acceptance."""

import hashlib
import json
import os
import shutil
import subprocess
import sys
from contextlib import closing
from datetime import UTC, datetime, timedelta
from pathlib import Path

import uvicorn

from domus.application.fixed_recurrence import FixedRecurrencePlanner
from domus.application.household_commands import HouseholdCommands, SetupHousehold
from domus.application.inventory import InventoryCommands
from domus.application.points import PointsConsumer
from domus.application.recurrence_commands import CreateFixedTask, RecurrenceCommands
from domus.application.task_commands import TaskCommands
from domus.application.task_requests import (
    CompleteTask,
    CreateTask,
    CreateTaskOccurrence,
    UpdateTaskDefinition,
)
from domus.composition.server import create_owned_runtime
from domus.domain.identity import HumanIdentity, Member, MemberStatus, Role
from domus.domain.inventory import BaseUnit
from domus.domain.nominal_recurrence import CalendarNominalExpansion
from domus.domain.recurrence_rules import FixedPattern, Frequency, NominalDate
from domus.domain.recurrence_time import TimePolicy
from domus.domain.storage import Installation
from domus.domain.task_material_values import MaterialQuantity
from domus.domain.task_values import DefinitionState, OccurrenceState, TaskContent, TaskOverrides
from domus.entrypoints.ha_family_points_http import FamilyPointsGrant
from domus.infrastructure.application_runtime import SecureIdentifiers, SystemClock, TimeZoneCatalog
from domus.infrastructure.owned_storage import open_storage
from domus.infrastructure.recurrence_time import PinnedRecurrenceTime
from domus.infrastructure.sqlite import SQLiteDatabase

ROOT = Path("/data/domus")
RUNTIME_UID = 65532
FAMILY_POINTS_MEMBER = "family.fixture"


class Actor:
    def current(self):
        return HumanIdentity("calendar-fixture-admin", True, True, False)

    def get(self, _identifier):
        raise AssertionError("The seed does not query a human directory")


def seed(channel, label):
    with closing(open_storage(ROOT, channel)) as storage:
        store = storage.database
        clock, identifiers, actor = SystemClock(), SecureIdentifiers(), Actor()
        HouseholdCommands(store, actor, actor, TimeZoneCatalog(), clock, identifiers).setup(
            "fixture-household", SetupHousehold(label, "UTC")
        )
        tasks = TaskCommands(store, actor, clock, identifiers)
        created = tasks.create("fixture-task", CreateTask(TaskContent(f"{label} deadline")))
        # Keep future work outside today when the emulated Core run crosses midnight.
        future = datetime.now(UTC) + timedelta(days=2)
        due_at = int(future.timestamp() * 1000)
        tasks.create_occurrence(
            "fixture-due",
            CreateTaskOccurrence(created.result.decode()["definition_id"], due_at=due_at),
        )
        tasks.create_occurrence(
            "fixture-overdue",
            CreateTaskOccurrence(created.result.decode()["definition_id"], due_at=1),
        )
        times = PinnedRecurrenceTime()
        rule = FixedPattern(NominalDate(future.date()), Frequency.DAILY, count=1)
        RecurrenceCommands(
            store,
            actor,
            clock,
            identifiers,
            FixedRecurrencePlanner(CalendarNominalExpansion(), times),
        ).create_fixed(
            "fixture-rule",
            CreateFixedTask(
                CreateTask(TaskContent(f"{label} plan")),
                rule,
                TimePolicy("UTC", times.data_identity),
            ),
        )
        inventory = InventoryCommands(store, actor, clock, identifiers)
        product = inventory.register(
            "fixture-product", f"{label} private product", BaseUnit.PIECE
        ).result.decode()["product_id"]
        inventory.configure_replenishment(
            "fixture-stock-policy", product, MaterialQuantity("2"), MaterialQuantity("4"), 0
        )
        inventory.intake("fixture-stock-intake", product, MaterialQuantity("1"))
        with store.write() as unit:
            unit.members.save(
                Member(
                    FAMILY_POINTS_MEMBER,
                    "home",
                    "calendar-fixture-family",
                    Role.ADULT,
                    MemberStatus.ACTIVE,
                    1,
                ),
                0,
            )
        work = tasks.create(
            "fixture-points-task",
            CreateTask(
                TaskContent("Weekly points fixture"), overrides=TaskOverrides(point_value_minor=175)
            ),
        ).result.decode()
        tasks.complete(
            "fixture-points-completion",
            CompleteTask(work["occurrence_id"], 1, (FAMILY_POINTS_MEMBER,), clock.now()),
        )
        tasks.update_definition(
            "fixture-points-rename",
            UpdateTaskDefinition(
                work["definition_id"],
                1,
                TaskContent("Renamed points fixture"),
                DefinitionState.ACTIVE,
            ),
        )
        PointsConsumer(store, store.installation, clock).tick(lambda: True)
        print(storage.installation.instance_id)


def change_attention(stage):
    marker = json.loads((ROOT / "installation.json").read_text())
    assert marker["channel"] == "edge"
    directory = ROOT
    if marker["schema_version"] == 2:
        directory = ROOT / "generations" / marker["generation_id"]
    store = SQLiteDatabase(directory / "domus.sqlite3", Installation(marker["instance_id"], "edge"))
    with store.read() as unit:
        (product,) = [
            row
            for row in unit.inventory.products("home", "", 10)
            if row.name.endswith(" edge private product")
        ]
        (overdue,) = [
            row
            for row in unit.tasks.occurrences("home", open_only=False, limit=20)
            if row.due_at == 1 and row.definition_snapshot.content.title.endswith(" edge deadline")
        ]
    clock, identifiers, actor = SystemClock(), SecureIdentifiers(), Actor()
    if stage == "close":
        with store.write() as unit:
            unit.tasks.save_occurrence(
                overdue.transition(OccurrenceState.CANCELLED, "Withdrawn fixture"), overdue.revision
            )
    elif stage == "restock":
        InventoryCommands(store, actor, clock, identifiers).intake(
            "attention-fixture-intake", product.product_id, MaterialQuantity("1")
        )
    else:
        assert stage == "overdue"
        TaskCommands(store, actor, clock, identifiers).create_occurrence(
            "attention-fixture-overdue",
            CreateTaskOccurrence(overdue.definition_snapshot.definition_id, due_at=2),
        )


def owned_path(path):
    path.mkdir(mode=0o700, parents=True)
    os.chown(path, RUNTIME_UID, RUNTIME_UID)


def serve(mode, channel, host, config_path):
    os.umask(0o077)
    ROOT.parent.mkdir(exist_ok=True)
    ROOT.parent.chmod(0o755)
    if ROOT.exists():
        instance = json.loads((ROOT / "installation.json").read_text())["instance_id"]
    else:
        owned_path(ROOT)
        label = f"{mode} {channel}"
        completed = subprocess.run(
            [sys.executable, __file__, "seed", channel, label],
            user=RUNTIME_UID,
            group=RUNTIME_UID,
            extra_groups=[],
            capture_output=True,
            check=True,
            text=True,
            timeout=12,
        )
        instance = completed.stdout.strip()
    digest = hashlib.sha256(f"{instance}.{channel}.{'d' * 64}".encode("ascii")).hexdigest()
    history_digest = hashlib.sha256(
        f"{instance}.{channel}.completion-history.{'6' * 64}".encode("ascii")
    ).hexdigest()
    deadline_digest = hashlib.sha256(
        f"{instance}.{channel}.deadlines.{'e' * 64}".encode("ascii")
    ).hexdigest()
    stock_digest = hashlib.sha256(
        f"{instance}.{channel}.stock.{'f' * 64}".encode("ascii")
    ).hexdigest()
    attention_secret = "7" if (Path(config_path).parent / "rotate-attention").exists() else "8"
    attention_digest = hashlib.sha256(
        f"{instance}.{channel}.attention.{attention_secret * 64}".encode("ascii")
    ).hexdigest()
    shopping_digest = hashlib.sha256(
        f"{instance}.{channel}.shopping.{'a' * 64}".encode("ascii")
    ).hexdigest()
    tasks_digest = hashlib.sha256(
        f"{instance}.{channel}.tasks.{'b' * 64}".encode("ascii")
    ).hexdigest()
    family_points_digest = hashlib.sha256(
        f"{instance}.{channel}.family-points.{FAMILY_POINTS_MEMBER}.{'c' * 64}".encode("ascii")
    ).hexdigest()
    balance_bearer = f"{instance}.{channel}.family-points-balance.{FAMILY_POINTS_MEMBER}.{'9' * 64}"
    family_balance_digest = hashlib.sha256(balance_bearer.encode("ascii")).hexdigest()
    if mode == "native":
        config = json.loads(Path(config_path).read_text())
        options = {
            **config["options"],
            "ha_calendar_digest": digest,
            "ha_completion_history_digest": history_digest,
            "ha_deadline_digest": deadline_digest,
            "ha_stock_digest": stock_digest,
            "ha_attention_digest": attention_digest,
            "ha_shopping_digest": shopping_digest,
            "ha_tasks_digest": tasks_digest,
            "ha_family_points_member": FAMILY_POINTS_MEMBER,
            "ha_family_points_digest": family_points_digest,
            "ha_family_balance_member": FAMILY_POINTS_MEMBER,
            "ha_family_balance_digest": family_balance_digest,
        }
        Path("/data/options.json").write_text(json.dumps(options))
        launcher = "/app/.venv/bin/domus-ha-app"
        os.environ["SUPERVISOR_TOKEN"] = "disposable-supervisor-token"
        os.execv(launcher, [launcher, "--channel", channel])
    tls = Path("/tmp/calendar-tls")
    if not tls.exists():
        owned_path(tls)
    for name in ("cert.pem", "key.pem"):
        target = tls / name
        shutil.copyfile(Path("/tls") / name, target)
        os.chown(target, RUNTIME_UID, RUNTIME_UID)
    os.setgroups([])
    os.setgid(RUNTIME_UID)
    os.setuid(RUNTIME_UID)
    runtime = create_owned_runtime(
        "https://ha.fixture",
        f"https://{host}:8443",
        channel,
        ROOT,
        ha_calendar_digest=digest,
        ha_completion_history_digest=history_digest,
        ha_deadline_digest=deadline_digest,
        ha_stock_digest=stock_digest,
        ha_attention_digest=attention_digest,
        ha_shopping_digest=shopping_digest,
        ha_tasks_digest=tasks_digest,
        ha_family_points_grant=FamilyPointsGrant(FAMILY_POINTS_MEMBER, family_points_digest),
        ha_family_balance_grant=FamilyPointsGrant(FAMILY_POINTS_MEMBER, family_balance_digest),
    )
    try:
        uvicorn.run(
            runtime.app,
            host="0.0.0.0",
            port=8443,
            proxy_headers=False,
            access_log=False,
            ssl_certfile=str(tls / "cert.pem"),
            ssl_keyfile=str(tls / "key.pem"),
        )
    finally:
        runtime.close()


if __name__ == "__main__":
    if sys.argv[1] == "seed":
        seed(*sys.argv[2:])
    elif sys.argv[1] == "attention":
        change_attention(*sys.argv[2:])
    else:
        serve(*sys.argv[1:])
