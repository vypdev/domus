"""Run the native HA authentication preview on a Supervisor-only private listener."""

import argparse
import os
import socket
import sys
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path
from typing import cast

import uvicorn
from fastapi import FastAPI, Request

from domus.application.automation_scheduled_runner import DailyAutomationTick
from domus.application.household_commands import HouseholdCommands
from domus.application.household_queries import HouseholdQueries
from domus.application.member_commands import MemberCommands
from domus.application.points import PointsConsumer
from domus.application.policy_commands import PolicyCommands
from domus.application.recovery_commands import RecoveryCommands, RecoveryQueries
from domus.application.task_events import TaskEventSource
from domus.composition.automation import automation_worker
from domus.composition.ha_projections import attach_ha_projections
from domus.composition.household_administration import administration_services
from domus.composition.recurrence import bind_lifespan, recurrence_worker
from domus.composition.signals import graceful_termination
from domus.composition.tasks import task_contexts, task_event_source
from domus.domain.errors import DomusError, InvalidInput
from domus.domain.storage import Installation
from domus.entrypoints.entry_context import EntryHTTPContext
from domus.entrypoints.ha_attention_http import ATTENTION_DIGEST_ENV
from domus.entrypoints.ha_calendar_http import CALENDAR_DIGEST_ENV, HISTORY_DIGEST_ENV
from domus.entrypoints.ha_deadline_http import DEADLINE_DIGEST_ENV
from domus.entrypoints.ha_family_points_http import (
    FAMILY_BALANCE_DIGEST_ENV,
    FAMILY_BALANCE_MEMBER_ENV,
    FAMILY_POINTS_DIGEST_ENV,
    FAMILY_POINTS_MEMBER_ENV,
    FamilyPointsGrant,
)
from domus.entrypoints.ha_projection_http import PROJECTION_PORT
from domus.entrypoints.ha_shopping_http import SHOPPING_DIGEST_ENV
from domus.entrypoints.ha_stock_http import STOCK_DIGEST_ENV
from domus.entrypoints.ha_tasks_http import TASKS_DIGEST_ENV
from domus.entrypoints.household_http import HouseholdHTTPContext
from domus.entrypoints.ingress_http import create_ingress_app
from domus.entrypoints.native_http import NativeHTTPContext, create_native_app
from domus.entrypoints.ui_bundle import load_bundle
from domus.infrastructure.application_runtime import SecureIdentifiers, SystemClock, TimeZoneCatalog
from domus.infrastructure.auth_runtime import MonotonicClock, SecureEntropy
from domus.infrastructure.ha_config import HAEndpoint, PublicOrigins
from domus.infrastructure.ha_directory import HomeAssistantDirectory
from domus.infrastructure.ha_ingress import SupervisorIdentity
from domus.infrastructure.ha_member_profiles import NativeMemberProfiles
from domus.infrastructure.ha_websocket import HomeAssistantWebSocket
from domus.infrastructure.ingress_sessions import IngressRequest, IngressSessions
from domus.infrastructure.owned_storage import OwnedStorage, open_storage, reject_owned_database
from domus.infrastructure.recurrence_worker import MaintenanceWorker, RecurrenceWorker
from domus.infrastructure.sqlite import SQLiteDatabase


@dataclass
class NativeRuntime:
    app: FastAPI
    sessions: IngressSessions = field(repr=False)
    recurrence: RecurrenceWorker = field(repr=False)
    points: PointsConsumer = field(repr=False)
    points_worker: MaintenanceWorker[int] = field(repr=False)
    storage: OwnedStorage | None = field(default=None, repr=False)
    task_events: TaskEventSource | None = field(default=None, repr=False)
    automation_worker: MaintenanceWorker[DailyAutomationTick] | None = field(
        default=None, repr=False
    )

    def close(self) -> None:
        if self.automation_worker is not None:
            self.automation_worker.close()
        self.points_worker.close()
        self.recurrence.close()
        try:
            self.sessions.close()
        finally:
            if self.storage is not None:
                self.storage.close()


