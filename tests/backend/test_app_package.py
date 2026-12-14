"""App manifest and build contract prevent new exposure or mutable runtime sources."""

import hashlib
import json
import re
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parents[2]


def test_repository_and_edge_manifest_offer_native_ha_entry_without_user_credentials() -> None:
    repository = yaml.safe_load((ROOT / "repository.yaml").read_text())
    manifest = yaml.safe_load((ROOT / "addon-edge/config.yaml").read_text())
    assert repository["url"] == "https://github.com/vypdev/domus"
    assert manifest["slug"] == "domus_edge" and manifest["stage"] == "experimental"
    assert manifest["boot"] == "manual" and manifest["version"] == "0.0.0-edge.143"
    assert manifest["ingress"] is True and manifest["ingress_port"] == 8099
    assert manifest["panel_admin"] is False and manifest["homeassistant_api"] is True
    assert manifest["options"] == {"public_origins": []}
    assert manifest["schema"] == {
        "public_origins": ["url"],
        "ha_calendar_digest": "str?",
        "ha_completion_history_digest": "str?",
        "ha_deadline_digest": "str?",
        "ha_stock_digest": "str?",
        "ha_attention_digest": "str?",
        "ha_shopping_digest": "str?",
        "ha_tasks_digest": "str?",
        "ha_family_points_member": "str?",
        "ha_family_points_digest": "str?",
        "ha_family_balance_member": "str?",
        "ha_family_balance_digest": "str?",
    }
    assert manifest["breaking_versions"] == [
        "0.0.0-edge.2",
        "0.0.0-edge.3",
        "0.0.0-edge.4",
        "0.0.0-edge.6",
        "0.0.0-edge.10",
        "0.0.0-edge.13",
        "0.0.0-edge.33",
        "0.0.0-edge.38",
        "0.0.0-edge.42",
        "0.0.0-edge.52",
        "0.0.0-edge.72",
        "0.0.0-edge.73",
        "0.0.0-edge.96",
        "0.0.0-edge.99",
        "0.0.0-edge.111",
        "0.0.0-edge.113",
    ]
    assert set(manifest["arch"]) == {"amd64", "aarch64"}


def test_manifest_has_no_published_port_or_unneeded_host_privileges() -> None:
    manifest = yaml.safe_load((ROOT / "addon-edge/config.yaml").read_text())
    assert manifest["ports"] == {}
    for key in ("hassio_api", "auth_api", "host_network", "host_pid", "host_dbus", "full_access"):
        assert not manifest.get(key, False), key
    for key in ("privileged", "devices", "map", "docker_api", "image"):
        assert key not in manifest, key
    assert manifest["init"] is True and manifest["timeout"] >= 20


