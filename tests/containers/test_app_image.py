"""Exercise the actual reviewed image without connecting to a real HA installation."""

import json
import os
import platform
import subprocess
import time
import uuid
from pathlib import Path
from shutil import copyfile

import coverage
import pytest
import yaml


def docker(*arguments: str, timeout: int = 45) -> subprocess.CompletedProcess[str]:
    owner = os.environ.get("DOMUS_CI_RESOURCE_OWNER")
    if owner:
        label = ("--label", f"domus.ci.resource-owner={owner}")
        if arguments[:1] == ("run",):
            arguments = (*arguments[:1], *label, *arguments[1:])
        elif arguments[:2] in (("network", "create"), ("volume", "create")):
            arguments = (*arguments[:2], *label, *arguments[2:])
    return subprocess.run(
        ["docker", *arguments], capture_output=True, text=True, timeout=timeout, check=False
    )


@pytest.fixture
def image() -> str:
    value = os.environ.get("DOMUS_TEST_IMAGE")
    assert value, "Set DOMUS_TEST_IMAGE to the freshly built app image"
    return value


def test_image_pins_the_private_launcher_and_installs_a_nonroot_readable_runtime(
    image: str,
) -> None:
    result = docker("image", "inspect", image)
    assert result.returncode == 0, result.stderr
    config = json.loads(result.stdout)[0]["Config"]
    assert config["User"] == "0:0"
    assert config["Entrypoint"] == ["/app/.venv/bin/domus-ha-app", "--channel", "edge"]
    assert config["Labels"]["io.hass.type"] == "app"
    expected = os.environ.get("DOMUS_TEST_SOURCE_COMMIT")
    assert expected, "Set DOMUS_TEST_SOURCE_COMMIT to the exact checked-out CI revision"
    assert config["Labels"]["org.opencontainers.image.revision"] == expected
    assert config["Labels"]["io.hass.version"] == "ci-current"
    assert not any(value.startswith("SUPERVISOR_TOKEN=") for value in config["Env"])
    probe = docker(
        "run",
        "--rm",
        "--network",
        "none",
        "--user",
        "65532:65532",
        "--entrypoint",
        "/app/.venv/bin/python",
        image,
        "-c",
        "import domus.composition.ingress, os; assert os.getuid() == 65532",
    )
    assert probe.returncode == 0, probe.stderr


def test_image_requires_supervisor_configuration_and_never_falls_back_to_an_admin(
    image: str,
) -> None:
    result = docker("run", "--rm", "--network", "none", image)
    assert result.returncode == 2
    assert "Domus could not start" in result.stderr
    assert "Traceback" not in result.stderr


def ready(name: str, *, standalone: bool = False, startup_timeout: float | None = None) -> None:
    if startup_timeout is None:
        # The shared Apple Silicon runner can take longer to start an emulated image.
        emulated_amd64 = (
            platform.machine() in ("arm64", "aarch64")
            and os.environ.get("DOCKER_DEFAULT_PLATFORM") == "linux/amd64"
        )
        startup_timeout = 60 if emulated_amd64 else 20
    deadline = time.monotonic() + startup_timeout
    while True:
        result = docker(
            "exec",
            name,
            "/app/.venv/bin/python",
            "-c",
            "import urllib.request,urllib.error; "
            + (
                "\ntry: urllib.request.urlopen(urllib.request.Request("
                "'http://127.0.0.1:8099/api/v1/session',"
                "headers={'Host':'domus.fixture'}), timeout=2)"
                "\nexcept urllib.error.HTTPError as error: assert error.code==401"
                "\nelse: raise AssertionError('Unauthenticated session was accepted')"
                if standalone
                else "urllib.request.urlopen('http://127.0.0.1:8099/health', timeout=2)"
            ),
        )
        if result.returncode == 0:
            return
        if time.monotonic() >= deadline:
            state = docker("inspect", "--format", "{{json .State}}", name)
            logs = docker("logs", "--tail", "30", name)
            pytest.fail(
                f"{name} did not become ready in {startup_timeout:g} seconds\n"
                f"{result.stderr}\nContainer state: {state.stdout or state.stderr}\n"
                f"Container logs:\n{logs.stdout}{logs.stderr}"
            )
        time.sleep(0.1)


