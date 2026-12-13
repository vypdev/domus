"""Compose standalone authentication and optional private SQLite household services."""

import argparse
import logging
import os
import sys
from collections.abc import Callable
from dataclasses import dataclass, field
from pathlib import Path

import uvicorn
from fastapi import FastAPI

from domus.application.authentication import Authentication
from domus.application.automation_scheduled_runner import DailyAutomationTick
from domus.application.points import PointsConsumer
from domus.application.sessions import SessionGuard
from domus.application.task_events import TaskEventSource
from domus.composition.automation import automation_worker
from domus.composition.ha_projections import attach_ha_projections
from domus.composition.household import standalone_context
from domus.composition.household_administration import administration_services
from domus.composition.recurrence import bind_lifespan, recurrence_worker
from domus.composition.signals import graceful_termination
from domus.composition.tasks import task_contexts, task_event_source
from domus.domain.errors import DomusError, InvalidInput
from domus.domain.storage import Installation
from domus.entrypoints.administration_http import AdministrationHTTPContext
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
from domus.entrypoints.ha_shopping_http import SHOPPING_DIGEST_ENV
from domus.entrypoints.ha_stock_http import STOCK_DIGEST_ENV
from domus.entrypoints.ha_tasks_http import TASKS_DIGEST_ENV
from domus.entrypoints.http import HTTPSettings, create_app
from domus.entrypoints.task_http import TaskHTTPContext
from domus.entrypoints.ui_bundle import load_bundle
from domus.infrastructure.application_runtime import SystemClock
from domus.infrastructure.auth_runtime import MonotonicClock, SecureEntropy
from domus.infrastructure.ha_config import HAEndpoint, OAuthConfiguration
from domus.infrastructure.ha_http import HomeAssistantOAuth
from domus.infrastructure.ha_websocket import HomeAssistantWebSocket
from domus.infrastructure.memory_attempts import MemoryLoginAttempts
from domus.infrastructure.owned_storage import OwnedStorage, open_storage, reject_owned_database
from domus.infrastructure.recurrence_worker import MaintenanceWorker, RecurrenceWorker
from domus.infrastructure.session_access import SessionActor, SessionMemberProfiles
from domus.infrastructure.sqlite import SQLiteDatabase
from domus.infrastructure.standalone_sessions import StandaloneIdentity


@dataclass
class AuthenticationRuntime:
    app: FastAPI
    identity: StandaloneIdentity = field(repr=False)
    storage: OwnedStorage | None = field(default=None, repr=False)
    task_events: TaskEventSource | None = field(default=None, repr=False)
    recurrence: RecurrenceWorker | None = field(default=None, repr=False)

    points: PointsConsumer | None = field(default=None, repr=False)
    points_worker: MaintenanceWorker[int] | None = field(default=None, repr=False)
    automation_worker: MaintenanceWorker[DailyAutomationTick] | None = field(
        default=None, repr=False
    )

    def close(self) -> tuple[int, int]:
        if self.automation_worker is not None:
            self.automation_worker.close()
        if self.points_worker is not None:
            self.points_worker.close()
        if self.recurrence is not None:
            self.recurrence.close()
        try:
            return self.identity.shutdown()
        finally:
            if self.storage is not None:
                self.storage.close()


