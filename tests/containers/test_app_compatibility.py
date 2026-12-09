"""The actual previous image upgrades safely and cannot downgrade retained current state."""

import json
import os
import uuid

import pytest
from test_app_image import (
    _STORAGE_COMMAND,
    console,
    docker,
    packaged_fixture,
    ready,
    stopped,
    successful,
)
from test_app_image import data_volume as data_volume
from test_app_image import image as image
from test_app_image import restore_runtime as restore_runtime


@pytest.fixture
def previous_image(request):
    version = getattr(request, "param", "edge2")
    variable, revision, label = {
        "edge2": (
            "DOMUS_PREVIOUS_IMAGE",
            "d013cf2c8b932d0e00f5858053cbc0e663d5eee1",
            "0.0.0-edge.2",
        ),
        "edge3": (
            "DOMUS_UPGRADE_IMAGE",
            "faa1654a5c9cddb562bfcd4c02d4cebfeb78e9f5",
            "0.0.0-edge.3",
        ),
        "edge5": (
            "DOMUS_SCHEMA7_IMAGE",
            "271a3a07feb1535f0a5ec8b55abb3de9aac049a9",
            "0.0.0-edge.5",
        ),
        "schema8": (
            "DOMUS_SCHEMA8_IMAGE",
            "ed7cd14190d750846833cf1bb822988b628560da",
            "ci-schema8",
        ),
        "schema35": (
            "DOMUS_SCHEMA35_IMAGE",
            "259814f37495fddff03d47460a93735ca1db4e4d",
            "0.0.0-edge.70",
        ),
        "schema37": (
            "DOMUS_SCHEMA37_IMAGE",
            "aa5baf97b938a0450f07d6b13a49f2e696795ca3",
            "0.0.0-edge.95",
        ),
        "schema38": (
            "DOMUS_SCHEMA38_IMAGE",
            "2263646e179b493c7792b0e1e6378c9be3d7dfec",
            "0.0.0-edge.98",
        ),
        "schema39": (
            "DOMUS_SCHEMA39_IMAGE",
            "3c872e3b41dcfe1523d4845d38afa136b8cb2c51",
            "0.0.0-edge.110",
        ),
        "schema40": (
            "DOMUS_SCHEMA40_IMAGE",
            "b9f1a40379091393929ef80eaba28bb62188b4c4",
            "0.0.0-edge.112",
        ),
        "schema41": (
            "DOMUS_SCHEMA41_IMAGE",
            "e7db0cd7d6ec184aa4756eb50abc3e75d8de406d",
            "0.0.0-edge.118",
        ),
        "schema42": (
            "DOMUS_SCHEMA42_IMAGE",
            "48ae368e1499513ccdde43f4d1784cfeb9a5ad8a",
            "0.0.0-edge.130",
        ),
        "schema43": (
            "DOMUS_SCHEMA43_IMAGE",
            "e44685a173e30d3ea893e2a237c2c9ff7d9a4766",
            "0.0.0-edge.131",
        ),
        "schema36": (
            "DOMUS_SCHEMA36_IMAGE",
            "31553dda1f3782b916c16b13818154cdc66ec520",
            "0.0.0-edge.72",
        ),
    }[version]
    value = os.environ.get(variable)
    assert value, "Set " + variable + " to the reviewed immutable " + label + " image"
    result = docker("image", "inspect", value)
    assert result.returncode == 0, result.stderr
    labels = json.loads(result.stdout)[0]["Config"]["Labels"]
    assert labels["org.opencontainers.image.revision"] == revision
    assert labels["io.hass.version"] == label
    return value


def inventory(image, volume):
    return successful(
        docker(
            "run",
            "--rm",
            "--network",
            "none",
            "--user",
            "65532:65532",
            "--volume",
            volume + ":/data",
            "--entrypoint",
            "/app/.venv/bin/python",
            image,
            "-c",
            "import pathlib,hashlib,json; root=pathlib.Path('/data/domus'); "
            "print(json.dumps({str(p.relative_to(root)):hashlib.sha256(p.read_bytes()).hexdigest() "
            "for p in root.rglob('*') if p.is_file()}))",
        )
    )