def stopped(name: str) -> None:
    result = docker("stop", "--time", "15", name)
    assert result.returncode == 0, result.stderr
    state = docker("inspect", "--format", "{{json .State}}", name)
    finished = json.loads(state.stdout)
    assert finished["ExitCode"] in (0, 143)
    assert finished["OOMKilled"] is False and finished["Error"] == ""


@pytest.fixture
def data_volume(image: str):
    volume = "domus-persistent-data-" + uuid.uuid4().hex
    assert docker("volume", "create", volume).returncode == 0
    try:
        prepared = docker(
            "run",
            "--rm",
            "--network",
            "none",
            "--volume",
            volume + ":/data",
            "--entrypoint",
            "/app/.venv/bin/python",
            image,
            "-c",
            "import pathlib,json,os; p=pathlib.Path('/data/options.json'); "
            "p.write_text(json.dumps({'public_origins':['http://homeassistant.local:8123']})); "
            "p.chmod(0o600); os.chmod('/data',0o755)",
        )
        assert prepared.returncode == 0, prepared.stderr
        yield volume
    finally:
        removed = docker("volume", "rm", volume)
        assert removed.returncode == 0, removed.stderr


def test_real_nonroot_listener_rejects_forgery_and_retains_storage_and_replay_on_restart(
    image: str,
    data_volume: str,
    expected_schema: int = 44,
) -> None:
    name = "domus-persistent-test-" + uuid.uuid4().hex
    try:
        started = docker(
            "run",
            "--detach",
            "--init",
            "--network",
            "none",
            "--name",
            name,
            "--volume",
            data_volume + ":/data",
            "--env",
            "SUPERVISOR_TOKEN=fixture-supervisor-token",
            image,
        )
        assert started.returncode == 0, started.stderr
        ready(name)
        probe = docker(
            "exec",
            name,
            "/app/.venv/bin/python",
            "-c",
            r"""import json, pathlib, urllib.error, urllib.request
servers = []
for process in pathlib.Path('/proc').iterdir():
    if process.name.isdecimal():
        try:
            command = (process / 'cmdline').read_bytes().split(b'\0')
            if b'/app/.venv/bin/domus-ingress' in command:
                servers.append((process / 'status').read_text())
        except FileNotFoundError:
            pass
assert len(servers) == 1
status = dict(line.split(':', 1) for line in servers[0].splitlines() if ':' in line)
assert status['Uid'].split() == status['Gid'].split() == ['65532'] * 4
assert status['Groups'].strip() == ''
assert all(int(status[key].strip(), 16) == 0 for key in ('CapEff','CapPrm','CapAmb'))
root = pathlib.Path('/data/domus')
assert root.stat().st_uid == root.stat().st_gid == 65532
assert root.stat().st_mode & 0o777 == 0o700
for path in root.iterdir():
    assert path.stat().st_uid == 65532 and path.stat().st_mode & 0o777 == 0o600
base = 'http://127.0.0.1:8099'
health = json.load(urllib.request.urlopen(base + '/health'))
assert health == {'status': 'ready', 'scope': 'process'}
for path in ('/', '/api/v1/identity'):
    request = urllib.request.Request(base + path, headers={
        'X-Forwarded-For': '172.30.32.2', 'X-Remote-User-Id': 'a' * 32,
        'X-Ingress-Path': '/api/hassio_ingress/' + 'b' * 32,
    })
    try:
        urllib.request.urlopen(request)
    except urllib.error.HTTPError as error:
        assert error.code == 403
        body = error.read().decode()
        assert 'No separate Domus login is required' in body
        assert 'fixture-supervisor-token' not in body
    else:
        raise AssertionError('A forged direct request established protected access')
""",
        )
        assert probe.returncode == 0, probe.stderr
        before = docker(
            "exec",
            name,
            "/app/.venv/bin/python",
            "-c",
            "print(open('/data/domus/installation.json').read())",
        )
        assert before.returncode == 0, before.stderr
        for retry in range(2):
            result = docker(
                "exec",
                "--user",
                "65532:65532",
                name,
                "/app/.venv/bin/python",
                "-c",
                _STORAGE_COMMAND,
                str(retry),
            )
            assert result.returncode == 0, result.stderr
            if retry == 0:
                stopped(name)
                assert docker("start", name).returncode == 0
                ready(name)
        after = docker(
            "exec",
            name,
            "/app/.venv/bin/python",
            "-c",
            "print(open('/data/domus/installation.json').read())",
        )
        assert after.returncode == 0 and after.stdout == before.stdout
        snapshot_roundtrip(name, json.loads(after.stdout)["instance_id"], expected_schema)
        stopped(name)
    finally:
        removed = docker("rm", "--force", name)
        assert removed.returncode == 0 or "No such container" in removed.stderr, removed.stderr


