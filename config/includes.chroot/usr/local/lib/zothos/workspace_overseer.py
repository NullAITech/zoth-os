#!/usr/bin/env python3
"""ZothOS workspace overseer.

Each workspace is a Plasma desktop plus a private folder. The board creates
a desktop when that name is new, and Jump shows it. A workspace can also keep
an interactive background, the apps pinned on the bottom bar, and apps that
stay off that desktop. A seal stores the private folder as AES-256-GCM
ciphertext when you leave it. A sealed passphrase and other workspace
passwords can be kept in Zoth Vault. EnvGuard checks the open folder for
secrets left in env files.

The allow list is enforced here. The vault file is mode 0600. Another account
cannot read it unless the store itself is placed where that account can read.
A program running as you can read a workspace while it is open. Switching away
seals it again. Existing projects outside the private folder are not moved.
"""

from __future__ import annotations

import argparse
import getpass
import hashlib
import hmac
import io
import json
import os
import re
import secrets
import shutil
import subprocess
import sys
import tarfile
import threading
import time
import urllib.error
import urllib.request
import webbrowser
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import quote, urlparse

from cryptography.hazmat.primitives.ciphers.aead import AESGCM

SCRYPT_N = 2**14
SCRYPT_R = 8
SCRYPT_P = 1
SCRYPT_DKLEN = 32
SALT_BYTES = 16
MIN_PASSPHRASE = 8
MAX_PASSPHRASE = 128
MAGIC = b"ZWS1"
NONCE_BYTES = 12

DEFAULT_NAMES = [
    "Forge",
    "Studio",
    "WebGen",
    "Memory",
    "Agents",
    "Comms",
    "Ops",
    "Sanctum",
]

GOLD = "#D4AF37"
BG = "#0B0F17"
CARD = "#12141C"
FIELD = "#1A1D27"
TEXT = "#E8E4D9"
MUTED = "#9A9488"
FAIL = "#C45C5C"
OK = "#7DCEA0"
HAIR = "#2A261C"

# Interactive wallpaper modes. Classics are the original four scenes. The
# hermetic rooms come from hermetic_realities when that module is present.
CLASSIC_BACKGROUNDS = (
    ("gold", "Gold"),
    ("ghost", "Ghost"),
    ("matrix", "Matrix"),
    ("incognito", "Incognito"),
)
_LAUNCHER_OK = re.compile(r"[A-Za-z0-9][A-Za-z0-9_.@+-]{0,80}\.desktop")
_PREFERRED_OK = {"browser", "filemanager", "mailer"}
_look_lock = threading.RLock()


class WorkspaceError(Exception):
    pass


def _now() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat()


def actor() -> str:
    name = os.environ.get("ZOTH_WORKSPACES_ACTOR") or getpass.getuser()
    name = name.strip()
    if not name or not re.fullmatch(r"[A-Za-z0-9_][A-Za-z0-9_.-]{0,31}", name):
        raise WorkspaceError("actor name is not a local account name")
    return name


def home_dir() -> Path:
    raw = os.environ.get("ZOTH_WORKSPACES_HOME") or os.path.expanduser("~")
    return Path(raw)


def state_root() -> Path:
    root = home_dir() / ".local" / "share" / "zothos" / "workspaces"
    root.mkdir(parents=True, exist_ok=True)
    os.chmod(root, 0o700)
    return root


def registry_path() -> Path:
    path = home_dir() / ".config" / "zothos" / "workspaces.json"
    path.parent.mkdir(parents=True, exist_ok=True)
    os.chmod(path.parent, 0o700)
    return path


def _slug(name: str) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", name.strip().lower()).strip("-")
    if not slug or not re.fullmatch(r"[a-z0-9][a-z0-9-]{0,40}", slug):
        raise WorkspaceError("workspace name needs letters or digits")
    return slug


def _read_json(path: Path, default):
    if not path.is_file():
        return default
    return json.loads(path.read_text(encoding="utf-8"))


def _write_json(path: Path, payload: dict, mode: int = 0o600) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + ".tmp")
    data = (json.dumps(payload, indent=2) + "\n").encode("utf-8")
    fd = os.open(tmp, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, mode)
    try:
        os.write(fd, data)
        os.fchmod(fd, mode)
    finally:
        os.close(fd)
    os.replace(tmp, path)
    os.chmod(path, mode)


def _ws_dir(ws_id: str) -> Path:
    if not re.fullmatch(r"[a-z0-9][a-z0-9-]{0,40}", ws_id):
        raise WorkspaceError("unknown workspace")
    return state_root() / ws_id


def load_registry() -> dict:
    reg = _read_json(registry_path(), None)
    if not isinstance(reg, dict) or "order" not in reg:
        reg = {"version": 1, "current": None, "order": []}
        _write_json(registry_path(), reg)
    return reg


def save_registry(reg: dict) -> None:
    reg["version"] = 1
    _write_json(registry_path(), reg)


def _meta_path(ws_id: str) -> Path:
    return _ws_dir(ws_id) / "meta.json"


def load_meta(ws_id: str) -> dict:
    path = _meta_path(ws_id)
    if not path.is_file():
        raise WorkspaceError(f"no workspace {ws_id}")
    meta = json.loads(path.read_text(encoding="utf-8"))
    if meta.get("id") != ws_id:
        raise WorkspaceError("workspace record does not match its folder")
    return meta


def save_meta(meta: dict) -> None:
    folder = _ws_dir(meta["id"])
    folder.mkdir(parents=True, exist_ok=True)
    os.chmod(folder, 0o700)
    _write_json(folder / "meta.json", meta)


def _members(meta: dict) -> list[str]:
    owner = meta.get("owner") or ""
    extra = [m for m in meta.get("members") or [] if m and m != owner]
    return [owner, *extra] if owner else extra


def allowed(meta: dict, who: str | None = None) -> bool:
    who = who or actor()
    return who in _members(meta)


def require_allowed(meta: dict) -> None:
    if not allowed(meta):
        raise WorkspaceError("this account is not allowed to open that workspace")


def require_owner(meta: dict) -> None:
    if actor() != meta.get("owner"):
        raise WorkspaceError("only the workspace owner can change its allow list")


def _derive(passphrase: str, kdf: dict) -> bytes:
    if len(passphrase) < MIN_PASSPHRASE or len(passphrase) > MAX_PASSPHRASE:
        raise WorkspaceError(
            f"passphrase must be {MIN_PASSPHRASE} to {MAX_PASSPHRASE} characters"
        )
    return hashlib.scrypt(
        passphrase.encode("utf-8"),
        salt=bytes.fromhex(kdf["salt"]),
        n=int(kdf.get("n", SCRYPT_N)),
        r=int(kdf.get("r", SCRYPT_R)),
        p=int(kdf.get("p", SCRYPT_P)),
        dklen=int(kdf.get("dklen", SCRYPT_DKLEN)),
    )


def _new_kdf() -> dict:
    return {
        "kdf": "scrypt",
        "n": SCRYPT_N,
        "r": SCRYPT_R,
        "p": SCRYPT_P,
        "dklen": SCRYPT_DKLEN,
        "salt": os.urandom(SALT_BYTES).hex(),
    }


def _session_key_path(ws_id: str) -> Path:
    runtime = os.environ.get("XDG_RUNTIME_DIR")
    base = Path(runtime) if runtime else state_root() / "session"
    folder = base / "zoth-workspaces"
    folder.mkdir(parents=True, exist_ok=True)
    os.chmod(folder, 0o700)
    return folder / f"{ws_id}.key"


def _store_session_key(ws_id: str, key: bytes) -> None:
    path = _session_key_path(ws_id)
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    try:
        os.write(fd, key)
        os.fchmod(fd, 0o600)
    finally:
        os.close(fd)


def _read_session_key(ws_id: str) -> bytes | None:
    path = _session_key_path(ws_id)
    if not path.is_file():
        return None
    key = path.read_bytes()
    if len(key) != SCRYPT_DKLEN:
        return None
    return key


def _drop_session_key(ws_id: str) -> None:
    path = _session_key_path(ws_id)
    if path.is_file():
        size = path.stat().st_size
        with path.open("r+b") as handle:
            handle.write(os.urandom(size or 1))
        path.unlink()


