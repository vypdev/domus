"""C04/C05/C09/C12: real previous data and metadata recovery in each CPU image."""

import json
from pathlib import Path

import pytest
from test_app_image import docker
from test_app_image import image as image


@pytest.mark.parametrize("version", [20, 30, 37, 38])
def test_packaged_metadata_migrates_preserves_literals_restarts_and_restores(image, version):
    fixture = Path(__file__).with_name("product_metadata_runtime.py")
    sql = Path(__file__).parents[1] / "fixtures/sqlite"
    result = docker(
        "run",
        "--rm",
        "--network",
        "none",
        "--user",
        "65532:65532",
        "--volume",
        f"{fixture}:/tmp/product_metadata_runtime.py:ro",
        "--volume",
        f"{sql}:/tmp/sqlite-fixtures:ro",
        "--entrypoint",
        "/app/.venv/bin/python",
        image,
        "/tmp/product_metadata_runtime.py",
        "/tmp/sqlite-fixtures",
        str(version),
        timeout=60,
    )
    assert result.returncode == 0, result.stdout + result.stderr
    assert json.loads(result.stdout) == {
        "source_schema": version,
        "current_schema": 40,
        "original_columns_preserved": True,
        "migration_rollback": True,
        "literal_metadata": True,
        "field_presence_replay": True,
        "atomic_write_rollback": True,
        "no_stock_or_demand_effect": True,
        "fresh_process_replay": True,
        "snapshot_restoration": True,
        "historical_restore_did_not_reenact": True,
    }
