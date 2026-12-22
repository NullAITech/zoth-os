"""Workspace overseer: create, jump, allow list, and seal the private folder."""

import json
import os
import py_compile
import subprocess
import urllib.error
import urllib.request
from importlib.machinery import SourceFileLoader
from importlib.util import module_from_spec, spec_from_loader
from pathlib import Path

import pytest

REPO_ROOT = Path(__file__).resolve().parent.parent
CHROOT = REPO_ROOT / "config" / "includes.chroot"
SCRIPT = CHROOT / "usr" / "local" / "bin" / "zoth-workspaces"
OVERSEER = CHROOT / "usr" / "local" / "lib" / "zothos" / "workspace_overseer.py"
DESKTOP = CHROOT / "usr" / "share" / "applications" / "zoth-workspaces.desktop"


def _load(home: Path, actor: str = "zoth"):
    os.environ["ZOTH_WORKSPACES_HOME"] = str(home)
    os.environ["ZOTH_WORKSPACES_ACTOR"] = actor
    os.environ["ZOTH_WORKSPACES_NO_KWIN"] = "1"
    os.environ["ZOTH_VAULT_URL"] = "http://127.0.0.1:9"
    os.environ["ZOTH_REALITY_MODE_FILE"] = str(home / "current_mode")
    os.environ["XDG_RUNTIME_DIR"] = str(home / "run")
    (home / "run").mkdir(parents=True, exist_ok=True)
    loader = SourceFileLoader(f"zoth_ws_{actor}_{home.name}", str(OVERSEER))
    spec = spec_from_loader(loader.name, loader)
    mod = module_from_spec(spec)
    loader.exec_module(mod)
    return mod


def test_script_syntax_and_desktop_opens_the_board():
    bash = subprocess.run(["bash", "-n", str(SCRIPT)], capture_output=True, text=True)
    assert bash.returncode == 0, bash.stderr
    py_compile.compile(str(OVERSEER), doraise=True)
    assert SCRIPT.stat().st_mode & 0o111
    desktop = DESKTOP.read_text(encoding="utf-8")
    assert "Exec=/usr/local/bin/zoth-workspaces gui" in desktop
    assert "zoth-workspaces apply" in desktop
    src = OVERSEER.read_text(encoding="utf-8")
    assert "onclick=" not in src
    assert 'data-action="jump"' in src
    assert 'data-action="scene"' in src
    assert 'data-action="secret"' in src
    assert 'data-action="scan"' in src
    assert "Zoth Vault" in src
    assert 'data-field="background"' in src
    assert "AESGCM" in src
    assert "hashlib.scrypt" in src


def test_seed_lists_eight_and_jump_records_current(tmp_path):
    mod = _load(tmp_path)
    board = mod.list_workspaces()
    names = [row["name"] for row in board["workspaces"]]
    assert names[:8] == mod.DEFAULT_NAMES
    jumped = mod.jump_workspace("sanctum")
    assert jumped["current"] == "sanctum"
    assert "no KWin" in jumped["desktop"]
    assert Path(jumped["opened"], "README.txt").is_file()


def test_seal_hides_plaintext_and_refuses_other_accounts(tmp_path):
    mod = _load(tmp_path)
    mod.create_workspace("Lab", "sealed", "correct horse battery")
    vault = tmp_path / ".local/share/zothos/workspaces/lab/vault.bin"
    assert vault.is_file()
    assert vault.stat().st_mode & 0o777 == 0o600
    assert b"battery-secret" not in vault.read_bytes()
    open_dir = tmp_path / ".local/share/zothos/workspaces/lab/open"
    assert not open_dir.exists()

    with pytest.raises(mod.WorkspaceError):
        mod.unseal_workspace("lab", "wrong passphrase here")

    os.environ["ZOTH_WORKSPACES_ACTOR"] = "azoth"
    with pytest.raises(mod.WorkspaceError, match="not allowed"):
        mod.unseal_workspace("lab", "correct horse battery")

    os.environ["ZOTH_WORKSPACES_ACTOR"] = "zoth"
    mod.grant_member("lab", "azoth")
    os.environ["ZOTH_WORKSPACES_ACTOR"] = "azoth"
    mod.unseal_workspace("lab", "correct horse battery")
    secret = open_dir / "notes.txt"
    secret.write_text("battery-secret", encoding="utf-8")
    mod.seal_workspace("lab", "correct horse battery")
    assert not secret.exists()
    assert b"battery-secret" not in vault.read_bytes()

    os.environ["ZOTH_WORKSPACES_ACTOR"] = "zoth"
    mod.jump_workspace("lab", "correct horse battery")
    assert secret.is_file()
    assert secret.read_text(encoding="utf-8") == "battery-secret"
    mod.jump_workspace("forge")
    assert not secret.exists()
    assert b"battery-secret" not in vault.read_bytes()


