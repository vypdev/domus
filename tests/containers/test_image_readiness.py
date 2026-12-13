"""Keep both native and emulated image readiness checks bounded."""

import platform
import subprocess
from types import SimpleNamespace

import pytest
import test_app_image


@pytest.mark.parametrize(
    ("machine", "image_platform", "startup_timeout", "ready_at", "expected_wait"),
    [
        ("arm64", "linux/amd64", None, 25, 25),
        ("aarch64", "linux/amd64", None, 90, 60),
        ("arm64", "linux/arm64", None, 25, 20),
        ("x86_64", "linux/amd64", None, 25, 20),
        ("arm64", "linux/amd64", 30, 45, 30),
    ],
)
@pytest.mark.parametrize("standalone", [False, True])
def test_image_readiness_waits_within_the_selected_budget(
    monkeypatch, machine, image_platform, startup_timeout, ready_at, expected_wait, standalone
):
    elapsed = 0
    probes = []

    def next_second(_interval):
        nonlocal elapsed
        elapsed += 1

    def fake_docker(*arguments):
        if arguments[0] == "exec":
            probes.append(arguments[-1])
            return subprocess.CompletedProcess(arguments, int(elapsed < ready_at), "", "")
        return subprocess.CompletedProcess(arguments, 0, "", "")

    monkeypatch.setattr(platform, "machine", lambda: machine)
    monkeypatch.setenv("DOCKER_DEFAULT_PLATFORM", image_platform)
    monkeypatch.setattr(
        test_app_image, "time", SimpleNamespace(monotonic=lambda: elapsed, sleep=next_second)
    )
    monkeypatch.setattr(test_app_image, "docker", fake_docker)

    timeout = {} if startup_timeout is None else {"startup_timeout": startup_timeout}
    if ready_at > expected_wait:
        with pytest.raises(
            pytest.fail.Exception, match=f"did not become ready in {expected_wait} seconds"
        ):
            test_app_image.ready("fixture", standalone=standalone, **timeout)
    else:
        test_app_image.ready("fixture", standalone=standalone, **timeout)

    assert elapsed == expected_wait
    if standalone:
        assert all("/api/v1/session" in probe and "error.code==401" in probe for probe in probes)
    else:
        assert all("/health" in probe for probe in probes)