def create_owned_runtime(
    token: str,
    channel: str,
    data_directory: Path,
    public_origins: tuple[str, ...],
    *,
    ha_calendar_digest: str | None = None,
    ha_deadline_digest: str | None = None,
    ha_stock_digest: str | None = None,
    ha_shopping_digest: str | None = None,
    ha_tasks_digest: str | None = None,
    ha_family_points_grant: FamilyPointsGrant | None = None,
    ha_family_balance_grant: FamilyPointsGrant | None = None,
    ha_attention_digest: str | None = None,
    ha_completion_history_digest: str | None = None,
) -> NativeRuntime:
    origins = PublicOrigins(public_origins).values
    identity = SupervisorIdentity(HomeAssistantWebSocket(HAEndpoint.supervisor()), token)
    storage = open_storage(data_directory, channel)
    try:
        runtime = _compose_business(
            identity,
            storage.database,
            origins,
            ha_calendar_digest,
            ha_deadline_digest,
            ha_stock_digest,
            ha_shopping_digest,
            ha_tasks_digest,
            ha_family_points_grant,
            ha_family_balance_grant,
            ha_attention_digest,
            ha_completion_history_digest,
        )
        runtime.storage = storage
        return runtime
    except BaseException:
        storage.close()
        raise


def create_business_runtime(
    token: str,
    channel: str,
    database: Path,
    instance_id: str,
    public_origins: tuple[str, ...],
    *,
    ha_calendar_digest: str | None = None,
    ha_deadline_digest: str | None = None,
    ha_stock_digest: str | None = None,
    ha_shopping_digest: str | None = None,
    ha_tasks_digest: str | None = None,
    ha_family_points_grant: FamilyPointsGrant | None = None,
    ha_family_balance_grant: FamilyPointsGrant | None = None,
    ha_attention_digest: str | None = None,
    ha_completion_history_digest: str | None = None,
) -> NativeRuntime:
    installation = Installation(instance_id, channel)
    origins = PublicOrigins(public_origins).values
    identity = SupervisorIdentity(HomeAssistantWebSocket(HAEndpoint.supervisor()), token)
    reject_owned_database(database)
    store = SQLiteDatabase(database, installation)
    store.initialize()
    return _compose_business(
        identity,
        store,
        origins,
        ha_calendar_digest,
        ha_deadline_digest,
        ha_stock_digest,
        ha_shopping_digest,
        ha_tasks_digest,
        ha_family_points_grant,
        ha_family_balance_grant,
        ha_attention_digest,
        ha_completion_history_digest,
    )