def test_scene_saves_background_pins_and_hides_apps_from_the_bar(tmp_path):
    mod = _load(tmp_path)
    mod.ensure_seed()
    saved = mod.set_workspace_scene(
        "forge",
        "orrery",
        "org.kde.dolphin.desktop, preferred://browser",
        "org.kde.konsole.desktop",
    )
    assert saved["look"].startswith("Saved")
    meta = mod.load_meta("forge")
    assert meta["background"] == "orrery"
    assert meta["pins"] == ["applications:org.kde.dolphin.desktop", "preferred://browser"]
    assert meta["hidden"] == ["applications:org.kde.konsole.desktop"]
    shown = mod._bar_launchers(meta, {
        "panel_pins": [
            "applications:org.kde.konsole.desktop",
            "applications:org.kde.dolphin.desktop",
            "preferred://filemanager",
        ],
    })
    assert "applications:org.kde.konsole.desktop" not in shown
    assert shown[0] == "applications:org.kde.dolphin.desktop"
    bare = dict(meta)
    bare["pins"] = []
    shown_bare = mod._bar_launchers(bare, {
        "panel_pins": [
            "applications:org.kde.konsole.desktop",
            "applications:org.kde.dolphin.desktop",
        ],
    })
    assert shown_bare == ["applications:org.kde.dolphin.desktop"]
    ids = [item["id"] for item in saved["realities"]]
    assert "matrix" in ids and "temple" in ids
    with pytest.raises(mod.WorkspaceError):
        mod.set_workspace_scene("forge", "not-a-reality", None, None)
    assert mod.load_meta("forge")["background"] == "orrery"
    with pytest.raises(mod.WorkspaceError):
        mod.set_workspace_scene("forge", None, "../x.desktop", None)


def test_vault_passphrase_opens_the_workspace_and_scan_hides_secret_text(tmp_path, monkeypatch):
    mod = _load(tmp_path)
    store = {}

    def fake_request(method, path, data=None, token=""):
        if path == "/v1/status":
            return 200, {"exists": True}
        if path == "/v1/session":
            return 200, {"ok": True}
        if path == "/v1/keys" and method == "GET":
            return 200, [{"id": label, "label": label, "secret_preview": "••••"} for label in store]
        if path == "/v1/keys" and method == "POST":
            store[data["label"]] = data["secret"]
            return 201, {"id": data["label"]}
        if path.startswith("/v1/keys/"):
            label = path.split("/v1/keys/", 1)[1]
            if method == "DELETE":
                store.pop(label, None)
                return 200, {}
            return 200, {"secret": store[label]}
        return 0, {}

    monkeypatch.setattr(mod, "zvault_request", fake_request)
    monkeypatch.setattr(mod, "_zvault_token", lambda: "session-token")
    created = mod.create_workspace("Lab", "sealed", "correct horse battery", remember=True)
    assert "Zoth Vault" in created["_notice"]
    listed = json.dumps(mod.list_workspaces())
    assert "correct horse battery" not in listed
    assert "secret_preview" not in listed
    assert mod.load_meta("lab")["vault_passphrase"] is True
    mod.put_workspace_secret("lab", "studio", "sk-live-should-not-leak")
    listed = json.dumps(mod.list_workspaces())
    assert "sk-live-should-not-leak" not in listed
    assert "studio" in listed
    mod.jump_workspace("lab", "")
    assert (tmp_path / ".local/share/zothos/workspaces/lab/open/README.txt").is_file()
    report = mod._redact_scan({
        "score": 40,
        "grade": "F",
        "passed": False,
        "scanned_files_count": 1,
        "metrics": {"critical_count": 1, "high_count": 0, "medium_count": 0, "low_count": 0},
        "source": "/home/zoth/secret.env",
        "findings": [{
            "severity": "CRITICAL",
            "line": 3,
            "file": "/home/zoth/secret.env",
            "name": "Stripe",
            "matched_sample": "sk-live-should-not-leak",
            "raw_preview": "sk-live-should-not-leak",
        }],
    })
    dumped = json.dumps(report)
    assert "sk-live-should-not-leak" not in dumped
    assert "/home/zoth" not in dumped
    assert report["findings"][0]["file"] == "secret.env"
    assert report["grade"] == "F"
    monkeypatch.setenv("ZOTH_VAULT_URL", "https://vault.example")
    with pytest.raises(mod.WorkspaceError):
        mod._zvault_base()