def _open_dir(ws_id: str) -> Path:
    return _ws_dir(ws_id) / "open"


def _vault_path(ws_id: str) -> Path:
    return _ws_dir(ws_id) / "vault.bin"


def _private_note(name: str) -> str:
    return (
        f"Private folder for the {name} workspace.\n"
        "Files in this folder are sealed when you leave, if the workspace is locked.\n"
        "The overseer refuses other accounts on the allow list check.\n"
        "A program running as you can read this folder while it is open.\n"
        "Projects outside this folder are left where they are.\n"
    )


def _pack_open(ws_id: str) -> bytes:
    folder = _open_dir(ws_id)
    buf = io.BytesIO()
    with tarfile.open(fileobj=buf, mode="w") as tar:
        if folder.is_dir():
            for path in sorted(folder.rglob("*")):
                if path.is_symlink():
                    raise WorkspaceError("symlinks are refused inside a sealed workspace")
                rel = path.relative_to(folder).as_posix()
                if ".." in Path(rel).parts:
                    raise WorkspaceError("workspace path refused")
                tar.add(path, arcname=rel, recursive=False)
    return buf.getvalue()


def _encrypt(key: bytes, plaintext: bytes) -> bytes:
    nonce = os.urandom(NONCE_BYTES)
    sealed = AESGCM(key).encrypt(nonce, plaintext, MAGIC)
    return MAGIC + nonce + sealed


def _decrypt(key: bytes, blob: bytes) -> bytes:
    if not blob.startswith(MAGIC) or len(blob) < len(MAGIC) + NONCE_BYTES + 16:
        raise WorkspaceError("vault header is not a Zoth workspace seal")
    nonce = blob[len(MAGIC):len(MAGIC) + NONCE_BYTES]
    try:
        return AESGCM(key).decrypt(nonce, blob[len(MAGIC) + NONCE_BYTES:], MAGIC)
    except Exception as exc:
        raise WorkspaceError("passphrase did not open this workspace") from exc


def _wipe_tree(folder: Path) -> None:
    if not folder.exists():
        return
    for path in sorted(folder.rglob("*"), reverse=True):
        if path.is_symlink():
            path.unlink()
            continue
        if path.is_file():
            size = path.stat().st_size
            with path.open("r+b") as handle:
                remaining = size
                while remaining > 0:
                    chunk = min(remaining, 1024 * 1024)
                    handle.write(os.urandom(chunk))
                    remaining -= chunk
            path.unlink()
        elif path.is_dir():
            path.rmdir()
    if folder.exists():
        folder.rmdir()