def _compose_business(
    identity: SupervisorIdentity,
    store: SQLiteDatabase,
    origins: tuple[str, ...],
    ha_calendar_digest: str | None,
    ha_deadline_digest: str | None,
    ha_stock_digest: str | None,
    ha_shopping_digest: str | None,
    ha_tasks_digest: str | None = None,
    ha_family_points_grant: FamilyPointsGrant | None = None,
    ha_family_balance_grant: FamilyPointsGrant | None = None,
    ha_attention_digest: str | None = None,
    ha_completion_history_digest: str | None = None,
) -> NativeRuntime:
    clock, entropy = MonotonicClock(), SecureEntropy()
    sessions = IngressSessions(
        identity, store.installation, clock, entropy, entropy.new().encode("ascii")
    )
    directory = HomeAssistantDirectory(identity.lookup, identity.transport_token)
    utc, identifiers, zones = SystemClock(), SecureIdentifiers(), TimeZoneCatalog()
    tasks = task_contexts(store, store.installation)

    def request_actor(request: Request) -> IngressRequest:
        peer = cast(tuple[str, int], request.scope["client"])
        return sessions.request(
            peer[0],
            tuple(
                (key.decode("latin1"), value.decode("latin1"))
                for key, value in request.scope["headers"]
            ),
        )

    def context(request: Request) -> NativeHTTPContext:
        actor = request_actor(request)
        services = HouseholdHTTPContext(
            lambda: HouseholdQueries(store, actor.read()),
            HouseholdCommands(store, actor, directory, zones, utc, identifiers),
            MemberCommands(store, actor, directory, utc, identifiers),
            PolicyCommands(store, actor, directory, utc, identifiers),
            RecoveryCommands(store, actor, store.installation, utc, identifiers),
            lambda: RecoveryQueries(store, actor.read(), store.installation, utc),
        )
        return NativeHTTPContext(services, actor.status, actor.csrf, actor.verify_csrf)

    def ui_binding(request: Request) -> None:
        request_actor(request)

    app = create_native_app(
        context,
        origins,
        store.installation.channel,
        clock,
        correlation=lambda: "cor_" + entropy.new(),
        entry=EntryHTTPContext(store.installation, "native", clock, utc, True),
        task_context=lambda request: tasks(request_actor(request)),
        administration_context=lambda request: administration_services(
            context(request).household,
            NativeMemberProfiles(identity.lookup, identity.transport_token, request_actor(request)),
        ),
        ui_bundle=load_bundle(Path(__file__).resolve().parents[1] / "ui"),
        ui_binding=ui_binding,
    )
    attach_ha_projections(
        app,
        store,
        ha_calendar_digest,
        ha_deadline_digest,
        ha_stock_digest,
        ha_shopping_digest,
        ha_tasks_digest,
        family_points_grant=ha_family_points_grant,
        family_balance_grant=ha_family_balance_grant,
        attention_digest=ha_attention_digest,
        completion_history_digest=ha_completion_history_digest,
    )
    worker = recurrence_worker(store, store.installation)
    bind_lifespan(app, worker)
    points = PointsConsumer(store, store.installation, utc)
    points_worker = MaintenanceWorker(points.tick, "points")
    bind_lifespan(app, points_worker)
    automations = automation_worker(store, store.installation)
    bind_lifespan(app, automations)
    return NativeRuntime(
        app,
        sessions,
        worker,
        points,
        points_worker,
        task_events=task_event_source(store, store.installation),
        automation_worker=automations,
    )


def create_runtime(token: str, channel: str) -> FastAPI:
    identity = SupervisorIdentity(HomeAssistantWebSocket(HAEndpoint.supervisor()), token)
    entropy = SecureEntropy()
    return create_ingress_app(identity.prove, channel, correlation=lambda: "cor_" + entropy.new())


def _serve_ha_projections(app: FastAPI) -> None:
    config = uvicorn.Config(
        app,
        proxy_headers=False,
        forwarded_allow_ips="",
        access_log=False,
        server_header=False,
        log_level="warning",
        limit_concurrency=64,
        timeout_keep_alive=5,
        timeout_graceful_shutdown=10,
        h11_max_incomplete_event_size=65_536,
    )
    with (
        socket.create_server(("0.0.0.0", 8099)) as ingress,
        socket.create_server(("0.0.0.0", PROJECTION_PORT)) as projections,
    ):
        uvicorn.Server(config).run(sockets=[ingress, projections])