def snapshot_roundtrip(name: str, instance_id: str, expected_schema: int) -> None:
    prepared = docker(
        "exec",
        name,
        "/app/.venv/bin/python",
        "-c",
        "import os; os.mkdir('/data/snapshots',0o700); os.chown('/data/snapshots',65532,65532)",
    )
    assert prepared.returncode == 0, prepared.stderr
    created = docker(
        "exec",
        "--user",
        "65532:65532",
        name,
        "/app/.venv/bin/domus-admin",
        "--channel",
        "edge",
        "--data-directory",
        "/data/domus",
        "snapshot",
        "create",
        "/data/snapshots/manual-001",
    )
    assert created.returncode == 0, created.stderr
    original = json.loads(created.stdout)
    assert original["state"] == "created"
    assert original["snapshot"]["schema_version"] == expected_schema
    assert original["snapshot"]["last_committed_at"] == 100
    inspected = docker(
        "exec",
        "--user",
        "65532:65532",
        name,
        "/app/.venv/bin/domus-admin",
        "--channel",
        "edge",
        "--instance-id",
        instance_id,
        "snapshot",
        "inspect",
        "/data/snapshots/manual-001",
    )
    assert inspected.returncode == 0, inspected.stderr
    verified = json.loads(inspected.stdout)
    assert verified["state"] == "verified" and verified["snapshot"] == original["snapshot"]


def test_real_launcher_refuses_invalid_options_without_provisioning(
    image: str, data_volume: str
) -> None:
    changed = docker(
        "run",
        "--rm",
        "--network",
        "none",
        "--volume",
        data_volume + ":/data",
        "--entrypoint",
        "/app/.venv/bin/python",
        image,
        "-c",
        "open('/data/options.json','w').write('{\"public_origins\":[]}')",
    )
    assert changed.returncode == 0, changed.stderr
    result = docker(
        "run",
        "--rm",
        "--network",
        "none",
        "--volume",
        data_volume + ":/data",
        "--env",
        "SUPERVISOR_TOKEN=fixture-supervisor-token",
        image,
    )
    assert result.returncode == 2 and "Domus could not start" in result.stderr
    inspected = docker(
        "run",
        "--rm",
        "--network",
        "none",
        "--volume",
        data_volume + ":/data",
        "--entrypoint",
        "/app/.venv/bin/python",
        image,
        "-c",
        "import pathlib; assert not pathlib.Path('/data/domus').exists()",
    )
    assert inspected.returncode == 0, inspected.stderr