def test_build_pins_source_checksum_bases_lock_and_nonroot_native_entrypoint() -> None:
    source = (ROOT / "addon-edge/Dockerfile").read_text()
    bases = re.findall(r"^FROM (\S+)", source, re.MULTILINE)
    assert len(bases) == 5 and bases[3] == "source"
    assert all(re.search(r"@sha256:[a-f0-9]{64}$", b) for b in bases if b != "source")
    assert " AS source" in source.split("FROM source AS builder")[0]
    assert (
        "node:24.20.0-bookworm-slim@sha256:"
        "ba849c60be29959425b8734d57b8b4b7d56f98edd9504c9af091d5281095a71e AS frontend"
    ) in source
    commits = re.findall(r"^ARG DOMUS_SOURCE_COMMIT=(\w+)$", source, re.MULTILINE)
    assert len(commits) == 2 and len(set(commits)) == 1
    assert re.fullmatch(r"[a-f0-9]{40}", commits[0])
    assert commits[0] == "45468c0d156a9a19356022999a285d68174f0746"
    assert (
        "DOMUS_SOURCE_SHA256=1a355e620556d202d13bd9589cc0831c655f71b1f3d0d162fa494af66a9d3900"
        in source
    )
    assert "ARG BUILD_VERSION=0.0.0-edge.143" in source
    candidate = json.loads((ROOT / "addon-edge/artifact.json").read_text())
    assert candidate["sourceCommit"] == commits[0]
    assert candidate["version"] == "0.0.0-edge.143"
    assert "DOMUS_SOURCE_SHA256=" + candidate["sourceArchiveSHA256"] in source
    assert re.search(r"^ARG DOMUS_SOURCE_SHA256=[a-f0-9]{64}$", source, re.MULTILINE)
    assert "sha256sum --check" in source
    assert "https://codeload.github.com/vypdev/domus/tar.gz/${DOMUS_SOURCE_COMMIT}" in source
    assert "uv sync --frozen --no-dev --package domus-server --no-editable" in source
    assert "USER 0:0" in source and "UV_PYTHON_DOWNLOADS=never" in source
    assert 'ENTRYPOINT ["/app/.venv/bin/domus-ha-app", "--channel", "edge"]' in source
    assert "EXPOSE" not in source and "SUPERVISOR_TOKEN" not in source
    assert "pnpm@10.34.0" in source and "pnpm install --frozen-lockfile" in source
    assert "pnpm build:frontend" in source
    assert source.index(
        "COPY --from=frontend /app/backend/src/domus/ui /app/backend/src/domus/ui"
    ) < source.index("RUN uv sync")
    final = source.rsplit("FROM ", 1)[1]
    assert "node" not in final and "pnpm" not in final and "npm" not in final
    assert "COPY --from=builder /app/.venv /app/.venv" in final


def test_legacy_builder_preserves_the_actual_published_edge_three_recipe() -> None:
    data = (ROOT / "tests/fixtures/edge3-app/Dockerfile").read_bytes()
    assert hashlib.sha256(data).hexdigest() == (
        "0b7c878e9af9bfa36e72fd9de3fe97c115e088cbe55a9680106701352d4afac8"
    )
    assert b"ARG BUILD_VERSION=0.0.0-edge.3" in data
    assert b"ARG DOMUS_SOURCE_COMMIT=faa1654a5c9cddb562bfcd4c02d4cebfeb78e9f5" in data


def test_native_options_explain_the_one_time_origin_configuration_without_a_new_login() -> None:
    text = yaml.safe_load((ROOT / "addon-edge/translations/en.yaml").read_text())
    field = text["configuration"]["public_origins"]
    assert field["name"] == "Home Assistant browser origins"
    assert "one to four" in field["description"] and "existing HA sign-in" in field["description"]
    for language in ("en", "es"):
        labels = yaml.safe_load((ROOT / f"addon-edge/translations/{language}.yaml").read_text())
        fields = labels["configuration"]
        projections = [
            fields[f"ha_{purpose}_digest"]
            for purpose in (
                "calendar",
                "deadline",
                "stock",
                "shopping",
                "tasks",
                "completion_history",
            )
        ]
        assert len({field["name"] for field in projections}) == 6
        assert all("SHA-256" in field["description"] for field in projections)


def test_edge_five_compatibility_recipe_is_frozen_and_not_a_discoverable_second_app() -> None:
    folder = ROOT / "tests/fixtures/edge5-app"
    recipe = (folder / "Dockerfile").read_bytes()
    assert (
        hashlib.sha256(recipe).hexdigest()
        == "aea2d7bc4d135e49827508f011bc1fadbd5f0d3f93b47538e07ed56652b5e28d"
    )
    old = json.loads((ROOT / "docs/evidence/household-entry-interface.json").read_text())[
        "imageCandidate"
    ]
    assert old["version"] == "0.0.0-edge.5"
    assert ("ARG DOMUS_SOURCE_COMMIT=" + old["sourceCommit"]).encode() in recipe
    assert ("ARG DOMUS_SOURCE_SHA256=" + old["sourceSHA256"]).encode() in recipe
    assert b"ARG BUILD_VERSION=0.0.0-edge.5" in recipe
    assert not any(
        (folder / name).exists() for name in ["config.yaml", "config.yml", "config.json"]
    )


