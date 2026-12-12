"""Verify deployed attention transitions using the pinned Supervisor image and real Core."""

import json
import subprocess
import time
import uuid
from pathlib import Path

import pytest
from test_app_image import (
    _CORE_IMAGE,
    _calendar_checked,
    _ready_standalone_calendar,
    _supervisor_candidate,
    docker,
    ready,
)
from test_edge_preview_image import edge_artifact as edge_artifact
from test_edge_preview_image import edge_preview as edge_preview

ROOT = Path(__file__).resolve().parents[2]


def _wait_for_core(name, coordination, stage):
    deadline = time.monotonic() + 55
    while time.monotonic() < deadline:
        if (coordination / f"{stage}.checked").is_file():
            return
        probe = docker("inspect", "--format", "{{.State.Running}}", name)
        if probe.stdout.strip() != "true":
            break
        time.sleep(0.2)
    logs = docker("logs", "--tail", "30", name)
    pytest.fail(f"Core did not pass {stage}: {logs.stdout}{logs.stderr}")


@pytest.mark.parametrize("mode", ["native", "standalone"])
def test_attention_lifecycle_in_the_exact_edge_image(edge_preview, tmp_path, mode):
    host = "local-domus-edge" if mode == "native" else "edge.domus.fixture"
    url = f"http://{host}:8100" if mode == "native" else f"https://{host}:8443"
    certificate = tmp_path / "cert.pem"
    subprocess.run(
        [
            "openssl",
            "req",
            "-x509",
            "-newkey",
            "rsa:2048",
            "-nodes",
            "-days",
            "2",
            "-subj",
            "/CN=edge.domus.fixture",
            "-addext",
            "subjectAltName=DNS:edge.domus.fixture",
            "-keyout",
            str(tmp_path / "key.pem"),
            "-out",
            str(certificate),
        ],
        capture_output=True,
        check=True,
        timeout=15,
    )
    config = tmp_path / "supervisor.json"
    _supervisor_candidate("edge", config)
    coordination = tmp_path / "core-coordination"
    coordination.mkdir()
    fixture = Path(__file__).with_name("calendar_runtime.py")
    network = "domus-attention-" + uuid.uuid4().hex
    app, core = f"{network}-app", f"{network}-core"

    def wait_for_app():
        if mode == "native":
            ready(app)
        else:
            _ready_standalone_calendar(app, host)

    _calendar_checked(docker("network", "create", "--internal", network))
    try:
        _calendar_checked(
            docker(
                "run",
                "-d",
                "--name",
                app,
                "--network",
                network,
                "--network-alias",
                host,
                "--volume",
                f"{tmp_path}:/tls:ro",
                "--volume",
                f"{fixture}:/calendar_runtime.py:ro",
                "--entrypoint",
                "/app/.venv/bin/python",
                edge_preview,
                "/calendar_runtime.py",
                mode,
                "edge",
                host,
                f"/tls/{config.name}",
            )
        )
        wait_for_app()
        instance = json.loads(
            _calendar_checked(
                docker(
                    "exec",
                    "--user",
                    "65532:65532",
                    app,
                    "cat",
                    "/data/domus/installation.json",
                )
            )
        )["instance_id"]
        _calendar_checked(
            docker(
                "run",
                "-d",
                "--name",
                core,
                "--network",
                network,
                "--volume",
                f"{ROOT / 'custom_components'}:/config/custom_components:ro",
                "--volume",
                f"{ROOT / 'tests/ha/calendar_smoke.py'}:/calendar_smoke.py:ro",
                "--volume",
                f"{coordination}:/coord",
                "--volume",
                f"{certificate}:/ca.pem:ro",
                "--env",
                "SSL_CERT_FILE=/ca.pem",
                "--env",
                "REQUESTS_CA_BUNDLE=/ca.pem",
                "--entrypoint",
                "python",
                _CORE_IMAGE,
                "/calendar_smoke.py",
                "attention-lifecycle",
                url,
                instance,
            )
        )
        _wait_for_core(core, coordination, "both")
        for stage in ("close", "restock", "overdue"):
            _calendar_checked(
                docker(
                    "exec",
                    "--user",
                    "65532:65532",
                    app,
                    "/app/.venv/bin/python",
                    "/calendar_runtime.py",
                    "attention",
                    stage,
                )
            )
            (coordination / f"{stage}.ready").touch()
            _wait_for_core(core, coordination, stage)
        _calendar_checked(docker("stop", app))
        (coordination / "stopped.ready").touch()
        _wait_for_core(core, coordination, "stopped")
        (tmp_path / "rotate-attention").touch()
        _calendar_checked(docker("start", app))
        wait_for_app()
        (coordination / "rotated.ready").touch()
        _wait_for_core(core, coordination, "rotated")
        assert _calendar_checked(docker("wait", core)).strip() == "0"
    finally:
        docker("rm", "--force", "--volumes", core, app)
        _calendar_checked(docker("network", "rm", network))