def test_background_is_published_for_the_wallpaper_poller(tmp_path, monkeypatch):
    mod = _load(tmp_path)
    monkeypatch.setattr(mod, "_plasma", lambda script: (_ for _ in ()).throw(OSError("no plasma")))
    assert mod._apply_background("comet") is True
    assert (tmp_path / "current_mode").read_text(encoding="utf-8") == "comet\n"
    assert mod._apply_background("not-a-reality") is False
    assert (tmp_path / "current_mode").read_text(encoding="utf-8") == "comet\n"


def test_jump_sets_kwin_current_and_creates_a_missing_desktop(tmp_path, monkeypatch):
    mod = _load(tmp_path)
    monkeypatch.delenv("ZOTH_WORKSPACES_NO_KWIN")
    desktops = [(i, f"uid-{name}", name) for i, name in enumerate(mod.DEFAULT_NAMES)]
    calls = []

    def which(bin_name):
        if bin_name == "qdbus6":
            return "/usr/bin/qdbus6"
        return None

    def check_output(cmd, **kwargs):
        return "".join(
            f'(uss) {pos}, "{uid}", "{name}"\n' for pos, uid, name in desktops
        )

    def check_call(cmd, **kwargs):
        calls.append(tuple(cmd))
        member = cmd[3]
        assert "setCurrent" not in member
        if member.endswith(".createDesktop"):
            desktops.append((int(cmd[4]), f"uid-{cmd[5]}", cmd[5]))
        elif member.endswith(".current"):
            assert cmd[4] in {uid for _pos, uid, _name in desktops}
        else:
            raise AssertionError(member)

    monkeypatch.setattr(mod.shutil, "which", which)
    monkeypatch.setattr(mod.subprocess, "check_output", check_output)
    monkeypatch.setattr(mod.subprocess, "check_call", check_call)

    mod.create_workspace("Neal Frazier Tech", "open")
    created = [c for c in calls if c[3].endswith(".createDesktop")]
    assert created == [(
        "/usr/bin/qdbus6", "org.kde.KWin", "/VirtualDesktopManager",
        "org.kde.KWin.VirtualDesktopManager.createDesktop", "8", "Neal Frazier Tech",
    )]
    assert mod.load_meta("neal-frazier-tech")["desktop"] == 9

    calls.clear()
    jumped = mod.jump_workspace("neal-frazier-tech")
    assert jumped["desktop"] == "showing Plasma desktop Neal Frazier Tech"
    current = [c for c in calls if c[3].endswith(".current")]
    assert current[-1][-1] == "uid-Neal Frazier Tech"
    assert not any(c[3].endswith(".createDesktop") for c in calls)
    assert all("setCurrent" not in c[3] for c in calls)


def test_cli_list_and_loopback_board(tmp_path):
    env = {
        **os.environ,
        "ZOTH_WORKSPACES_HOME": str(tmp_path),
        "ZOTH_WORKSPACES_ACTOR": "zoth",
        "ZOTH_WORKSPACES_NO_KWIN": "1",
        "ZOTH_VAULT_URL": "http://127.0.0.1:9",
        "ZOTH_REALITY_MODE_FILE": str(tmp_path / "current_mode"),
        "XDG_RUNTIME_DIR": str(tmp_path / "run"),
        "PATH": "/usr/bin:/bin",
    }
    (tmp_path / "run").mkdir()
    listed = subprocess.run(
        ["python3", str(OVERSEER), "list"],
        capture_output=True, text=True, env=env, timeout=20,
    )
    assert listed.returncode == 0, listed.stderr
    payload = json.loads(listed.stdout)
    assert len(payload["workspaces"]) == 8

    mod = _load(tmp_path)
    token = "board-token"
    httpd = mod._Board(token)
    thread_started = False
    import threading
    thread = threading.Thread(target=httpd.serve_forever, daemon=True)
    thread.start()
    thread_started = True
    try:
        host, port = httpd.server_address
        page = urllib.request.urlopen(f"http://{host}:{port}/", timeout=5)
        html = page.read().decode("utf-8")
        assert "ZOTH" in html and "WORKSPACES" in html
        req = urllib.request.Request(
            f"http://{host}:{port}/api/state",
            headers={"X-Zoth-Token": token},
        )
        body = json.loads(urllib.request.urlopen(req, timeout=5).read().decode("utf-8"))
        assert body["actor"] == "zoth"
        denied = urllib.request.Request(f"http://{host}:{port}/api/state")
        with pytest.raises(urllib.error.HTTPError) as caught:
            urllib.request.urlopen(denied, timeout=5)
        assert caught.value.code == 403
    finally:
        if thread_started:
            httpd.shutdown()