def test_edge_artifact_declares_exact_reviewed_runtime_without_rebinding_historical_evidence() -> (
    None
):
    artifact = json.loads((ROOT / "addon-edge/artifact.json").read_text())
    assert set(artifact) == {
        "schemaVersion",
        "version",
        "sourceCommit",
        "sourceArchiveSHA256",
        "storageSchema",
        "wheelSHA256",
        "pythonFiles",
        "uiFiles",
    }
    assert artifact["schemaVersion"] == 1 and artifact["version"] == "0.0.0-edge.143"
    assert artifact["sourceCommit"] == "45468c0d156a9a19356022999a285d68174f0746"
    assert artifact["storageSchema"] == 44
    for field in ["sourceArchiveSHA256", "wheelSHA256"]:
        assert re.fullmatch("[a-f0-9]{64}", artifact[field])
    assert len(artifact["pythonFiles"]) == 268 and len(artifact["uiFiles"]) == 4
    current_ui = artifact["uiFiles"]
    edge130 = ROOT / "docs/evidence/ha-ui-next6-qualification.json"
    assert json.loads(edge130.read_text())["candidate"]["compiledUI"] != current_ui
    historical_ui = json.loads(
        (ROOT / "docs/evidence/shopping-workspace-navigation.json").read_text()
    )["currentPackage"]["actualProductFiles"]
    assert (
        historical_ui
        == json.loads((ROOT / "docs/evidence/task-navigation-integration.json").read_text())[
            "actualProductFiles"
        ]
    )
    assert historical_ui != current_ui
    for name, digest in artifact["pythonFiles"].items():
        assert re.fullmatch(r"domus/(?:[A-Za-z0-9_]+/)*[A-Za-z0-9_]+\.py", name)
        assert re.fullmatch("[a-f0-9]{64}", digest)
    assert {"index.html", ".vite/manifest.json"} <= set(artifact["uiFiles"])
    for name, digest in artifact["uiFiles"].items():
        assert not Path(name).is_absolute() and ".." not in Path(name).parts
        assert re.fullmatch("[a-f0-9]{64}", digest)


def test_supervisor_backup_requires_the_app_to_stop_before_copying_private_storage() -> None:
    manifest = yaml.safe_load((ROOT / "addon-edge/config.yaml").read_text())
    assert manifest["backup"] == "cold"
    assert not {"backup_pre", "backup_post", "backup_exclude"} & manifest.keys()


def test_previous_schema35_image_recipe_remains_the_exact_qualified_edge70() -> None:
    folder = ROOT / "tests/fixtures/schema35-app"
    recipe = (folder / "Dockerfile").read_bytes()
    assert hashlib.sha256(recipe).hexdigest() == (
        "fed4262401660baebd15be0711c3ff73089b1125022f264aaa0e7fb0fcf776ef"
    )
    assert b"ARG BUILD_VERSION=0.0.0-edge.70" in recipe
    assert b"ARG DOMUS_SOURCE_COMMIT=259814f37495fddff03d47460a93735ca1db4e4d" in recipe
    assert not any(
        (folder / name).exists() for name in ["config.yaml", "config.yml", "config.json"]
    )


def test_previous_schema36_image_recipe_remains_the_exact_qualified_edge72() -> None:
    folder = ROOT / "tests/fixtures/schema36-app"
    recipe = (folder / "Dockerfile").read_bytes()
    assert (
        hashlib.sha256(recipe).hexdigest()
        == "70385e666924138c1a5608398e4d73b4c10f64b7e56c28da610e2ae7bd2c5bf3"
    )
    assert b"ARG BUILD_VERSION=0.0.0-edge.72" in recipe
    assert b"ARG DOMUS_SOURCE_COMMIT=31553dda1f3782b916c16b13818154cdc66ec520" in recipe
    assert not any(
        (folder / name).exists() for name in ["config.yaml", "config.yml", "config.json"]
    )