_STORAGE_COMMAND = """import os,sys
from contextlib import closing
from pathlib import Path
from domus.application.commands import AtomicCommands, Change
from domus.domain.storage import CommandKey, Household, JsonDocument
from domus.infrastructure.owned_storage import attach_storage, open_storage
from domus.domain.errors import StorageBusy
assert os.getuid() == 65532 and not os.access('/data/options.json', os.W_OK)
try:
    os.setuid(0)
except PermissionError:
    pass
else:
    raise AssertionError('Runtime can regain root')
try:
    open_storage(Path('/data/domus'),'edge')
except StorageBusy:
    pass
else:
    raise AssertionError('A second runtime bypassed the lease')
class Authorization:
    def require(self, command, unit): pass
class Clock:
    def now(self): return 100
class Identifiers:
    def new(self): return 'container-fixture-operation'
def apply(unit):
    assert sys.argv[1] == '0', 'Replay ran the effect again'
    unit.households.save(Household('container-home','Container fixture','UTC',1),0)
    value=JsonDocument.from_value({'household_id':'container-home','revision':1})
    return Change(value,value,value)
with closing(attach_storage(Path('/data/domus'),'edge')) as storage:
    key=CommandKey('container-home','fixture-actor','fixture.create','fixture-request')
    receipt=AtomicCommands(storage.database,Authorization(),Clock(),Identifiers()).execute(
        key,JsonDocument.from_value({'name':'Container fixture'}),apply)
    assert receipt.operation_id == 'container-fixture-operation'
    with storage.database.read() as unit:
        assert unit.households.current().name == 'Container fixture'
        assert len(unit.audit.entries('container-home')) == len(unit.outbox.pending()) == 1
"""


def packaged_fixture(image: str, volume: str, operation: str, *arguments: str):
    source = Path(__file__).with_name("restore_fixture.py").read_text()
    return docker(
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
        source,
        operation,
        *arguments,
    )


def console(image: str, volume: str, *arguments: str):
    return docker(
        "run",
        "--rm",
        "--network",
        "none",
        "--user",
        "65532:65532",
        "--volume",
        volume + ":/data",
        "--entrypoint",
        "/app/.venv/bin/domus-admin",
        image,
        "--channel",
        "edge",
        *arguments,
    )


def successful(result):
    assert result.returncode == 0, result.stderr
    return json.loads(result.stdout)


@pytest.fixture
def restore_runtime(image: str, data_volume: str, request):
    mode = request.param
    delivery = request.node.callspec.params.get("delivery", "suppressed")
    prepared = docker(
        "run",
        "--rm",
        "--network",
        "none",
        "--volume",
        data_volume + ":/data",
        "--entrypoint",
        "/app/.venv/bin/python",
        image,
        "-c",
        "import os; os.mkdir('/data/snapshots',0o700); os.chown('/data/snapshots',65532,65532); "
        + (
            "os.mkdir('/data/domus',0o700); os.chown('/data/domus',65532,65532)"
            if mode == "standalone"
            else ""
        ),
    )
    assert prepared.returncode == 0, prepared.stderr
    name = "domus-restore-test-" + uuid.uuid4().hex
    configuration = (
        [
            "--user",
            "65532:65532",
            "--entrypoint",
            "/app/.venv/bin/domus-server",
            image,
            "--channel",
            "edge",
            "--data-directory",
            "/data/domus",
            "--ha-url",
            "http://ha.fixture",
            "--public-origin",
            "https://domus.fixture",
            "--host",
            "0.0.0.0",
        ]
        if mode == "standalone"
        else ["--env", "SUPERVISOR_TOKEN=fixture-supervisor-token", image]
    )
    try:
        result = docker(
            "run",
            "--detach",
            "--init",
            "--network",
            "none",
            "--name",
            name,
            "--volume",
            data_volume + ":/data",
            *configuration,
        )
        assert result.returncode == 0, result.stderr
        ready(name, standalone=mode == "standalone")
        identity = successful(packaged_fixture(image, data_volume, "initialize"))
        successful(
            console(
                image,
                data_volume,
                "--data-directory",
                "/data/domus",
                "snapshot",
                "create",
                "/data/snapshots/manual",
            )
        )
        successful(packaged_fixture(image, data_volume, "later", delivery))
        stopped(name)
        prepared = successful(
            console(
                image,
                data_volume,
                "--data-directory",
                "/data/domus",
                "restore",
                "prepare",
                "/data/snapshots/manual",
                "/data/snapshots/prepared",
            )
        )
        assert prepared["state"] == "prepared"
        verified = successful(
            console(
                image,
                data_volume,
                "--instance-id",
                identity["instance_id"],
                "restore",
                "inspect",
                "/data/snapshots/prepared",
            )
        )
        assert verified["state"] == "verified" and verified["prepared"] == prepared["prepared"]
        yield name, data_volume, identity, prepared["prepared"]["restore_id"], mode
    finally:
        result = docker("rm", "--force", name)
        assert result.returncode == 0 or "No such container" in result.stderr, result.stderr