def _run(argv: list[str] | None, begin_cleanup: Callable[[], None]) -> int:
    parser = argparse.ArgumentParser(description="Run Domus behind private Home Assistant Ingress.")
    parser.add_argument("--channel", required=True, choices=("stable", "edge"))
    data = parser.add_mutually_exclusive_group()
    data.add_argument("--database", type=Path)
    data.add_argument("--data-directory", type=Path)
    parser.add_argument("--instance-id")
    parser.add_argument("--public-origin", action="append", default=[])
    args = parser.parse_args(argv)
    token = os.environ.pop("SUPERVISOR_TOKEN", "")
    calendar_digest = os.environ.pop(CALENDAR_DIGEST_ENV, None)
    deadline_digest = os.environ.pop(DEADLINE_DIGEST_ENV, None)
    stock_digest = os.environ.pop(STOCK_DIGEST_ENV, None)
    shopping_digest = os.environ.pop(SHOPPING_DIGEST_ENV, None)
    tasks_digest = os.environ.pop(TASKS_DIGEST_ENV, None)
    attention_digest = os.environ.pop(ATTENTION_DIGEST_ENV, None)
    completion_history_digest = os.environ.pop(HISTORY_DIGEST_ENV, None)
    runtime = None
    try:
        family_points_grant = FamilyPointsGrant.optional(
            os.environ.pop(FAMILY_POINTS_MEMBER_ENV, None),
            os.environ.pop(FAMILY_POINTS_DIGEST_ENV, None),
        )
        family_balance_grant = FamilyPointsGrant.optional(
            os.environ.pop(FAMILY_BALANCE_MEMBER_ENV, None),
            os.environ.pop(FAMILY_BALANCE_DIGEST_ENV, None),
        )
        projections_enabled = any(
            grant is not None
            for grant in (
                calendar_digest,
                deadline_digest,
                stock_digest,
                shopping_digest,
                tasks_digest,
                family_points_grant,
                family_balance_grant,
                attention_digest,
                completion_history_digest,
            )
        )
        if args.data_directory is not None:
            if args.instance_id or not args.public_origin:
                raise InvalidInput("invalid_persistent_configuration")
            runtime = create_owned_runtime(
                token,
                args.channel,
                args.data_directory,
                tuple(args.public_origin),
                ha_calendar_digest=calendar_digest,
                ha_deadline_digest=deadline_digest,
                ha_stock_digest=stock_digest,
                ha_shopping_digest=shopping_digest,
                ha_tasks_digest=tasks_digest,
                ha_family_points_grant=family_points_grant,
                ha_family_balance_grant=family_balance_grant,
                ha_attention_digest=attention_digest,
                ha_completion_history_digest=completion_history_digest,
            )
            app = runtime.app
        elif args.database is not None:
            if not args.instance_id or not args.public_origin:
                raise InvalidInput("invalid_persistent_configuration")
            runtime = create_business_runtime(
                token,
                args.channel,
                args.database,
                args.instance_id,
                tuple(args.public_origin),
                ha_calendar_digest=calendar_digest,
                ha_deadline_digest=deadline_digest,
                ha_stock_digest=stock_digest,
                ha_shopping_digest=shopping_digest,
                ha_tasks_digest=tasks_digest,
                ha_family_points_grant=family_points_grant,
                ha_family_balance_grant=family_balance_grant,
                ha_attention_digest=attention_digest,
                ha_completion_history_digest=completion_history_digest,
            )
            app = runtime.app
        else:
            if args.instance_id or args.public_origin or projections_enabled:
                raise InvalidInput("invalid_persistent_configuration")
            app = create_runtime(token, args.channel)
    except DomusError:
        print(
            "Start Domus as a Home Assistant app with valid configuration and owned data. "
            "Existing household records are retained.",
            file=sys.stderr,
        )
        return 2
    else:
        if projections_enabled:
            _serve_ha_projections(app)
        else:
            uvicorn.run(
                app,
                host="0.0.0.0",
                port=8099,
                workers=1,
                proxy_headers=False,
                forwarded_allow_ips="",
                access_log=False,
                server_header=False,
                log_level="warning",
                limit_concurrency=64,
                timeout_keep_alive=5,
                timeout_graceful_shutdown=10,
                h11_max_incomplete_event_size=65_536,
            )
    finally:
        begin_cleanup()
        if runtime is not None:
            runtime.close()
    return 0


def main(argv: list[str] | None = None) -> int:
    with graceful_termination() as begin_cleanup:
        return _run(argv, begin_cleanup)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