def refuse_old_image(image, previous, volume):
    before = inventory(image, volume)
    refused = docker(
        "run",
        "--rm",
        "--network",
        "none",
        "--volume",
        volume + ":/data",
        "--env",
        "SUPERVISOR_TOKEN=fixture-supervisor-token",
        previous,
    )
    assert refused.returncode == 2, refused.stderr
    assert "fixture-supervisor-token" not in refused.stdout + refused.stderr
    assert inventory(image, volume) == before


def protected_compatible_pair(previous_image, volume, schema, *, capture):
    """Keep the old application paired with its cold private data, not a downgraded database."""
    path = "/data/snapshots/protected-schema" + str(schema)
    if capture:
        result = docker(
            "run",
            "--rm",
            "--network",
            "none",
            "--user",
            "65532:65532",
            "--volume",
            volume + ":/data",
            "--entrypoint",
            "/app/.venv/bin/python",
            previous_image,
            "-c",
            "import shutil; shutil.copytree('/data/domus', " + repr(path) + ")",
        )
        assert result.returncode == 0, result.stderr
        return
    name = "domus-schema" + str(schema) + "-protected-" + uuid.uuid4().hex
    try:
        started = docker(
            "run",
            "--detach",
            "--init",
            "--network",
            "none",
            "--name",
            name,
            "--user",
            "65532:65532",
            "--volume",
            volume + ":/data",
            "--env",
            "SUPERVISOR_TOKEN=fixture-supervisor-token",
            "--entrypoint",
            "/app/.venv/bin/domus-ingress",
            previous_image,
            "--channel",
            "edge",
            "--data-directory",
            path,
            "--public-origin",
            "http://homeassistant.local:8123",
        )
        assert started.returncode == 0, started.stderr
        ready(name)
        recovered = docker(
            "exec",
            "--user",
            "65532:65532",
            name,
            "/app/.venv/bin/python",
            "-c",
            _STORAGE_COMMAND.replace("/data/domus", path),
            "1",
        )
        assert recovered.returncode == 0, recovered.stderr
        stopped(name)
    finally:
        removed = docker("rm", "--force", name)
        assert removed.returncode == 0 or "No such container" in removed.stderr, removed.stderr


@pytest.mark.parametrize("restore_runtime", ["native", "standalone"], indirect=True)
@pytest.mark.parametrize(
    "previous_image",
    [
        "edge2",
        "edge3",
        "edge5",
        "schema8",
        "schema36",
        "schema37",
        "schema38",
        "schema39",
        "schema40",
        "schema41",
        "schema42",
        "schema43",
    ],
    indirect=True,
)
def test_actual_older_image_refuses_selected_generation_without_changing_any_file(
    image, previous_image, restore_runtime
):
    name, volume, _, identifier, mode = restore_runtime
    successful(
        console(
            image,
            volume,
            "--data-directory",
            "/data/domus",
            "restore",
            "activate",
            "/data/snapshots/prepared",
        )
    )
    refuse_old_image(image, previous_image, volume)
    assert docker("start", name).returncode == 0
    ready(name, standalone=mode == "standalone")
    assert (
        successful(packaged_fixture(image, volume, "active", "suppressed"))["generation_id"]
        == identifier
    )
    stopped(name)


