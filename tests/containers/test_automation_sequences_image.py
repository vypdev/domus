"""Exercise the sequence runtime installed in each actual image architecture."""

import json
from pathlib import Path

import pytest
from test_app_image import docker
from test_app_image import image as image


@pytest.mark.parametrize("mode", ["native", "standalone"])
@pytest.mark.parametrize("trigger", ["manual", "approval"])
def test_packaged_sequence_keeps_deadline_and_settled_tasks_on_restart(image, mode, trigger):
    fixtures = Path(__file__).parent
    result = docker(
        "run",
        "--rm",
        "--network",
        "none",
        "--user",
        "65532:65532",
        "--volume",
        f"{fixtures / 'automation_sequences_runtime.py'}:/tmp/automation_sequences_runtime.py:ro",
        "--volume",
        f"{fixtures / 'daily_runtime.py'}:/tmp/daily_runtime.py:ro",
        "--entrypoint",
        "/app/.venv/bin/python",
        image,
        "/tmp/automation_sequences_runtime.py",
        mode,
        trigger,
        timeout=60,
    )
    assert result.returncode == 0, result.stdout + result.stderr
    assert json.loads(result.stdout) == {
        "completed_steps": 3,
        "task_effects": 2,
        "worker_joined": True,
        "deadline_retained": True,
        "reopened_approval_skipped": trigger == "approval",
    }