@pytest.mark.parametrize("restore_runtime", ["native", "standalone"], indirect=True)
@pytest.mark.parametrize("delivery", ["suppressed", "delivered"])
def test_packaged_console_restore_restart_and_latest_history_rollback(
    image: str, restore_runtime, delivery
):
    name, volume, identity, identifier, mode = restore_runtime
    activated = successful(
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
    assert activated["state"] == "active"
    assert activated["activation"]["rollback_snapshot"]["schema_version"] == 44
    assert docker("start", name).returncode == 0
    ready(name, standalone=mode == "standalone")
    active = successful(packaged_fixture(image, volume, "active", delivery))
    assert active["generation_id"] == identifier
    state = successful(
        console(image, volume, "--data-directory", "/data/domus", "restore", "status", identifier)
    )
    assert state["state"] == "active"
    assert (
        console(
            image, volume, "--data-directory", "/data/domus", "restore", "resume", identifier
        ).returncode
        == 2
    )
    successful(packaged_fixture(image, volume, "after"))
    stopped(name)
    checkpoint = "/data/domus/activations/" + identifier + "/source-checkpoint"
    successful(
        console(
            image,
            volume,
            "--data-directory",
            "/data/domus",
            "restore",
            "prepare",
            checkpoint,
            "/data/snapshots/rollback",
        )
    )
    second = successful(
        console(
            image,
            volume,
            "--data-directory",
            "/data/domus",
            "restore",
            "activate",
            "/data/snapshots/rollback",
        )
    )
    assert second["state"] == "active"
    historical = successful(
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
    assert historical["state"] == "historical"
    assert docker("start", name).returncode == 0
    ready(name, standalone=mode == "standalone")
    rollback = successful(packaged_fixture(image, volume, "rollback"))
    assert (
        rollback["instance_id"] == identity["instance_id"]
        and rollback["flat_sha256"] == active["flat_sha256"]
    )
    stopped(name)


@pytest.mark.parametrize("restore_runtime", ["native", "standalone"], indirect=True)
@pytest.mark.parametrize("point", ["pending", "selected"])
def test_packaged_process_death_blocks_start_and_resumes_the_exact_transition(
    image: str, restore_runtime, point
):
    name, volume, _, identifier, mode = restore_runtime
    terminated = packaged_fixture(image, volume, "fault", point)
    assert terminated.returncode == 37, terminated.stderr
    status = successful(
        console(image, volume, "--data-directory", "/data/domus", "restore", "status", identifier)
    )
    assert status["state"] == "pending"
    assert docker("start", name).returncode == 0
    assert docker("wait", name).stdout.strip() == "2"
    logs = docker("logs", name)
    assert "fixture-supervisor-token" not in logs.stdout + logs.stderr
    if point == "pending":
        assert (
            console(
                image, volume, "--data-directory", "/data/domus", "restore", "resume", identifier
            ).returncode
            == 2
        )
        resumed = successful(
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
    else:
        resumed = successful(
            console(
                image, volume, "--data-directory", "/data/domus", "restore", "resume", identifier
            )
        )
    assert resumed["state"] == "active"
    assert docker("start", name).returncode == 0
    ready(name, standalone=mode == "standalone")
    assert (
        successful(packaged_fixture(image, volume, "active", "suppressed"))["generation_id"]
        == identifier
    )
    stopped(name)


_CORE_IMAGE = os.environ.get(
    "DOMUS_HA_CORE_IMAGE",
    "ghcr.io/home-assistant/home-assistant:2026.10.4"
    "@sha256:23f4dfbb69ce76315dbc4de7915504f1c2dcecd7ca2648113a493a385972e133",
)


def _calendar_checked(result):
    assert result.returncode == 0, result.stderr
    return result.stdout


def _calendar_core(*arguments, report_directory=None):
    root = Path(__file__).resolve().parents[2]
    instrumentation = ()
    command = ("--entrypoint", "python", _CORE_IMAGE, "/calendar_smoke.py")
    if report_directory is not None:
        package = Path(coverage.__file__).resolve().parent
        instrumentation = (
            "--volume",
            f"{package}:/coverage-lib/coverage:ro",
            "--volume",
            f"{report_directory}:/evidence",
            "--env",
            "PYTHONPATH=/coverage-lib",
            "--env",
            "COVERAGE_CORE=pytrace",
            "--env",
            "COVERAGE_FILE=/evidence/.coverage",
            "--workdir",
            "/config",
        )
        command = (
            "--entrypoint",
            "/bin/sh",
            _CORE_IMAGE,
            "-ec",
            "python -m coverage run --rcfile=/dev/null --branch "
            "--source=custom_components/domus_calendar /calendar_smoke.py && "
            "python -m coverage json --rcfile=/dev/null --fail-under=100 "
            "-o /evidence/coverage.json",
        )
    name = f"domus-calendar-core-{uuid.uuid4().hex}"
    _calendar_checked(
        docker(
            "create",
            "--name",
            name,
            *arguments,
            *instrumentation,
            "--volume",
            f"{root / 'custom_components'}:/config/custom_components:ro",
            "--volume",
            f"{root / 'tests/ha/calendar_smoke.py'}:/calendar_smoke.py:ro",
            *command,
        )
    )
    try:
        # Instrumented Core takes longer on emulated amd64.
        return _calendar_checked(docker("start", "--attach", name, timeout=120))
    finally:
        _calendar_checked(docker("rm", "--force", name))


def _supervisor_candidate(channel, target):
    root = Path(__file__).resolve().parents[2]
    base = yaml.safe_load((root / "addon-edge/config.yaml").read_text())
    overlay = yaml.safe_load(
        (root / "tests/fixtures/current-app/supervisor-calendar-options.yaml").read_text()
    )
    slug = "domus_edge" if channel == "edge" else "domus"
    config = {
        **base,
        **overlay,
        "name": f"Domus qualification {channel}",
        "panel_title": f"Domus qualification {channel}",
        "slug": slug,
        "version": "0.0.0-qualification.1",
        "options": {"public_origins": ["http://homeassistant.local:8123"]},
    }
    assert config["ports"] == {} and config["ingress_port"] == 8099
    assert config["schema"]["ha_calendar_digest"] == "str?"
    assert config["schema"]["ha_completion_history_digest"] == "str?"
    assert config["schema"]["ha_deadline_digest"] == "str?"
    assert config["schema"]["ha_stock_digest"] == "str?"
    assert config["schema"]["ha_attention_digest"] == "str?"
    assert config["schema"]["ha_shopping_digest"] == "str?"
    assert config["schema"]["ha_tasks_digest"] == "str?"
    assert config["schema"]["ha_family_points_member"] == "str?"
    assert config["schema"]["ha_family_points_digest"] == "str?"
    assert config["schema"]["ha_family_balance_member"] == "str?"
    assert config["schema"]["ha_family_balance_digest"] == "str?"
    assert "ha_calendar_digest" not in config["options"]
    assert "ha_completion_history_digest" not in config["options"]
    assert "ha_deadline_digest" not in config["options"]
    assert "ha_stock_digest" not in config["options"]
    assert "ha_attention_digest" not in config["options"]
    assert "ha_shopping_digest" not in config["options"]
    assert "ha_tasks_digest" not in config["options"]
    assert "ha_family_points_member" not in config["options"]
    assert "ha_family_points_digest" not in config["options"]
    assert "ha_family_balance_member" not in config["options"]
    assert "ha_family_balance_digest" not in config["options"]
    target.write_text(json.dumps(config))


def test_calendar_core_uses_both_exact_packaged_compositions(image, tmp_path):
    """Exercise the real packaged launcher and persistent runtime in all four modes."""
    standalone_hosts = ("edge.domus.fixture", "stable.domus.fixture")
    names_in_certificate = ",".join(f"DNS:{host}" for host in standalone_hosts)
    openssl = subprocess.run(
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
            "/CN=domus.fixture",
            "-addext",
            f"subjectAltName={names_in_certificate}",
            "-keyout",
            str(tmp_path / "key.pem"),
            "-out",
            str(tmp_path / "cert.pem"),
        ],
        capture_output=True,
        text=True,
        timeout=15,
        check=False,
    )
    assert openssl.returncode == 0, openssl.stderr
    network = "domus-calendar-" + uuid.uuid4().hex
    _calendar_checked(docker("network", "create", "--internal", network))
    fixture = Path(__file__).with_name("calendar_runtime.py")
    names, targets = [], []
    try:
        images = {
            "edge": os.environ.get("DOMUS_EDGE_IMAGE", image),
            "stable": os.environ.get("DOMUS_TEST_STABLE_IMAGE", image),
        }
        for channel, candidate_image in images.items():
            for mode in ("native", "standalone"):
                if mode == "native":
                    host = "local-domus-edge" if channel == "edge" else "local-domus"
                    url = f"http://{host}:8100"
                else:
                    host = f"{channel}.domus.fixture"
                    url = f"https://{host}:8443"
                name = f"{network}-{mode}-{channel}"
                names.append(name)
                config = tmp_path / f"config-{channel}.json"
                _supervisor_candidate(channel, config)
                extra_alias = (
                    ("--network-alias", "untrusted.domus.fixture")
                    if mode == "standalone" and channel == "edge"
                    else ()
                )
                _calendar_checked(
                    docker(
                        "run",
                        "-d",
                        "--name",
                        name,
                        "--network",
                        network,
                        "--network-alias",
                        host,
                        *extra_alias,
                        "--volume",
                        f"{tmp_path}:/tls:ro",
                        "--volume",
                        f"{fixture}:/calendar_runtime.py:ro",
                        "--entrypoint",
                        "/app/.venv/bin/python",
                        candidate_image,
                        "/calendar_runtime.py",
                        mode,
                        channel,
                        host,
                        f"/tls/{config.name}",
                    )
                )
                if mode == "native":
                    ready(name)
                else:
                    _ready_standalone_calendar(name, host)
                marker = json.loads(
                    _calendar_checked(
                        docker(
                            "exec",
                            "--user",
                            "65532:65532",
                            name,
                            "cat",
                            "/data/domus/installation.json",
                        )
                    )
                )
                assert marker["channel"] == channel
                assert not _calendar_checked(docker("port", name)).strip()
                token = f"{marker['instance_id']}.{channel}.{'d' * 64}"
                deadline = f"{marker['instance_id']}.{channel}.deadlines.{'e' * 64}"
                history = f"{marker['instance_id']}.{channel}.completion-history.{'6' * 64}"
                family_points = f"{marker['instance_id']}.{channel}.family-points.family.fixture"
                family_balance = (
                    f"{marker['instance_id']}.{channel}.family-points-balance.family.fixture"
                )
                targets.append(
                    {
                        "url": url,
                        "token": token,
                        "history": history,
                        "deadline": deadline,
                        "stock": f"{marker['instance_id']}.{channel}.stock.{'f' * 64}",
                        "attention": f"{marker['instance_id']}.{channel}.attention.{'8' * 64}",
                        "shopping": f"{marker['instance_id']}.{channel}.shopping.{'a' * 64}",
                        "tasks": f"{marker['instance_id']}.{channel}.tasks.{'b' * 64}",
                        "family_points": f"{family_points}.{'c' * 64}",
                        "family_balance": f"{family_balance}.{'9' * 64}",
                        "label": f"{mode} {channel}",
                    }
                )
        probe = _calendar_core(
            "--network",
            network,
            "--volume",
            f"{tmp_path / 'cert.pem'}:/tls/ca.pem:ro",
            # Core's aiohttp context reads REQUESTS_CA_BUNDLE. OpenSSL gets the same test CA.
            "--env",
            "REQUESTS_CA_BUNDLE=/tls/ca.pem",
            "--env",
            "SSL_CERT_FILE=/tls/ca.pem",
            "--env",
            f"DOMUS_CALENDAR_TARGETS={json.dumps(targets)}",
        )
        assert "Home Assistant native calendar acceptance passed" in probe
    finally:
        for name in names:
            docker("rm", "-f", name)
        _calendar_checked(docker("network", "rm", network))


def _ready_standalone_calendar(name, host):
    deadline = time.monotonic() + 20
    command = (
        "import ssl,urllib.error,urllib.request; "
        "ctx=ssl.create_default_context(cafile='/tls/cert.pem'); "
        f"request=urllib.request.Request('https://{host}:8443/api/v1/ha/calendar'); "
        "\ntry: urllib.request.urlopen(request, context=ctx, timeout=1)"
        "\nexcept urllib.error.HTTPError as error: assert error.code == 401"
        "\nelse: raise AssertionError('The dedicated calendar accepted an anonymous read')"
    )
    while True:
        result = docker("exec", name, "/app/.venv/bin/python", "-c", command)
        if result.returncode == 0 or time.monotonic() >= deadline:
            break
        time.sleep(0.1)
    assert result.returncode == 0, result.stderr + docker("logs", name).stderr


def test_calendar_core_read_lifecycle_and_configuration(tmp_path):
    network = "domus-calendar-fixture-" + uuid.uuid4().hex
    _calendar_checked(docker("network", "create", "--internal", network))
    try:
        result = _calendar_core(
            "--network",
            network,
            "--add-host",
            "local-domus-edge:127.0.0.1",
            report_directory=tmp_path,
        )
        assert "Home Assistant native calendar acceptance passed" in result
        report_path = tmp_path / "coverage.json"
        report = json.loads(report_path.read_text())
        assert report["meta"]["branch_coverage"] is True
        assert report["meta"]["version"] == coverage.__version__
        root = Path(__file__).resolve().parents[2]
        source = root / "custom_components/domus_calendar"
        expected = {path.relative_to(root).as_posix() for path in source.rglob("*.py")}
        assert expected and set(report["files"]) == expected
        for name, file in report["files"].items():
            assert not file["excluded_lines"], name
            assert not file["missing_lines"] and not file["missing_branches"], name
            assert file["summary"]["percent_covered"] == 100, name
        assert report["totals"]["percent_covered"] == 100
        if artifact := os.environ.get("DOMUS_CALENDAR_COVERAGE_OUT"):
            copyfile(report_path, artifact)
    finally:
        _calendar_checked(docker("network", "rm", network))