@pytest.mark.parametrize(
    "previous_image,old_schema",
    [
        ("edge2", 3),
        ("edge3", 4),
        ("edge5", 7),
        ("schema8", 8),
        ("schema35", 35),
        ("schema36", 36),
        ("schema37", 37),
        ("schema38", 38),
        ("schema39", 39),
        ("schema40", 40),
        ("schema41", 41),
        ("schema42", 42),
        ("schema43", 43),
    ],
    indirect=["previous_image"],
)
def test_real_older_image_upgrades_replays_and_restores_its_pre_upgrade_snapshot(
    image, previous_image, data_volume, old_schema, expected_schema=44
):
    old = "domus-upgrade-old-" + uuid.uuid4().hex
    new = "domus-upgrade-new-" + uuid.uuid4().hex
    try:
        result = docker(
            "run",
            "--detach",
            "--init",
            "--network",
            "none",
            "--name",
            old,
            "--volume",
            data_volume + ":/data",
            "--env",
            "SUPERVISOR_TOKEN=fixture-supervisor-token",
            previous_image,
        )
        assert result.returncode == 0, result.stderr
        ready(old)
        seeded = docker(
            "exec",
            "--user",
            "65532:65532",
            old,
            "/app/.venv/bin/python",
            "-c",
            _STORAGE_COMMAND,
            "0",
        )
        assert seeded.returncode == 0, seeded.stderr
        result = docker(
            "exec",
            old,
            "/app/.venv/bin/python",
            "-c",
            "import os; os.mkdir('/data/snapshots',0o700); os.chown('/data/snapshots',65532,65532)",
        )
        assert result.returncode == 0, result.stderr
        checkpoint = successful(
            console(
                previous_image,
                data_volume,
                "--data-directory",
                "/data/domus",
                "snapshot",
                "create",
                "/data/snapshots/previous",
            )
        )
        assert checkpoint["snapshot"]["schema_version"] == old_schema
        instance_id = checkpoint["snapshot"]["instance_id"]
        stopped(old)
        if old_schema >= 35:
            protected_compatible_pair(previous_image, data_volume, old_schema, capture=True)
        result = docker(
            "run",
            "--detach",
            "--init",
            "--network",
            "none",
            "--name",
            new,
            "--volume",
            data_volume + ":/data",
            "--env",
            "SUPERVISOR_TOKEN=fixture-supervisor-token",
            image,
        )
        assert result.returncode == 0, result.stderr
        # Replaying legacy migrations under emulation can outlast a normal startup.
        ready(new, startup_timeout=60)
        replay = docker(
            "exec",
            "--user",
            "65532:65532",
            new,
            "/app/.venv/bin/python",
            "-c",
            _STORAGE_COMMAND,
            "1",
        )
        assert replay.returncode == 0, replay.stderr
        current = successful(
            console(
                image,
                data_volume,
                "--data-directory",
                "/data/domus",
                "snapshot",
                "create",
                "/data/snapshots/current",
            )
        )
        assert current["snapshot"]["schema_version"] == expected_schema
        assert current["snapshot"]["instance_id"] == instance_id
        inspected = successful(
            console(
                image,
                data_volume,
                "--instance-id",
                instance_id,
                "snapshot",
                "inspect",
                "/data/snapshots/previous",
            )
        )
        assert inspected["snapshot"] == checkpoint["snapshot"]
        stopped(new)
        # Even without generation selection, the older image must refuse the future schema.
        refuse_old_image(image, previous_image, data_volume)
        if old_schema >= 35:
            protected_compatible_pair(previous_image, data_volume, old_schema, capture=False)
        successful(
            console(
                image,
                data_volume,
                "--data-directory",
                "/data/domus",
                "restore",
                "prepare",
                "/data/snapshots/previous",
                "/data/snapshots/prepared-previous",
            )
        )
        active = successful(
            console(
                image,
                data_volume,
                "--data-directory",
                "/data/domus",
                "restore",
                "activate",
                "/data/snapshots/prepared-previous",
            )
        )
        assert active["state"] == "active"
        assert docker("start", new).returncode == 0
        ready(new, startup_timeout=60)
        replay = docker(
            "exec",
            "--user",
            "65532:65532",
            new,
            "/app/.venv/bin/python",
            "-c",
            _STORAGE_COMMAND,
            "1",
        )
        assert replay.returncode == 0, replay.stderr
        final = successful(
            console(
                image,
                data_volume,
                "--data-directory",
                "/data/domus",
                "restore",
                "status",
                active["selected_generation"],
            )
        )
        assert final["state"] == "active"
        stopped(new)
    finally:
        for name in (old, new):
            result = docker("rm", "--force", name)
            assert result.returncode == 0 or "No such container" in result.stderr, result.stderr
