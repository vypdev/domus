"""Run list ownership and preservation of old facts inside each actual CPU image."""

import json
from pathlib import Path

import pytest
from test_app_image import docker
from test_app_image import image as image


@pytest.mark.parametrize("version", [20, 40])
def test_packaged_named_lists_preserve_legacy_facts_and_reopen(image, version):
    fixture = Path(__file__).with_name("named_shopping_lists_runtime.py")
    sql = Path(__file__).parents[1] / "fixtures/sqlite"
    run = docker(
        "run",
        "--rm",
        "--network",
        "none",
        "--user",
        "65532:65532",
        "--volume",
        f"{fixture}:/tmp/named_shopping_lists_runtime.py:ro",
        "--volume",
        f"{sql}:/tmp/sqlite-fixtures:ro",
        "--entrypoint",
        "/app/.venv/bin/python",
        image,
        "/tmp/named_shopping_lists_runtime.py",
        "/tmp/sqlite-fixtures",
        str(version),
        timeout=60,
    )
    assert run.returncode == 0, run.stdout + run.stderr
    result = json.loads(run.stdout)
    assert result["inputSchema"] == version
    assert result["outputSchema"] == 42
    assert result["oldReceipts"] > 0
    assert result["oldExtras"] == (10 if version == 40 else 0)
    assert result["aggregateAndExactOwnership"] is True
