"""#101 zoth-arsenal: installer/CLI guard tests (sudo never runs live)."""

from pathlib import Path
import json
import os
import re
import stat
import subprocess

REPO = Path(__file__).resolve().parent.parent
APP = REPO / "config" / "includes.chroot" / "opt" / "zoth-arsenal"
BIN = REPO / "config" / "includes.chroot" / "usr" / "local" / "bin" / "zoth-arsenal"

SAFE = re.compile(r"^[A-Za-z0-9._+-]+$")


def run(*args, env=None, cwd="/tmp"):
    e = dict(os.environ)
    e.update(env or {})
    return subprocess.run(args, capture_output=True, text=True, check=False, cwd=cwd, env=e)


def test_scripts_pass_bash_syntax_check():
    for script in (APP / "scripts" / "install-tool.sh", BIN):
        assert run("bash", "-n", str(script)).returncode == 0


def test_scripts_are_executable():
    for script in (APP / "scripts" / "install-tool.sh", BIN):
        assert script.stat().st_mode & stat.S_IXUSR


def test_generator_gate_passes_and_output_in_sync(tmp_path):
    res = run("python3", str(APP / "generate_manifests.py"), cwd=str(tmp_path))
    assert res.returncode == 0, res.stderr
    for name in ("manifests/index.json",):
        fresh = json.loads((tmp_path / name).read_text())
        shipped = json.loads((APP / name).read_text())
        assert fresh == shipped, f"generator drift in {name}"
    assert shipped["version"] == "1.2.0"
    assert len(shipped["tools"]) == 106
    assert shipped["suites"].get("kali-2026.4") == 5
    for ktool in ("cryptolyzer", "koi", "rekono", "scrappy", "zeditor"):
        assert ktool in shipped["tools"], f"missing Kali 2026.4 tool {ktool}"


def test_index_integrity():
    idx = json.loads((APP / "manifests" / "index.json").read_text())
    assert len(idx["tools"]) == 106
    known = {"apt", "pip", "npm", "binary", "binary_or_apt", "cargo_or_apt",
             "pip_or_apt", "go_or_apt", "apt_or_appimage", "script"}
    for key, t in idx["tools"].items():
        assert key == t["id"]
        assert SAFE.match(t["id"]) and not t["id"].startswith("-")
        assert SAFE.match(t["pkg"]) and not t["pkg"].startswith("-")
        assert t["type"] in known, t["type"]
        assert "\n" not in t["desc"]


def test_hostile_tool_id_blocked_before_any_privileged_call(tmp_path):
    fakebin = tmp_path / "fakebin"
    fakebin.mkdir()
    sudolog = tmp_path / "sudo.log"
    (fakebin / "sudo").write_text('#!/usr/bin/env bash\necho "$@" >> "$SUDO_LOG"\nexit 0\n')
    (fakebin / "sudo").chmod(0o755)
    env = {"PATH": f"{fakebin}:{os.environ['PATH']}", "SUDO_LOG": str(sudolog)}
    for evil in ("x'; touch /tmp/pwned_101; echo '", "-oDebug::NoLocking=1", "nmap;id"):
        res = run("bash", str(APP / "scripts" / "install-tool.sh"), evil, env=env)
        assert res.returncode == 1, evil
    assert not sudolog.exists(), "sudo must never run for hostile ids"
    assert not Path("/tmp/pwned_101").exists()


def test_valid_id_reaches_apt_with_exact_args(tmp_path):
    """Behavioral proof: a legit id flows to `sudo apt-get install -y <pkg>`."""
    fakebin = tmp_path / "fakebin"
    fakebin.mkdir()
    sudolog = tmp_path / "sudo.log"
    (fakebin / "sudo").write_text('#!/usr/bin/env bash\necho "$@" >> "$SUDO_LOG"\nexit 0\n')
    (fakebin / "sudo").chmod(0o755)
    env = {"PATH": f"{fakebin}:{os.environ['PATH']}", "SUDO_LOG": str(sudolog)}
    res = run("bash", str(APP / "scripts" / "install-tool.sh"), "nmap", env=env)
    assert res.returncode == 0, res.stderr
    logged = sudolog.read_text()
    assert "apt-get install -y nmap" in logged


def test_cli_list_search_suites_status_read_only():
    env = {"ARSENAL_REGISTRY": str(APP)}
    res = run("bash", str(BIN), "list", env=env)
    assert res.returncode == 0, res.stderr
    rows = [ln for ln in res.stdout.splitlines() if ln and not ln.startswith(("-", "ID"))]
    assert len(rows) == 106, len(rows)
    res = run("bash", str(BIN), "search", "sql injection", env=env)
    assert res.returncode == 0 and "sqlmap" in res.stdout
    res = run("bash", str(BIN), "suites", env=env)
    assert res.returncode == 0 and "kali-top10" in res.stdout and "kali-2026.4" in res.stdout
    res = run("bash", str(BIN), "install", "x';id;echo '", env=env)
    assert res.returncode == 1