def create_owned_runtime(
    ha_origin: str,
    public_origin: str,
    channel: str,
    data_directory: Path,
    *,
    development_http: bool = False,
    ha_calendar_digest: str | None = None,
    ha_deadline_digest: str | None = None,
    ha_stock_digest: str | None = None,
    ha_shopping_digest: str | None = None,
    ha_tasks_digest: str | None = None,
    ha_family_points_grant: FamilyPointsGrant | None = None,
    ha_family_balance_grant: FamilyPointsGrant | None = None,
    ha_attention_digest: str | None = None,
    ha_completion_history_digest: str | None = None,
) -> AuthenticationRuntime:
    config = OAuthConfiguration(HAEndpoint(ha_origin), public_origin, development_http)
    storage = open_storage(data_directory, channel)
    try:
        runtime = _compose(
            config,
            storage.installation,
            storage.database,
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


def create_runtime(
    ha_origin: str,
    public_origin: str,
    instance_id: str,
    channel: str,
    *,
    development_http: bool = False,
    ha_calendar_digest: str | None = None,
    ha_deadline_digest: str | None = None,
    ha_stock_digest: str | None = None,
    ha_shopping_digest: str | None = None,
    ha_tasks_digest: str | None = None,
    ha_family_points_grant: FamilyPointsGrant | None = None,
    ha_family_balance_grant: FamilyPointsGrant | None = None,
    ha_attention_digest: str | None = None,
    ha_completion_history_digest: str | None = None,
    database: Path | None = None,
) -> AuthenticationRuntime:
    installation = Installation(instance_id, channel)
    config = OAuthConfiguration(HAEndpoint(ha_origin), public_origin, development_http)
    store = None
    if database is not None:
        reject_owned_database(database)
        store = SQLiteDatabase(database, installation)
        store.initialize()
    return _compose(
        config,
        installation,
        store,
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


def _compose(
    config: OAuthConfiguration,
    installation: Installation,
    store: SQLiteDatabase | None,
    ha_calendar_digest: str | None,
    ha_deadline_digest: str | None,
    ha_stock_digest: str | None,
    ha_shopping_digest: str | None,
    ha_tasks_digest: str | None = None,
    ha_family_points_grant: FamilyPointsGrant | None = None,
    ha_family_balance_grant: FamilyPointsGrant | None = None,
    ha_attention_digest: str | None = None,
    ha_completion_history_digest: str | None = None,
) -> AuthenticationRuntime:
    clock, entropy = MonotonicClock(), SecureEntropy()
    identity = StandaloneIdentity(
        HomeAssistantOAuth(config), HomeAssistantWebSocket(config.ha), clock
    )
    authentication = Authentication(MemoryLoginAttempts(), identity, clock, entropy)
    tag = f"domus-{installation.channel}-{installation.instance_id.replace('-', '')[:12]}"
    settings = HTTPSettings(config.public_origin, tag, entropy.new().encode("ascii"))
    guard = SessionGuard(identity, identity, clock)
    context = None
    administration = None
    tasks = None
    events = None
    if store is not None:
        household_factory = standalone_context(store, guard, identity, installation)
        context = household_factory

        def session_administration(session_id: str) -> AdministrationHTTPContext:
            return administration_services(
                household_factory(session_id), SessionMemberProfiles(identity, session_id)
            )

        administration = session_administration
        factory = task_contexts(store, installation)
        events = task_event_source(store, installation)

        def session_tasks(session_id: str) -> TaskHTTPContext:
            return factory(SessionActor(guard, session_id))

        tasks = session_tasks
    app = create_app(
        authentication,
        guard,
        identity,
        settings,
        correlation=lambda: "cor_" + entropy.new(),
        entry=EntryHTTPContext(installation, "standalone", clock, SystemClock(), store is not None),
        household_context=context,
        administration_context=administration,
        task_context=tasks,
        ui_bundle=load_bundle(Path(__file__).resolve().parents[1] / "ui"),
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
        public_origin=config.public_origin,
    )
    worker = points = points_worker = automations = None
    if store is not None:
        worker = recurrence_worker(store, installation)
        bind_lifespan(app, worker)
        points = PointsConsumer(store, installation, SystemClock())
        points_worker = MaintenanceWorker(points.tick, "points")
        bind_lifespan(app, points_worker)
        automations = automation_worker(store, installation)
        bind_lifespan(app, automations)
    return AuthenticationRuntime(
        app,
        identity,
        task_events=events,
        recurrence=worker,
        points=points,
        points_worker=points_worker,
        automation_worker=automations,
    )


def _run(argv: list[str] | None, begin_cleanup: Callable[[], None]) -> int:
    parser = argparse.ArgumentParser(
        description="Run Domus standalone; --data-directory manages persistent household data."
    )
    parser.add_argument("--ha-url", required=True)
    parser.add_argument("--public-origin", required=True)
    parser.add_argument("--instance-id")
    parser.add_argument("--channel", choices=("stable", "edge"), required=True)
    parser.add_argument("--development-http", action="store_true")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=8099)
    data = parser.add_mutually_exclusive_group()
    data.add_argument(
        "--database", type=Path, help="Owned SQLite file; parent directory must exist."
    )
    data.add_argument("--data-directory", type=Path, help="Existing private 0700 data directory.")
    args = parser.parse_args(argv)
    runtime = None
    try:
        if not 1 <= args.port <= 65535:
            raise InvalidInput("invalid_bind_port")
        if args.development_http and args.host not in ("127.0.0.1", "::1"):
            raise InvalidInput("development_requires_loopback")
        family_points_grant = FamilyPointsGrant.optional(
            os.environ.get(FAMILY_POINTS_MEMBER_ENV), os.environ.get(FAMILY_POINTS_DIGEST_ENV)
        )
        family_balance_grant = FamilyPointsGrant.optional(
            os.environ.get(FAMILY_BALANCE_MEMBER_ENV), os.environ.get(FAMILY_BALANCE_DIGEST_ENV)
        )
        if args.data_directory is not None:
            if args.instance_id is not None:
                raise InvalidInput("invalid_persistent_configuration")
            runtime = create_owned_runtime(
                args.ha_url,
                args.public_origin,
                args.channel,
                args.data_directory,
                development_http=args.development_http,
                ha_calendar_digest=os.environ.get(CALENDAR_DIGEST_ENV),
                ha_deadline_digest=os.environ.get(DEADLINE_DIGEST_ENV),
                ha_stock_digest=os.environ.get(STOCK_DIGEST_ENV),
                ha_shopping_digest=os.environ.get(SHOPPING_DIGEST_ENV),
                ha_tasks_digest=os.environ.get(TASKS_DIGEST_ENV),
                ha_family_points_grant=family_points_grant,
                ha_family_balance_grant=family_balance_grant,
                ha_attention_digest=os.environ.get(ATTENTION_DIGEST_ENV),
                ha_completion_history_digest=os.environ.get(HISTORY_DIGEST_ENV),
            )
        else:
            if not args.instance_id:
                raise InvalidInput("invalid_persistent_configuration")
            runtime = create_runtime(
                args.ha_url,
                args.public_origin,
                args.instance_id,
                args.channel,
                development_http=args.development_http,
                ha_calendar_digest=os.environ.get(CALENDAR_DIGEST_ENV),
                ha_deadline_digest=os.environ.get(DEADLINE_DIGEST_ENV),
                ha_stock_digest=os.environ.get(STOCK_DIGEST_ENV),
                ha_shopping_digest=os.environ.get(SHOPPING_DIGEST_ENV),
                ha_tasks_digest=os.environ.get(TASKS_DIGEST_ENV),
                ha_family_points_grant=family_points_grant,
                ha_family_balance_grant=family_balance_grant,
                ha_attention_digest=os.environ.get(ATTENTION_DIGEST_ENV),
                ha_completion_history_digest=os.environ.get(HISTORY_DIGEST_ENV),
                database=args.database,
            )
    except DomusError as error:
        print(f"Configuration rejected: {error.code}", file=sys.stderr)
        return 2
    else:
        uvicorn.run(
            runtime.app,
            host=args.host,
            port=args.port,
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
        return 0
    finally:
        begin_cleanup()
        if runtime is not None:
            revoked, unrevoked = runtime.close()
            logging.getLogger("domus.auth").info(
                "auth_runtime_stopped revoked=%d unconfirmed=%d", revoked, unrevoked
            )
            if unrevoked:
                logging.getLogger("domus.auth").warning("ha_grants_not_revoked: %d", unrevoked)


def main(argv: list[str] | None = None) -> int:
    with graceful_termination() as begin_cleanup:
        return _run(argv, begin_cleanup)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
