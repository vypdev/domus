"""Provision only the packaged app's private child, drop privilege, then exec Ingress."""

import argparse
import os
import stat
import sys
from pathlib import Path
from typing import cast

from domus.domain.errors import DomusError, InvalidInput
from domus.domain.storage import JsonDocument, JsonObject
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
from domus.entrypoints.ha_projection_http import validate_digest
from domus.entrypoints.ha_shopping_http import SHOPPING_DIGEST_ENV
from domus.entrypoints.ha_stock_http import STOCK_DIGEST_ENV
from domus.entrypoints.ha_tasks_http import TASKS_DIGEST_ENV
from domus.infrastructure.ha_config import PublicOrigins
from domus.infrastructure.ha_http import _secret

_DATA_ROOT = Path("/data")
_ROOT_UID = 0
_RUNTIME_UID = _RUNTIME_GID = 65532
_ENTRYPOINT = "/app/.venv/bin/domus-ingress"
_DIRECTORY_FLAGS = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW | os.O_CLOEXEC


def _family_grant(options: JsonObject, prefix: str) -> FamilyPointsGrant | None:
    member_key, digest_key = f"{prefix}_member", f"{prefix}_digest"
    if member_key not in options and digest_key not in options:
        return None
    member_id, digest = options.get(member_key), options.get(digest_key)
    if not isinstance(member_id, str) or not isinstance(digest, str):
        raise InvalidInput(f"invalid_{prefix}_options")
    return FamilyPointsGrant(member_id, digest)


def _options(
    directory: int,
) -> tuple[
    tuple[str, ...],
    str | None,
    str | None,
    str | None,
    str | None,
    str | None,
    FamilyPointsGrant | None,
    FamilyPointsGrant | None,
    str | None,
    str | None,
]:
    descriptor = os.open(
        "options.json",
        os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK | os.O_CLOEXEC,
        dir_fd=directory,
    )
    try:
        info = os.fstat(descriptor)
        if (
            not stat.S_ISREG(info.st_mode)
            or info.st_nlink != 1
            or info.st_uid != _ROOT_UID
            or stat.S_IMODE(info.st_mode) & 0o022
        ):
            raise InvalidInput("unsafe_app_options")
        content = os.read(descriptor, 16_385)
    finally:
        os.close(descriptor)
    if len(content) > 16_384:
        raise InvalidInput("invalid_app_options")
    value = JsonDocument(content.decode("utf-8")).decode()
    if (
        set(value)
        - {
            "public_origins",
            "ha_calendar_digest",
            "ha_deadline_digest",
            "ha_stock_digest",
            "ha_shopping_digest",
            "ha_tasks_digest",
            "ha_family_points_member",
            "ha_family_points_digest",
            "ha_family_balance_member",
            "ha_family_balance_digest",
            "ha_attention_digest",
            "ha_completion_history_digest",
        }
        or type(value.get("public_origins")) is not list
    ):
        raise InvalidInput("invalid_app_options")
    calendar_digest = (
        validate_digest(cast(str, value["ha_calendar_digest"]), "invalid_ha_calendar_digest")
        if "ha_calendar_digest" in value
        else None
    )
    deadline_digest = (
        validate_digest(cast(str, value["ha_deadline_digest"]), "invalid_ha_deadline_digest")
        if "ha_deadline_digest" in value
        else None
    )
    stock_digest = (
        validate_digest(cast(str, value["ha_stock_digest"]), "invalid_ha_stock_digest")
        if "ha_stock_digest" in value
        else None
    )
    shopping_digest = (
        validate_digest(cast(str, value["ha_shopping_digest"]), "invalid_ha_shopping_digest")
        if "ha_shopping_digest" in value
        else None
    )
    tasks_digest = (
        validate_digest(cast(str, value["ha_tasks_digest"]), "invalid_ha_tasks_digest")
        if "ha_tasks_digest" in value
        else None
    )
    attention_digest = (
        validate_digest(cast(str, value["ha_attention_digest"]), "invalid_ha_attention_digest")
        if "ha_attention_digest" in value
        else None
    )
    history_digest = (
        validate_digest(
            cast(str, value["ha_completion_history_digest"]), "invalid_ha_completion_history_digest"
        )
        if "ha_completion_history_digest" in value
        else None
    )
    origins = PublicOrigins(tuple(cast(list[str], value["public_origins"]))).values
    return (
        origins,
        calendar_digest,
        deadline_digest,
        stock_digest,
        shopping_digest,
        tasks_digest,
        _family_grant(value, "ha_family_points"),
        _family_grant(value, "ha_family_balance"),
        attention_digest,
        history_digest,
    )


