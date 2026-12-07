"""Require exact free-text units in the installed application on each CPU."""

import json
from pathlib import Path

import pytest
from test_app_image import docker
from test_app_image import image as image


@pytest.mark.parametrize("version", [20, 39])
def test_packaged_units_migrate_restart_restore_and_preserve_originals(image, version):
    fixture = Path(__file__).with_name("shopping_free_units_runtime.py")
    sql = Path(__file__).parents[1] / "fixtures/sqlite"
    result = docker(
        "run",
        "--rm",
        "--network",
        "none",
        "--user",
        "65532:65532",
        "--volume",
        f"{fixture}:/tmp/shopping_free_units_runtime.py:ro",
        "--volume",
        f"{sql}:/tmp/sqlite-fixtures:ro",
        "--entrypoint",
        "/app/.venv/bin/python",
        image,
        "/tmp/shopping_free_units_runtime.py",
        "/tmp/sqlite-fixtures",
        str(version),
        timeout=60,
    )
    assert result.returncode == 0, result.stdout + result.stderr
    assert json.loads(result.stdout) == {
        "source_schema": version,
        "current_schema": 42,
        "original_columns_and_literals_preserved": True,
        "late_migration_rollback": True,
        "exact_session_units": True,
        "unit_presence_fingerprint": True,
        "partial_receipt_and_cancellation": True,
        "no_inventory_effect": True,
        "fresh_process_original_recovery": True,
        "activated_historical_restore": True,
    }