def _extract(plaintext: bytes, dest: Path) -> None:
    dest.mkdir(parents=True, exist_ok=True)
    os.chmod(dest, 0o700)
    with tarfile.open(fileobj=io.BytesIO(plaintext), mode="r") as tar:
        for member in tar.getmembers():
            if member.issym() or member.islnk() or member.isdev() or member.isfifo():
                raise WorkspaceError("vault contains a link or device node")
            name = member.name
            if name.startswith("/") or ".." in Path(name).parts:
                raise WorkspaceError("vault path refused")
            target = (dest / name).resolve()
            if os.path.commonpath([str(dest.resolve()), str(target)]) != str(dest.resolve()):
                raise WorkspaceError("vault path refused")
            if member.isdir():
                target.mkdir(parents=True, exist_ok=True)
                os.chmod(target, 0o700)
            elif member.isfile():
                target.parent.mkdir(parents=True, exist_ok=True)
                src = tar.extractfile(member)
                if src is None:
                    continue
                data = src.read()
                fd = os.open(target, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
                try:
                    os.write(fd, data)
                finally:
                    os.close(fd)
            else:
                raise WorkspaceError("vault member type refused")


_KWIN = "org.kde.KWin"
_KWIN_PATH = "/VirtualDesktopManager"
_KWIN_DESKTOPS = "org.kde.KWin.VirtualDesktopManager"


def _kwin_off() -> bool:
    return os.environ.get("ZOTH_WORKSPACES_NO_KWIN") == "1"


def _qdbus() -> str | None:
    if _kwin_off():
        return None
    return shutil.which("qdbus6") or shutil.which("qdbus")


def _kwin_desktops() -> list[tuple[int, str, str]]:
    qdbus = _qdbus()
    if not qdbus:
        return []
    try:
        out = subprocess.check_output(
            [qdbus, "--literal", _KWIN, _KWIN_PATH, f"{_KWIN_DESKTOPS}.desktops"],
            text=True, stderr=subprocess.DEVNULL, timeout=3,
        )
    except (subprocess.SubprocessError, OSError):
        return []
    found = re.findall(r'\(uss\)\s+(\d+),\s+"([^"]+)",\s+"([^"]*)"', out)
    return [(int(pos), uid, name) for pos, uid, name in found]


def _kwin_invoke(member: str, *args: str) -> None:
    qdbus = _qdbus()
    if not qdbus:
        raise OSError("qdbus is not available")
    subprocess.check_call(
        [qdbus, _KWIN, _KWIN_PATH, f"{_KWIN_DESKTOPS}.{member}", *args],
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=3,
    )


def ensure_plasma_desktop(name: str) -> int | None:
    """Create a Plasma desktop with this name when KWin has none. Does not switch."""
    if not name or _kwin_off() or not _qdbus():
        return None
    found = _kwin_desktops()
    match = next((item for item in found if item[2] == name), None)
    if match is None:
        try:
            _kwin_invoke("createDesktop", str(len(found)), name)
        except (subprocess.SubprocessError, OSError):
            return None
        found = _kwin_desktops()
        if not any(item[2] == name for item in found):
            time.sleep(0.2)
            found = _kwin_desktops()
        match = next((item for item in found if item[2] == name), None)
    if match is None:
        return None
    return match[0] + 1


def switch_desktop(name: str) -> tuple[str, int | None]:
    """Show the Plasma desktop with this name.

    KWin exposes `current` as a property. There is no setCurrent method.
    Returns the status line and the 1-based desktop number.
    """
    if _kwin_off():
        return "desktop switch skipped (no KWin in this session)", None
    number = ensure_plasma_desktop(name)
    if number is None:
        return "Plasma desktop was not switched; the workspace record is current", None
    found = _kwin_desktops()
    match = next((item for item in found if item[2] == name), None)
    if match is None:
        return "Plasma desktop was not switched; the workspace record is current", None
    try:
        _kwin_invoke("current", match[1])
    except (subprocess.SubprocessError, OSError):
        return "Plasma desktop was not switched; the workspace record is current", None
    return f"showing Plasma desktop {name}", number


def _remember_desktop(ws_id: str, number: int | None) -> None:
    if number is None:
        return
    meta = load_meta(ws_id)
    if meta.get("desktop") == number:
        return
    meta["desktop"] = number
    save_meta(meta)


def sync_plasma_desktops() -> None:
    """Give every saved workspace a Plasma desktop. Leaves the current desktop alone."""
    if _kwin_off() or not _qdbus():
        return
    ensure_seed()
    for ws_id in load_registry()["order"]:
        try:
            meta = load_meta(ws_id)
        except WorkspaceError:
            continue
        _remember_desktop(ws_id, ensure_plasma_desktop(meta["name"]))


def reality_choices() -> list[dict]:
    rows = [{"id": item_id, "name": name} for item_id, name in CLASSIC_BACKGROUNDS]
    seen = {row["id"] for row in rows}
    try:
        import hermetic_realities as hr
    except ImportError:
        lib = str(Path(__file__).resolve().parent)
        if lib not in sys.path:
            sys.path.insert(0, lib)
        import hermetic_realities as hr
    for item in hr.REALITIES:
        if item["id"] in seen:
            continue
        rows.append({"id": item["id"], "name": item["name"]})
        seen.add(item["id"])
    return rows


def _known_backgrounds() -> set[str]:
    return {row["id"] for row in reality_choices()}


def _app_list(value) -> list[str]:
    if isinstance(value, str):
        parts = re.split(r"[\n,]", value)
    elif isinstance(value, list):
        parts = [str(item) for item in value]
    else:
        raise WorkspaceError("app list refused")
    cleaned = []
    for raw in parts:
        item = str(raw).strip()
        if not item:
            continue
        if item.startswith("preferred://"):
            kind = item.split("://", 1)[1]
            if kind not in _PREFERRED_OK:
                raise WorkspaceError("preferred app must be browser, filemanager, or mailer")
            norm = item
        else:
            if item.startswith("applications:"):
                item = item.split(":", 1)[1]
            if not _LAUNCHER_OK.fullmatch(item):
                raise WorkspaceError("app id must be a desktop file name")
            if item in {"plasmashell.desktop", "org.kde.plasmashell.desktop"}:
                raise WorkspaceError("that app stays available")
            norm = "applications:" + item
        if norm not in cleaned:
            cleaned.append(norm)
    if len(cleaned) > 24:
        raise WorkspaceError("too many apps")
    return cleaned


def _show_app(entry: str) -> str:
    if entry.startswith("applications:"):
        return entry.split(":", 1)[1]
    return entry


def _launcher_stem(entry: str) -> str:
    if entry.startswith("applications:") and entry.endswith(".desktop"):
        return entry.split(":", 1)[1][: -len(".desktop")]
    if entry.startswith("preferred://"):
        kind = entry.split("://", 1)[1]
        mime = {
            "browser": "x-scheme-handler/https",
            "filemanager": "inode/directory",
            "mailer": "x-scheme-handler/mailto",
        }.get(kind)
        if not mime or _kwin_off():
            return ""
        try:
            out = subprocess.check_output(
                ["xdg-mime", "query", "default", mime],
                text=True, stderr=subprocess.DEVNULL, timeout=2,
            ).strip()
        except (subprocess.SubprocessError, OSError):
            return ""
        if out.endswith(".desktop"):
            return out[: -len(".desktop")]
    return ""


def _bar_launchers(meta: dict, reg: dict) -> list[str]:
    """Pins for this workspace, with hidden apps removed. Empty pins use the saved bar."""
    pins = list(meta.get("pins") or [])
    hidden = set(meta.get("hidden") or [])
    base = pins if pins else list(reg.get("panel_pins") or [])
    return [item for item in base if item not in hidden]


def _kwin_current() -> str:
    qdbus = _qdbus()
    if not qdbus:
        return ""
    try:
        return subprocess.check_output(
            [qdbus, _KWIN, _KWIN_PATH, f"{_KWIN_DESKTOPS}.current"],
            text=True, stderr=subprocess.DEVNULL, timeout=3,
        ).strip()
    except (subprocess.SubprocessError, OSError):
        return ""


def _plasma(script: str) -> str:
    qdbus = _qdbus()
    if not qdbus:
        raise OSError("qdbus is not available")
    return subprocess.check_output(
        [qdbus, "org.kde.plasmashell", "/PlasmaShell", "org.kde.PlasmaShell.evaluateScript", script],
        text=True, stderr=subprocess.DEVNULL, timeout=4,
    )


def _reality_mode_path() -> Path:
    override = os.environ.get("ZOTH_REALITY_MODE_FILE", "").strip()
    if override:
        return Path(override)
    return Path.home() / ".config" / "zothos" / "current_mode"


def _publish_reality(mode: str) -> bool:
    """The live wallpaper polls the cursor daemon, which reads this file."""
    if mode not in _known_backgrounds():
        return False
    path = _reality_mode_path()
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        tmp = path.with_name(path.name + ".tmp")
        tmp.write_text(mode + "\n", encoding="utf-8")
        os.chmod(tmp, 0o644)
        os.replace(tmp, path)
    except OSError:
        return False
    return True


def _apply_background(mode: str) -> bool:
    if mode not in _known_backgrounds():
        return False
    published = _publish_reality(mode)
    script = """
var mode = %s;
var all = desktops();
var changed = 0;
for (var i = 0; i < all.length; i++) {
    var d = all[i];
    if (d.wallpaperPlugin !== "org.zothos.interactive") d.wallpaperPlugin = "org.zothos.interactive";
    d.currentConfigGroup = ["Wallpaper", "org.zothos.interactive", "General"];
    d.writeConfig("realityMode", mode);
    if (typeof d.reloadConfig === "function") d.reloadConfig();
    changed++;
}
print(String(changed));
""" % json.dumps(mode)
    try:
        _plasma(script)
    except (subprocess.SubprocessError, OSError):
        return published
    return True


def _read_launchers() -> list[str]:
    script = r"""
var found = "";
var all = panels();
for (var i = 0; i < all.length; i++) {
    var widgets = [];
    try { widgets = all[i].widgets(); } catch (e) { widgets = []; }
    for (var w = 0; w < widgets.length; w++) {
        if (widgets[w].type !== "org.kde.plasma.icontasks") continue;
        widgets[w].currentConfigGroup = ["General"];
        var current = "";
        try { current = String(widgets[w].readConfig("launchers") || ""); } catch (e2) { current = ""; }
        if (current) { found = current; break; }
    }
    if (found) break;
}
print(found);
"""
    try:
        out = _plasma(script)
    except (subprocess.SubprocessError, OSError):
        return []
    line = ""
    for part in out.splitlines():
        if "applications:" in part or "preferred://" in part:
            line = part.strip()
    if not line:
        return []
    try:
        return _app_list(line.split(","))
    except WorkspaceError:
        return []


def _write_launchers(launchers: list[str]) -> bool:
    script = """
var wanted = %s;
var all = panels();
var wrote = 0;
for (var i = 0; i < all.length; i++) {
    var widgets = [];
    try { widgets = all[i].widgets(); } catch (e) { widgets = []; }
    for (var w = 0; w < widgets.length; w++) {
        if (widgets[w].type !== "org.kde.plasma.icontasks") continue;
        widgets[w].currentConfigGroup = ["General"];
        widgets[w].writeConfig("launchers", wanted.join(","));
        widgets[w].writeConfig("showOnlyCurrentDesktop", true);
        wrote++;
    }
}
print(String(wrote));
""" % json.dumps(launchers)
    try:
        _plasma(script)
    except (subprocess.SubprocessError, OSError):
        return False
    return True


_HIDE_JS = r"""
var here = workspace.currentDesktop;
var moved = 0;
var list = workspace.windowList ? workspace.windowList() : workspace.clientList();
for (var i = 0; i < list.length; i++) {
    var win = list[i];
    var file = "";
    var cls = "";
    try { file = String(win.desktopFileName || ""); } catch (e) { file = ""; }
    try { cls = String(win.resourceClass || ""); } catch (e2) { cls = ""; }
    if (!hidden[file] && !hidden[cls]) continue;
    if (file === "plasmashell" || cls === "plasmashell") continue;
    var desks = win.desktops || [];
    var keep = [];
    var onHere = false;
    for (var d = 0; d < desks.length; d++) {
        if (here && desks[d] && desks[d].id === here.id) onHere = true;
        else if (desks[d]) keep.push(desks[d]);
    }
    if (!onHere) continue;
    if (!keep.length) {
        var all = workspace.desktops || [];
        for (var k = 0; k < all.length; k++) {
            if (!here || all[k].id !== here.id) { keep = [all[k]]; break; }
        }
    }
    if (keep.length) {
        win.desktops = keep;
        moved++;
    }
}
print("ZOTHHIDE " + moved);
"""


def _hide_windows(hidden: list[str]) -> bool:
    stems = {}
    for entry in hidden:
        stem = _launcher_stem(entry)
        if stem and stem not in {"plasmashell", "kwin", "kwin_wayland"}:
            stems[stem] = True
    if not stems:
        return False
    qdbus = _qdbus()
    if not qdbus:
        return False
    runtime = Path(os.environ.get("XDG_RUNTIME_DIR") or "/tmp") / "zoth-workspaces"
    runtime.mkdir(parents=True, exist_ok=True)
    os.chmod(runtime, 0o700)
    path = runtime / "hide.js"
    path.write_text("var hidden = " + json.dumps(stems) + ";\n" + _HIDE_JS, encoding="utf-8")
    os.chmod(path, 0o600)
    plugin = "zoth-workspace-hide"
    try:
        subprocess.call(
            [qdbus, _KWIN, "/Scripting", "org.kde.kwin.Scripting.unloadScript", plugin],
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=3,
        )
        idx = subprocess.check_output(
            [qdbus, _KWIN, "/Scripting", "org.kde.kwin.Scripting.loadScript", str(path), plugin],
            text=True, stderr=subprocess.DEVNULL, timeout=3,
        ).strip()
        if not idx.isdigit():
            return False
        subprocess.check_call(
            [qdbus, _KWIN, f"/Scripting/Script{idx}", "org.kde.kwin.Script.run"],
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=3,
        )
        time.sleep(0.15)
        subprocess.call(
            [qdbus, _KWIN, "/Scripting", "org.kde.kwin.Scripting.unloadScript", plugin],
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, timeout=3,
        )
    except (subprocess.SubprocessError, OSError):
        return False
    return True


def _remember_panel(reg: dict) -> None:
    if reg.get("panel_pins"):
        return
    live = _read_launchers()
    if not live:
        return
    reg["panel_pins"] = live
    save_registry(reg)


def apply_workspace_look(meta: dict) -> str:
    """Apply this workspace's background, bar pins, and hidden apps."""
    if _kwin_off():
        return "look skipped (no KWin in this session)"
    background = str(meta.get("background") or "")
    pins = list(meta.get("pins") or [])
    hidden = list(meta.get("hidden") or [])
    if not background and not pins and not hidden:
        return "workspace look unchanged"
    parts = []
    if background:
        parts.append(f"background {background}" if _apply_background(background) else "background unchanged")
    if pins or hidden:
        reg = load_registry()
        _remember_panel(reg)
        reg = load_registry()
        shown = _bar_launchers(meta, reg)
        if shown or pins:
            parts.append("bar updated" if _write_launchers(shown) else "bar unchanged")
        else:
            parts.append("bar unchanged")
        if hidden and _hide_windows(hidden):
            parts.append("hidden apps left this desktop")
    return ", ".join(parts) if parts else "workspace look unchanged"


def _meta_for_desktop_name(name: str) -> dict | None:
    if not name:
        return None
    for ws_id in load_registry()["order"]:
        try:
            meta = load_meta(ws_id)
        except WorkspaceError:
            continue
        if meta.get("name") == name:
            return meta
    return None


def _live_desktop_name() -> str:
    uid = _kwin_current()
    if not uid:
        return ""
    for _pos, item_uid, name in _kwin_desktops():
        if item_uid == uid:
            return name
    return ""


def set_workspace_scene(ws_id: str, background, pins, hidden) -> dict:
    with _look_lock:
        meta = load_meta(ws_id)
        require_allowed(meta)
        bg = str(meta.get("background") or "")
        kept_pins = list(meta.get("pins") or [])
        kept_hidden = list(meta.get("hidden") or [])
        if background is not None:
            bg = str(background).strip().lower()
            if bg and bg not in _known_backgrounds():
                raise WorkspaceError("unknown background")
        if pins is not None:
            kept_pins = _app_list(pins)
        if hidden is not None:
            kept_hidden = _app_list(hidden)
        meta["background"] = bg
        meta["pins"] = kept_pins
        meta["hidden"] = kept_hidden
        save_meta(meta)
        if _live_desktop_name() == meta.get("name"):
            note = apply_workspace_look(meta)
        else:
            note = "Saved. Jump shows this background, bar, and hidden apps."
        row = list_workspaces()
        row["look"] = note
        return row


def _watch_desktops(stop: threading.Event) -> None:
    seen = _kwin_current()
    while not stop.wait(1.0):
        try:
            uid = _kwin_current()
            if not uid or uid == seen:
                continue
            seen = uid
            name = ""
            for _pos, item_uid, item_name in _kwin_desktops():
                if item_uid == uid:
                    name = item_name
                    break
            meta = _meta_for_desktop_name(name)
            if meta is None:
                continue
            with _look_lock:
                apply_workspace_look(meta)
        except (WorkspaceError, OSError, subprocess.SubprocessError):
            continue


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


def _zvault_base() -> str:
    raw = os.environ.get("ZOTH_VAULT_URL", "http://127.0.0.1:8787").rstrip("/")
    parsed = urlparse(raw)
    host = (parsed.hostname or "").lower()
    if parsed.scheme != "http" or host not in {"127.0.0.1", "localhost"}:
        raise WorkspaceError("Zoth Vault stays on this machine")
    return raw


def _zvault_token() -> str:
    runtime = os.environ.get("XDG_RUNTIME_DIR")
    if runtime and Path(runtime).is_dir():
        path = Path(runtime) / "zoth-vault" / "session"
    else:
        path = Path.home() / ".cache" / "zoth-vault" / "session"
    if not path.is_file():
        return ""
    try:
        text = path.read_text(encoding="utf-8").strip()
    except OSError:
        return ""
    if text.startswith("{"):
        try:
            token = json.loads(text).get("token") or ""
        except json.JSONDecodeError:
            return ""
        return str(token)
    return text


def zvault_request(method: str, path: str, data: dict | None = None, token: str = "") -> tuple[int, object]:
    url = _zvault_base() + path
    body = None
    headers = {"User-Agent": "ZothWorkspaces/1"}
    if data is not None:
        headers["Content-Type"] = "application/json"
        body = json.dumps(data).encode("utf-8")
    if token:
        headers["Authorization"] = "Bearer " + token
    req = urllib.request.Request(url, data=body, headers=headers, method=method)
    opener = urllib.request.build_opener(_NoRedirect)
    try:
        with opener.open(req, timeout=2.0) as resp:
            raw = resp.read().decode("utf-8")
            if not raw:
                return resp.status, {}
            try:
                return resp.status, json.loads(raw)
            except json.JSONDecodeError:
                return resp.status, {}
    except urllib.error.HTTPError as exc:
        try:
            payload = json.loads(exc.read().decode("utf-8"))
        except (json.JSONDecodeError, OSError):
            payload = {}
        return exc.code, payload
    except (urllib.error.URLError, TimeoutError, OSError):
        return 0, {}


def zvault_catalog() -> dict:
    """Loopback vault state. Labels are workspace entries only. Values stay in the vault."""
    try:
        _zvault_base()
    except WorkspaceError:
        return {"up": False, "unlocked": False, "labels": {}}
    code, status = zvault_request("GET", "/v1/status")
    if code != 200 or not isinstance(status, dict):
        return {"up": False, "unlocked": False, "labels": {}}
    token = _zvault_token()
    unlocked = False
    labels: dict[str, str] = {}
    if token:
        scode, sess = zvault_request("GET", "/v1/session", token=token)
        unlocked = scode == 200 and isinstance(sess, dict) and sess.get("ok") is True
    if unlocked:
        kcode, keys = zvault_request("GET", "/v1/keys", token=token)
        if kcode == 200 and isinstance(keys, list):
            for item in keys:
                if not isinstance(item, dict):
                    continue
                label = str(item.get("label") or "")
                if label.startswith("zoth.workspace.") and item.get("id"):
                    labels[label] = str(item["id"])
    return {"up": True, "unlocked": unlocked, "labels": labels}


def _ws_label(ws_id: str, kind: str) -> str:
    return f"zoth.workspace.{ws_id}.{kind}"


def zvault_get(label: str) -> str:
    catalog = zvault_catalog()
    key_id = catalog["labels"].get(label)
    if not catalog["unlocked"] or not key_id:
        return ""
    code, obj = zvault_request("GET", "/v1/keys/" + quote(key_id, safe=""), token=_zvault_token())
    if code != 200 or not isinstance(obj, dict):
        return ""
    return str(obj.get("secret") or "")


def zvault_store(label: str, secret: str, env_name: str) -> bool:
    catalog = zvault_catalog()
    if not catalog["unlocked"] or not secret:
        return False
    payload = {
        "provider": "custom",
        "label": label,
        "secret": secret,
        "tags": ["zoth-workspace"],
        "favorite": False,
        "env": env_name,
    }
    existing = catalog["labels"].get(label)
    if existing:
        payload["id"] = existing
    code, _res = zvault_request("POST", "/v1/keys", data=payload, token=_zvault_token())
    return code in (200, 201)


def zvault_delete(label: str) -> bool:
    catalog = zvault_catalog()
    key_id = catalog["labels"].get(label)
    if not catalog["unlocked"] or not key_id:
        return False
    code, _res = zvault_request("DELETE", "/v1/keys/" + quote(key_id, safe=""), token=_zvault_token())
    return code == 200


def _remember_passphrase(ws_id: str, passphrase: str) -> bool:
    if not passphrase:
        return False
    env_name = "ZOTH_WS_" + ws_id.upper().replace("-", "_") + "_PASSPHRASE"
    if not zvault_store(_ws_label(ws_id, "passphrase"), passphrase, env_name):
        return False
    meta = load_meta(ws_id)
    meta["vault_passphrase"] = True
    save_meta(meta)
    return True


def _secret_name(name: str) -> str:
    cleaned = str(name or "").strip()
    if not re.fullmatch(r"[A-Za-z][A-Za-z0-9_-]{0,31}", cleaned):
        raise WorkspaceError("password name needs a letter, then letters, digits, or dashes")
    if cleaned.lower() == "passphrase":
        raise WorkspaceError("the seal passphrase has its own place in Zoth Vault")
    return cleaned


def put_workspace_secret(ws_id: str, name: str, value: str) -> dict:
    meta = load_meta(ws_id)
    require_allowed(meta)
    secret_name = _secret_name(name)
    secret = str(value or "")
    if not secret or len(secret) > 4096:
        raise WorkspaceError("that password is empty or too long")
    env_name = "ZOTH_WS_" + ws_id.upper().replace("-", "_") + "_" + secret_name.upper().replace("-", "_")
    if not zvault_store(_ws_label(ws_id, secret_name), secret, env_name):
        raise WorkspaceError("Zoth Vault did not store that password. Unlock it with zoth-vault unlock.")
    row = list_workspaces()
    row["look"] = f"{secret_name} is in Zoth Vault"
    return row


def forget_workspace_secret(ws_id: str, name: str) -> dict:
    meta = load_meta(ws_id)
    require_allowed(meta)
    kind = "passphrase" if str(name).strip().lower() == "passphrase" else _secret_name(name)
    if not zvault_delete(_ws_label(ws_id, kind)):
        raise WorkspaceError("Zoth Vault did not remove that password")
    if kind == "passphrase":
        stored = load_meta(ws_id)
        stored["vault_passphrase"] = False
        save_meta(stored)
    row = list_workspaces()
    row["look"] = "Removed from Zoth Vault"
    return row


def _redact_scan(data: dict) -> dict:
    findings = []
    for item in data.get("findings") or []:
        if not isinstance(item, dict):
            continue
        file_name = str(item.get("file") or "")
        if "/" in file_name or "\\" in file_name or ".." in file_name:
            file_name = Path(file_name).name
        findings.append({
            "severity": str(item.get("severity") or ""),
            "line": item.get("line") or item.get("line_number") or "",
            "file": file_name,
            "kind": str(item.get("name") or item.get("secret_type") or ""),
        })
    metrics = data.get("metrics") if isinstance(data.get("metrics"), dict) else {}
    return {
        "score": data.get("score"),
        "grade": data.get("grade") or "",
        "passed": bool(data.get("passed")),
        "files": data.get("scanned_files_count") or 0,
        "counts": {
            "critical": metrics.get("critical_count") or 0,
            "high": metrics.get("high_count") or 0,
            "medium": metrics.get("medium_count") or 0,
            "low": metrics.get("low_count") or 0,
        },
        "findings": findings[:12],
    }


def scan_workspace(ws_id: str) -> dict:
    """EnvGuard reads env files in the open folder and reports kinds, not secret values."""
    meta = load_meta(ws_id)
    require_allowed(meta)
    folder = _open_dir(ws_id)
    if not folder.is_dir() or folder.is_symlink():
        raise WorkspaceError("open the workspace before checking it")
    root = state_root().resolve()
    resolved = folder.resolve()
    if os.path.commonpath([str(root), str(resolved)]) != str(root):
        raise WorkspaceError("refused")
    binary = shutil.which("envguard-secrets-vault") or "/usr/local/bin/envguard-secrets-vault"
    if not Path(binary).is_file():
        raise WorkspaceError("EnvGuard is not installed")
    try:
        proc = subprocess.run(
            [binary, "scan", str(resolved), "--json"],
            capture_output=True, text=True, timeout=25, check=False,
        )
    except (subprocess.SubprocessError, OSError) as exc:
        raise WorkspaceError("EnvGuard did not finish") from exc
    raw = proc.stdout or ""
    start = raw.find("{")
    if start < 0:
        raise WorkspaceError("EnvGuard did not finish")
    try:
        payload = json.loads(raw[start:])
    except json.JSONDecodeError as exc:
        raise WorkspaceError("EnvGuard did not finish") from exc
    if not isinstance(payload, dict):
        raise WorkspaceError("EnvGuard did not finish")
    report = _redact_scan(payload)
    row = list_workspaces()
    row["scan"] = report
    grade = report["grade"] or "A"
    if report["findings"]:
        row["look"] = f"EnvGuard grade {grade}. Secrets are in env files in the open folder."
    else:
        row["look"] = f"EnvGuard grade {grade}. No env secrets in the open folder."
    return row


def ensure_seed() -> None:
    reg = load_registry()
    if reg["order"]:
        return
    who = actor()
    for index, name in enumerate(DEFAULT_NAMES, start=1):
        ws_id = _slug(name)
        folder = _ws_dir(ws_id)
        open_dir = folder / "open"
        open_dir.mkdir(parents=True, exist_ok=True)
        os.chmod(folder, 0o700)
        os.chmod(open_dir, 0o700)
        note = open_dir / "README.txt"
        if not note.exists():
            note.write_text(_private_note(name), encoding="utf-8")
            os.chmod(note, 0o600)
        save_meta({
            "id": ws_id,
            "name": name,
            "owner": who,
            "members": [who],
            "lock": "open",
            "sealed": False,
            "desktop": index,
            "background": "",
            "pins": [],
            "hidden": [],
            "note": "",
            "created": _now(),
            "kdf": None,
            "archived": False,
        })
        reg["order"].append(ws_id)
    reg["current"] = reg["order"][0]
    save_registry(reg)


def list_workspaces() -> dict:
    ensure_seed()
    reg = load_registry()
    catalog = zvault_catalog()
    rows = []
    for ws_id in reg["order"]:
        try:
            meta = load_meta(ws_id)
        except WorkspaceError:
            continue
        open_dir = _open_dir(ws_id)
        prefix = f"zoth.workspace.{meta['id']}."
        secret_names = []
        held = False
        for label in catalog["labels"]:
            if not label.startswith(prefix):
                continue
            kind = label[len(prefix):]
            if kind == "passphrase":
                held = True
            elif kind:
                secret_names.append(kind)
        rows.append({
            "id": meta["id"],
            "name": meta["name"],
            "owner": meta["owner"],
            "members": _members(meta),
            "lock": meta.get("lock") or "open",
            "sealed": bool(meta.get("sealed")),
            "open": open_dir.is_dir(),
            "desktop": meta.get("desktop"),
            "background": meta.get("background") or "",
            "pins": [_show_app(item) for item in (meta.get("pins") or [])],
            "hidden": [_show_app(item) for item in (meta.get("hidden") or [])],
            "note": meta.get("note") or "",
            "current": meta["id"] == reg.get("current"),
            "allowed": allowed(meta),
            "private_dir": str(open_dir) if open_dir.is_dir() else "",
            "archived": bool(meta.get("archived")),
            "vault_passphrase": held,
            "secrets": secret_names,
        })
    return {
        "current": reg.get("current"),
        "actor": actor(),
        "workspaces": rows,
        "realities": reality_choices(),
        "vault": {"up": catalog["up"], "unlocked": catalog["unlocked"]},
    }


def create_workspace(name: str, lock: str, passphrase: str = "", note: str = "", remember: bool = False) -> dict:
    ensure_seed()
    if lock not in {"open", "sealed"}:
        raise WorkspaceError("lock must be open or sealed")
    if lock == "sealed" and not (MIN_PASSPHRASE <= len(passphrase) <= MAX_PASSPHRASE):
        raise WorkspaceError(
            f"passphrase must be {MIN_PASSPHRASE} to {MAX_PASSPHRASE} characters"
        )
    ws_id = _slug(name)
    reg = load_registry()
    if ws_id in reg["order"] or _meta_path(ws_id).is_file():
        raise WorkspaceError("a workspace with that name already exists")
    who = actor()
    folder = _ws_dir(ws_id)
    open_dir = _open_dir(ws_id)
    open_dir.mkdir(parents=True, exist_ok=True)
    os.chmod(folder, 0o700)
    os.chmod(open_dir, 0o700)
    readme = open_dir / "README.txt"
    readme.write_text(_private_note(name.strip()), encoding="utf-8")
    os.chmod(readme, 0o600)
    meta = {
        "id": ws_id,
        "name": name.strip(),
        "owner": who,
        "members": [who],
        "lock": lock,
        "sealed": False,
        "desktop": ensure_plasma_desktop(name.strip()),
        "background": "",
        "pins": [],
        "hidden": [],
        "note": note.strip()[:240],
        "created": _now(),
        "kdf": _new_kdf() if lock == "sealed" else None,
        "archived": False,
        "vault_passphrase": False,
    }
    save_meta(meta)
    reg["order"].append(ws_id)
    save_registry(reg)
    notice = "Workspace created."
    if lock == "sealed":
        seal_workspace(ws_id, passphrase)
        if remember and _remember_passphrase(ws_id, passphrase):
            notice = "Workspace created. The passphrase is in Zoth Vault."
        elif remember:
            notice = "Workspace created. Zoth Vault did not store the passphrase."
    meta = load_meta(ws_id)
    meta["_notice"] = notice
    return meta


def seal_workspace(ws_id: str, passphrase: str = "", remember: bool = False) -> dict:
    meta = load_meta(ws_id)
    require_allowed(meta)
    if meta.get("lock") != "sealed":
        meta["lock"] = "sealed"
        if not meta.get("kdf"):
            meta["kdf"] = _new_kdf()
    used = passphrase
    key = _read_session_key(ws_id)
    if passphrase:
        key = _derive(passphrase, meta["kdf"])
    if not key:
        stored = zvault_get(_ws_label(ws_id, "passphrase"))
        if stored:
            used = stored
            key = _derive(stored, meta["kdf"])
    if not key:
        raise WorkspaceError("a passphrase is required to seal this workspace")
    if not _open_dir(ws_id).is_dir() and _vault_path(ws_id).is_file():
        meta["sealed"] = True
        save_meta(meta)
        _drop_session_key(ws_id)
        if remember and used:
            _remember_passphrase(ws_id, used)
        return load_meta(ws_id)
    blob = _encrypt(key, _pack_open(ws_id))
    vault = _vault_path(ws_id)
    fd = os.open(vault, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    try:
        os.write(fd, blob)
        os.fchmod(fd, 0o600)
    finally:
        os.close(fd)
    _wipe_tree(_open_dir(ws_id))
    meta["sealed"] = True
    meta["lock"] = "sealed"
    save_meta(meta)
    _drop_session_key(ws_id)
    if remember and used:
        _remember_passphrase(ws_id, used)
    return load_meta(ws_id)


def unseal_workspace(ws_id: str, passphrase: str = "") -> dict:
    meta = load_meta(ws_id)
    require_allowed(meta)
    if meta.get("lock") != "sealed" or not meta.get("sealed"):
        open_dir = _open_dir(ws_id)
        open_dir.mkdir(parents=True, exist_ok=True)
        os.chmod(open_dir, 0o700)
        return meta
    key = _read_session_key(ws_id)
    if passphrase:
        key = _derive(passphrase, meta["kdf"])
    if not key:
        stored = zvault_get(_ws_label(ws_id, "passphrase"))
        if stored:
            key = _derive(stored, meta["kdf"])
    if not key:
        raise WorkspaceError("a passphrase is required to open this workspace")
    blob = _vault_path(ws_id).read_bytes()
    plaintext = _decrypt(key, blob)
    if _open_dir(ws_id).exists():
        _wipe_tree(_open_dir(ws_id))
    _extract(plaintext, _open_dir(ws_id))
    _store_session_key(ws_id, key)
    meta["sealed"] = False
    save_meta(meta)
    return meta


def _reseal_current(reg: dict) -> None:
    current = reg.get("current")
    if not current:
        return
    try:
        meta = load_meta(current)
    except WorkspaceError:
        return
    if meta.get("lock") != "sealed":
        return
    if not _open_dir(current).is_dir():
        return
    if not _read_session_key(current):
        raise WorkspaceError(
            f"{meta['name']} is open and this session has no key to seal it"
        )
    seal_workspace(current)


def jump_workspace(ws_id: str, passphrase: str = "") -> dict:
    ensure_seed()
    meta = load_meta(ws_id)
    require_allowed(meta)
    if meta.get("archived"):
        raise WorkspaceError("that workspace is archived")
    reg = load_registry()
    if reg.get("current") != ws_id:
        _reseal_current(reg)
    if meta.get("lock") == "sealed":
        meta = unseal_workspace(ws_id, passphrase)
    else:
        _open_dir(ws_id).mkdir(parents=True, exist_ok=True)
    reg = load_registry()
    reg["current"] = ws_id
    save_registry(reg)
    message, number = switch_desktop(meta["name"])
    _remember_desktop(ws_id, number)
    with _look_lock:
        look = apply_workspace_look(load_meta(ws_id))
    if look and "unchanged" not in look and "skipped" not in look:
        message = f"{message}. {look}"
    row = list_workspaces()
    row["desktop"] = message
    row["look"] = look
    row["opened"] = str(_open_dir(ws_id))
    return row


def grant_member(ws_id: str, user: str) -> dict:
    meta = load_meta(ws_id)
    require_owner(meta)
    if not re.fullmatch(r"[A-Za-z0-9_][A-Za-z0-9_.-]{0,31}", user):
        raise WorkspaceError("member name is not a local account name")
    members = _members(meta)
    if user not in members:
        members.append(user)
    meta["members"] = members
    save_meta(meta)
    return meta


def revoke_member(ws_id: str, user: str) -> dict:
    meta = load_meta(ws_id)
    require_owner(meta)
    if user == meta.get("owner"):
        raise WorkspaceError("the owner stays on the allow list")
    meta["members"] = [m for m in _members(meta) if m != user]
    save_meta(meta)
    return meta


def _public_meta(meta: dict) -> dict:
    return {
        "id": meta["id"],
        "name": meta["name"],
        "owner": meta["owner"],
        "members": _members(meta),
        "lock": meta.get("lock"),
        "sealed": bool(meta.get("sealed")),
    }


# ---------------------------------------------------------------------------
# Local board. Loopback only. The page talks to /api with a token header.
# ---------------------------------------------------------------------------

PAGE = """<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Zoth Workspaces</title>
<style>
  :root { color-scheme: dark; }
  * { box-sizing: border-box; }
  body { margin: 0; background: __BG__; color: __TEXT__; font: 15px/1.45 "IBM Plex Sans", "Source Sans 3", sans-serif; }
  header { display: flex; justify-content: space-between; gap: 16px; align-items: end; padding: 28px 32px 8px; }
  h1 { font-family: "IBM Plex Mono", ui-monospace, monospace; font-size: 22px; letter-spacing: 0.08em; margin: 0; }
  h1 span { color: __GOLD__; }
  p.lead { max-width: 68ch; color: __MUTED__; margin: 8px 32px 0; }
  main { display: grid; grid-template-columns: 320px 1fr; gap: 18px; padding: 22px 32px 40px; }
  form, .board { background: __CARD__; border: 1px solid __HAIR__; border-radius: 16px; padding: 16px; }
  label { display: block; font-size: 12px; letter-spacing: 0.06em; text-transform: uppercase; color: __MUTED__; margin: 12px 0 6px; }
  label.check { text-transform: none; letter-spacing: 0; font-size: 14px; color: __TEXT__; display: flex; gap: 8px; align-items: center; }
  label.check input { width: auto; }
  input, select, textarea { width: 100%; background: __FIELD__; color: __TEXT__; border: 1px solid __HAIR__; border-radius: 10px; padding: 10px 12px; font: inherit; }
  button, .jump { background: __GOLD__; color: #14110A; border: 0; border-radius: 999px; padding: 8px 14px; font-weight: 700; cursor: pointer; }
  button.ghost { background: transparent; color: __TEXT__; border: 1px solid __HAIR__; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); gap: 12px; }
  article { border: 1px solid __HAIR__; border-radius: 14px; padding: 14px; min-height: 180px; display: flex; flex-direction: column; gap: 8px; }
  article select, article input { font-size: 13px; padding: 8px 10px; }
  article.current { border-color: __GOLD__; }
  .name { font-family: "IBM Plex Mono", ui-monospace, monospace; font-size: 18px; }
  .meta { color: __MUTED__; font-size: 13px; }
  .row { display: flex; flex-wrap: wrap; gap: 8px; margin-top: auto; }
  .err { color: __FAIL__; min-height: 1.2em; font-size: 13px; }
  .ok { color: __OK__; }
  @media (max-width: 860px) { main { grid-template-columns: 1fr; padding: 16px; } header, p.lead { padding-left: 16px; padding-right: 16px; } }
</style>
</head>
<body>
<header>
  <h1>ZOTH <span>WORKSPACES</span></h1>
  <div id="who" class="meta"></div>
</header>
<p class="lead">Create a workspace and jump to it. A sealed passphrase and other passwords for that desk can live in Zoth Vault. EnvGuard checks the open folder for secrets left in env files. Each workspace can also keep an interactive background, bottom-bar pins, and apps that leave that desktop. Files you already keep in other projects stay where they are.</p>
<main>
  <form id="create-form">
    <label for="name">New workspace</label>
    <input id="name" name="name" maxlength="48" required placeholder="Lab">
    <label for="lock">Lock</label>
    <select id="lock" name="lock">
      <option value="open">Open private folder</option>
      <option value="sealed">Seal the private folder</option>
    </select>
    <label for="passphrase">Passphrase, for a sealed workspace</label>
    <input id="passphrase" name="passphrase" type="password" autocomplete="new-password">
    <label class="check" for="remember"><input id="remember" name="remember" type="checkbox" checked> Keep the passphrase in Zoth Vault</label>
    <label for="note">Note</label>
    <textarea id="note" name="note" rows="3" maxlength="240" placeholder="What this desk is for"></textarea>
    <div class="row" style="margin-top:14px"><button type="submit">Create workspace</button></div>
    <p id="form-msg" class="err"></p>
  </form>
  <section class="board">
    <div id="board" class="grid"></div>
  </section>
</main>
<script>
const TOKEN = __TOKEN_JSON__;
const msg = document.getElementById("form-msg");
function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[ch]));
}
async function api(path, body) {
  const res = await fetch(path, {
    method: body ? "POST" : "GET",
    headers: { "Content-Type": "application/json", "X-Zoth-Token": TOKEN },
    body: body ? JSON.stringify(body) : undefined
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "request failed");
  return data;
}
let REALITIES = [];
let VAULT = { up: false, unlocked: false };
function vaultLine(ws) {
  if (!VAULT.up) return "Zoth Vault is not running.";
  if (!VAULT.unlocked) return "Zoth Vault is locked. Unlock it with zoth-vault unlock.";
  const names = (ws.secrets || []).join(", ");
  if (ws.vault_passphrase && names) return "Seal passphrase and " + names + " are in Zoth Vault.";
  if (ws.vault_passphrase) return "Seal passphrase is in Zoth Vault.";
  if (names) return "Vault passwords: " + names;
  return "Zoth Vault is unlocked.";
}
function card(ws) {
  const lock = ws.sealed ? "Sealed" : (ws.lock === "sealed" ? "Lock ready, folder open" : "Open");
  const members = (ws.members || []).join(", ");
  const options = ['<option value="">Keep the current background</option>'].concat(REALITIES.map((item) => {
    const selected = item.id === ws.background ? " selected" : "";
    return `<option value="${esc(item.id)}"${selected}>${esc(item.name)}</option>`;
  })).join("");
  return `<article class="${ws.current ? "current" : ""}" data-id="${esc(ws.id)}">
    <div class="name">${esc(ws.name)}${ws.current ? " · here" : ""}</div>
    <div class="meta">${esc(lock)} · desktop ${esc(ws.desktop || "—")}<br>Owner ${esc(ws.owner)} · ${esc(members)}</div>
    <div class="meta">${ws.private_dir ? esc(ws.private_dir) : "Private folder is sealed."}</div>
    <div class="meta">${esc(vaultLine(ws))}</div>
    <label class="check"><input data-field="remember" type="checkbox" checked> Keep a new passphrase in Zoth Vault</label>
    <label>Password name</label>
    <input data-field="secret-name" autocomplete="off" placeholder="studio">
    <label>Password</label>
    <input data-field="secret-value" type="password" autocomplete="new-password" placeholder="Stored in Zoth Vault">
    <label>Background</label>
    <select data-field="background">${options}</select>
    <label>Bottom bar pins</label>
    <input data-field="pins" autocomplete="off" placeholder="org.kde.dolphin.desktop, preferred://browser" value="${esc((ws.pins || []).join(", "))}">
    <label>Hide on this desktop</label>
    <input data-field="hidden" autocomplete="off" placeholder="org.kde.konsole.desktop" value="${esc((ws.hidden || []).join(", "))}">
    <div class="row">
      <button type="button" data-action="jump">Jump</button>
      <button type="button" class="ghost" data-action="scene">Save look</button>
      <button type="button" class="ghost" data-action="seal">Seal</button>
      <button type="button" class="ghost" data-action="secret">Save password</button>
      <button type="button" class="ghost" data-action="scan">Check folder</button>
      <button type="button" class="ghost" data-action="grant">Allow account</button>
    </div>
  </article>`;
}
async function refresh() {
  const data = await api("/api/state");
  REALITIES = data.realities || [];
  VAULT = data.vault || { up: false, unlocked: false };
  document.getElementById("who").textContent = "Signed in as " + data.actor;
  document.getElementById("board").innerHTML = data.workspaces.map(card).join("");
}
document.getElementById("create-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  msg.textContent = "";
  const body = {
    name: document.getElementById("name").value,
    lock: document.getElementById("lock").value,
    passphrase: document.getElementById("passphrase").value,
    note: document.getElementById("note").value,
    remember: document.getElementById("remember").checked
  };
  try {
    const created = await api("/api/create", body);
    document.getElementById("passphrase").value = "";
    msg.className = "ok";
    msg.textContent = created.look || "Workspace created.";
    await refresh();
  } catch (err) {
    msg.className = "err";
    msg.textContent = err.message;
  }
});
document.getElementById("board").addEventListener("click", async (event) => {
  const button = event.target.closest("[data-action]");
  if (!button) return;
  const cardEl = button.closest("article");
  const id = cardEl.getAttribute("data-id");
  const action = button.getAttribute("data-action");
  try {
    if (action === "jump") {
      const passphrase = window.prompt("Passphrase if this workspace is sealed. Leave empty to use Zoth Vault or the key from this login.") || "";
      const data = await api("/api/jump", { id, passphrase });
      const note = typeof data.desktop === "string" ? data.desktop : "";
      msg.className = note.indexOf("not switched") === -1 && note.indexOf("skipped") === -1 ? "ok" : "err";
      msg.textContent = note;
    } else if (action === "scene") {
      const data = await api("/api/scene", {
        id: id,
        background: cardEl.querySelector("[data-field=background]").value,
        pins: cardEl.querySelector("[data-field=pins]").value,
        hidden: cardEl.querySelector("[data-field=hidden]").value
      });
      msg.className = "ok";
      msg.textContent = data.look || "Saved.";
    } else if (action === "seal") {
      const passphrase = window.prompt("Passphrase to seal. Leave empty to use Zoth Vault or the key from this login.") || "";
      const remember = cardEl.querySelector("[data-field=remember]").checked;
      const data = await api("/api/seal", { id, passphrase, remember });
      msg.className = "ok";
      msg.textContent = data.look || "Sealed.";
    } else if (action === "secret") {
      const data = await api("/api/secret", {
        id: id,
        name: cardEl.querySelector("[data-field=secret-name]").value,
        value: cardEl.querySelector("[data-field=secret-value]").value
      });
      cardEl.querySelector("[data-field=secret-value]").value = "";
      msg.className = "ok";
      msg.textContent = data.look || "Saved in Zoth Vault.";
    } else if (action === "scan") {
      const data = await api("/api/scan", { id: id });
      msg.className = data.scan && data.scan.findings && data.scan.findings.length ? "err" : "ok";
      msg.textContent = data.look || "Checked.";
    } else if (action === "grant") {
      const user = window.prompt("Local account to allow");
      if (!user) return;
      await api("/api/grant", { id, user });
    }
    await refresh();
  } catch (err) {
    msg.className = "err";
    msg.textContent = err.message;
  }
});
refresh().catch((err) => { msg.textContent = err.message; });
</script>
</body>
</html>
"""


def render_page(token: str) -> bytes:
    html = (
        PAGE.replace("__BG__", BG)
        .replace("__TEXT__", TEXT)
        .replace("__GOLD__", GOLD)
        .replace("__CARD__", CARD)
        .replace("__FIELD__", FIELD)
        .replace("__MUTED__", MUTED)
        .replace("__HAIR__", HAIR)
        .replace("__FAIL__", FAIL)
        .replace("__OK__", OK)
        .replace("__TOKEN_JSON__", json.dumps(token))
    )
    return html.encode("utf-8")


class _Board(ThreadingHTTPServer):
    allow_reuse_address = False
    daemon_threads = True

    def __init__(self, token: str):
        self.token = token
        super().__init__(("127.0.0.1", 0), _Handler)


class _Handler(BaseHTTPRequestHandler):
    server: _Board

    def log_message(self, fmt: str, *args) -> None:
        return

    def _authorized(self) -> bool:
        sent = self.headers.get("X-Zoth-Token", "")
        return hmac.compare_digest(sent, self.server.token)

    def _send(self, status: int, body: bytes, content_type: str) -> None:
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Content-Security-Policy", "default-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; frame-ancestors 'self'")
        self.end_headers()
        self.wfile.write(body)

    def _json(self, payload: dict, status: int = 200) -> None:
        self._send(status, json.dumps(payload).encode("utf-8"), "application/json")

    def do_GET(self) -> None:
        path = urlparse(self.path).path
        if path in ("/", "/index.html"):
            self._send(200, render_page(self.server.token), "text/html; charset=utf-8")
            return
        if path == "/api/state":
            if not self._authorized():
                self._json({"error": "refused"}, 403)
                return
            self._json(list_workspaces())
            return
        self._json({"error": "not found"}, 404)

    def do_POST(self) -> None:
        if not self._authorized():
            self._json({"error": "refused"}, 403)
            return
        length = int(self.headers.get("Content-Length") or "0")
        if length < 0 or length > 65536:
            self._json({"error": "body refused"}, 400)
            return
        try:
            body = json.loads(self.rfile.read(length).decode("utf-8") or "{}")
        except json.JSONDecodeError:
            self._json({"error": "body refused"}, 400)
            return
        path = urlparse(self.path).path
        try:
            result = None
            if path == "/api/create":
                created = create_workspace(
                    str(body.get("name") or ""),
                    str(body.get("lock") or "open"),
                    str(body.get("passphrase") or ""),
                    str(body.get("note") or ""),
                    remember=bool(body.get("remember")),
                )
                result = list_workspaces()
                result["look"] = str(created.get("_notice") or "Workspace created.")
            elif path == "/api/jump":
                result = jump_workspace(str(body.get("id") or ""), str(body.get("passphrase") or ""))
            elif path == "/api/scene":
                result = set_workspace_scene(
                    str(body.get("id") or ""),
                    body.get("background") if "background" in body else None,
                    body.get("pins") if "pins" in body else None,
                    body.get("hidden") if "hidden" in body else None,
                )
            elif path == "/api/seal":
                sealed = seal_workspace(
                    str(body.get("id") or ""),
                    str(body.get("passphrase") or ""),
                    remember=bool(body.get("remember")),
                )
                result = list_workspaces()
                result["look"] = "Sealed. The passphrase is in Zoth Vault." if sealed.get("vault_passphrase") else "Sealed."
            elif path == "/api/secret":
                result = put_workspace_secret(
                    str(body.get("id") or ""),
                    str(body.get("name") or ""),
                    str(body.get("value") or ""),
                )
            elif path == "/api/forget":
                result = forget_workspace_secret(str(body.get("id") or ""), str(body.get("name") or ""))
            elif path == "/api/scan":
                result = scan_workspace(str(body.get("id") or ""))
            elif path == "/api/grant":
                grant_member(str(body.get("id") or ""), str(body.get("user") or ""))
            elif path == "/api/revoke":
                revoke_member(str(body.get("id") or ""), str(body.get("user") or ""))
            else:
                self._json({"error": "not found"}, 404)
                return
        except WorkspaceError as exc:
            self._json({"error": str(exc)}, 400)
            return
        self._json(result if result is not None else list_workspaces())


def serve_gui(open_browser: bool = True) -> None:
    ensure_seed()
    sync_plasma_desktops()
    token = secrets.token_urlsafe(24)
    httpd = _Board(token)
    thread = threading.Thread(target=httpd.serve_forever, daemon=True)
    thread.start()
    host, port = httpd.server_address
    url = f"http://{host}:{port}/"
    print(f"Zoth workspaces board  {url}", flush=True)
    print("Loopback only. Close this process to stop the board.", flush=True)
    if open_browser and os.environ.get("ZOTH_WORKSPACES_NO_BROWSER") != "1":
        webbrowser.open(url)
    stop_watch = threading.Event()
    threading.Thread(target=_watch_desktops, args=(stop_watch,), daemon=True).start()
    try:
        while True:
            time.sleep(3600)
    except KeyboardInterrupt:
        stop_watch.set()
        httpd.shutdown()


def _passphrase_from(args: argparse.Namespace) -> str:
    if getattr(args, "passphrase", ""):
        return args.passphrase
    return os.environ.get("ZOTH_WS_PASSPHRASE", "")


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="zoth-workspaces", description="Create, oversee, jump, and seal ZothOS workspaces")
    sub = parser.add_subparsers(dest="cmd")
    sub.add_parser("list")
    sub.add_parser("gui")
    created = sub.add_parser("create")
    created.add_argument("--name", required=True)
    created.add_argument("--lock", choices=("open", "sealed"), default="open")
    created.add_argument("--passphrase", default="")
    created.add_argument("--note", default="")
    created.add_argument("--remember", action="store_true")
    for name in ("jump", "seal", "unseal"):
        cmd = sub.add_parser(name)
        cmd.add_argument("id")
        cmd.add_argument("--passphrase", default="")
    for name in ("grant", "revoke"):
        cmd = sub.add_parser(name)
        cmd.add_argument("id")
        cmd.add_argument("--user", required=True)
    args = parser.parse_args(argv)
    if args.cmd in (None, "gui"):
        serve_gui()
        return 0
    try:
        if args.cmd == "list":
            print(json.dumps(list_workspaces(), indent=2))
        elif args.cmd == "create":
            meta = create_workspace(
                args.name, args.lock, _passphrase_from(args), args.note, remember=args.remember,
            )
            meta.pop("_notice", None)
            print(json.dumps(_public_meta(meta), indent=2))
        elif args.cmd == "jump":
            print(json.dumps({"ok": True, **{k: jump_workspace(args.id, _passphrase_from(args))[k] for k in ("current", "desktop", "opened")}}, indent=2))
        elif args.cmd == "seal":
            print(json.dumps(_public_meta(seal_workspace(args.id, _passphrase_from(args))), indent=2))
        elif args.cmd == "unseal":
            print(json.dumps(_public_meta(unseal_workspace(args.id, _passphrase_from(args))), indent=2))
        elif args.cmd == "grant":
            print(json.dumps(_public_meta(grant_member(args.id, args.user)), indent=2))
        elif args.cmd == "revoke":
            print(json.dumps(_public_meta(revoke_member(args.id, args.user)), indent=2))
        else:
            parser.print_help()
            return 2
    except WorkspaceError as exc:
        print(f"zoth-workspaces: {exc}", file=sys.stderr)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