def _provision(directory: int) -> None:
    created = False
    try:
        os.mkdir("domus", mode=0o700, dir_fd=directory)
        created = True
    except FileExistsError:
        pass
    descriptor = os.open("domus", _DIRECTORY_FLAGS, dir_fd=directory)
    try:
        if created:
            os.fchown(descriptor, _RUNTIME_UID, _RUNTIME_GID)
            os.fsync(descriptor)
            os.fsync(directory)
        info = os.fstat(descriptor)
        if (
            info.st_uid != _RUNTIME_UID
            or info.st_gid != _RUNTIME_GID
            or stat.S_IMODE(info.st_mode) != 0o700
        ):
            raise InvalidInput("unsafe_app_data")
    finally:
        os.close(descriptor)


def _drop_privileges() -> None:
    os.setgroups([])
    os.setgid(_RUNTIME_GID)
    os.setuid(_RUNTIME_UID)
    if (os.getuid(), os.geteuid(), os.getgid(), os.getegid()) != (
        _RUNTIME_UID,
        _RUNTIME_UID,
        _RUNTIME_GID,
        _RUNTIME_GID,
    ) or os.getgroups():
        raise InvalidInput("runtime_identity_failure")


def _run(channel: str) -> None:
    if (os.getuid(), os.geteuid()) != (_ROOT_UID, _ROOT_UID):
        raise InvalidInput("packaged_app_required")
    token = os.environ.get("SUPERVISOR_TOKEN", "")
    _secret(token)
    os.umask(0o077)
    directory = os.open(_DATA_ROOT, _DIRECTORY_FLAGS)
    try:
        info = os.fstat(directory)
        if info.st_uid != _ROOT_UID or stat.S_IMODE(info.st_mode) & 0o022:
            raise InvalidInput("unsafe_app_data_parent")
        (
            origins,
            calendar_digest,
            deadline_digest,
            stock_digest,
            shopping_digest,
            tasks_digest,
            family_points_grant,
            family_balance_grant,
            attention_digest,
            history_digest,
        ) = _options(directory)
        _provision(directory)
    finally:
        os.close(directory)
    _drop_privileges()
    arguments = [_ENTRYPOINT, "--channel", channel, "--data-directory", str(_DATA_ROOT / "domus")]
    for origin in origins:
        arguments.extend(("--public-origin", origin))
    family_environment = {}
    for grant, member_var, digest_var in (
        (family_points_grant, FAMILY_POINTS_MEMBER_ENV, FAMILY_POINTS_DIGEST_ENV),
        (family_balance_grant, FAMILY_BALANCE_MEMBER_ENV, FAMILY_BALANCE_DIGEST_ENV),
    ):
        if grant is not None:
            family_environment[member_var] = grant.member_id
            family_environment[digest_var] = grant.digest
    os.execve(
        _ENTRYPOINT,
        arguments,
        {
            "PATH": "/app/.venv/bin:/usr/local/bin:/usr/bin:/bin",
            "PYTHONUNBUFFERED": "1",
            "PYTHONDONTWRITEBYTECODE": "1",
            "LANG": "C.UTF-8",
            "SUPERVISOR_TOKEN": token,
            **({CALENDAR_DIGEST_ENV: calendar_digest} if calendar_digest is not None else {}),
            **({DEADLINE_DIGEST_ENV: deadline_digest} if deadline_digest is not None else {}),
            **({STOCK_DIGEST_ENV: stock_digest} if stock_digest is not None else {}),
            **({SHOPPING_DIGEST_ENV: shopping_digest} if shopping_digest is not None else {}),
            **({TASKS_DIGEST_ENV: tasks_digest} if tasks_digest is not None else {}),
            **({ATTENTION_DIGEST_ENV: attention_digest} if attention_digest is not None else {}),
            **({HISTORY_DIGEST_ENV: history_digest} if history_digest is not None else {}),
            **family_environment,
        },
    )


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Start the packaged Domus Home Assistant app.")
    parser.add_argument("--channel", required=True, choices=("stable", "edge"))
    args = parser.parse_args(argv)
    try:
        _run(args.channel)
    except DomusError, OSError, UnicodeError:
        print(
            "Domus could not start. Review public_origins, projection digests "
            "and private data ownership. "
            "Existing household records are retained.",
            file=sys.stderr,
        )
        return 2
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
