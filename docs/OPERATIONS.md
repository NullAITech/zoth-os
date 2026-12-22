# ZothOS operations

Checked 2026-12-20 on `/mnt/zoth-dev/zoth-os`. Git HEAD is `b09e0ffa`. The Lite overlay sync and these notes are uncommitted. Nothing from this pass was pushed.

## Prove the tree

```bash
cd /mnt/zoth-dev/zoth-os
python3 -m pytest -q tests
```

On 2026-12-20, before the overlay sync, that command finished `167 passed, 1 skipped in 21.65s`. After the overlay sync and these notes, the same command finished `167 passed, 1 skipped in 20.09s`. The skip is `test_live_unit_healthy_and_repo_matches_live` in `tests/test_zoth_cursor_daemon.py`: the repo path starts with `/mnt/zoth-dev` and `/usr/local/bin/zoth-cursor-daemon` differs from `config/includes.chroot/usr/local/bin/zoth-cursor-daemon`. This pass does not install that binary.

There are 28 pytest files under `tests/`.

## Boot session

The live image autologins KDE Plasma on X11.

| File | Setting |
| --- | --- |
| `config/includes.chroot/etc/sddm.conf` | `DisplayServer=x11` |
| `config/includes.chroot/etc/sddm.conf.d/autologin.conf` | `User=zoth`, `Session=plasmax11.desktop` |
| `config/includes.chroot/etc/lightdm/lightdm.conf.d/99-zothos-default.conf` | `autologin-session=plasmax11` |

The four house modes stay gold, ghost, matrix, and incognito. The field guide for the eight hermetic realities is [HERMETIC_REALITIES.md](HERMETIC_REALITIES.md).

## ISO

`VERSION` is `3.4.0`. `build/build-iso.sh` and `build/pack-iso.sh` name the image `zothos-3.4-amd64.iso`.

When `/mnt/zoth-dev` is a mount and `/mnt/zoth-dev/iso-builds` exists, both scripts write there. Otherwise they write `build/`.

The image on this host:

| | |
| --- | --- |
| Path | `/mnt/zoth-dev/iso-builds/zothos-3.4-amd64.iso` |
| Size | 9482332160 bytes |
| Written | 2026-12-19 23:22 |
| Checksum | `/mnt/zoth-dev/iso-builds/zothos-3.4-amd64.iso.sha256` |

```bash
sha256sum -c /mnt/zoth-dev/iso-builds/zothos-3.4-amd64.iso.sha256
```

Run that from `/mnt/zoth-dev/iso-builds`, because the checksum file names the ISO without a directory.

`build/build-iso.sh` runs `rm -rf` on the live-build workspace (`/mnt/zoth-dev/iso-builds/live_workspace` on this host) before it configures a new build. This pass did not run `build-iso.sh` or `pack-iso.sh`. The image above was built from `b09e0ffa` before the uncommitted Lite overlay sync, so a boot of that file still has the previous Lite snapshot.

The build procedure, host packages, and QEMU attach lines are in [BUILD_GUIDE.md](BUILD_GUIDE.md). VM domain names are in [VM_VALIDATION.md](VM_VALIDATION.md).

## Packages held off the Debian pin

These stay commented, with a `ZOTHOS-LOCALFIX` note, in both `package-lists/zothos-security-kali-parrot.list.chroot` and `config/package-lists/40-security.list.chroot`:

- `feroxbuster`. The Kali package needs `libc6` >= 2.43. The Debian trixie pin keeps 2.41. `ffuf`, `gobuster`, and `dirb` stay in the lists.
- `neo4j` and `bloodhound`. `neo4j` depends on `openjdk-11-jre`, which needs `libxrender1` >= 1:0.9.13 and `libxtst6` >= 2:1.2.6. The pin keeps `1:0.9.12-1` and `2:1.2.5-1`. Apt aborts the whole install when those two are requested. `bloodhound` depends on that `neo4j`.

Every other `ZOTHOS-LOCALFIX` line stays commented. `ENABLE_PARROT` in `build/build-iso.sh` defaults to `false`. The comment there records that `deb.parrot.sh` was unreachable from this build host. Kali packages still install through the Kali pin at priority 100.

## Lite shipped inside ZothOS

`config/includes.chroot/opt/zothos-lite` is the tree the next image copies into the live system. On 2026-12-20 that directory was still the v1.2 snapshot (`package.json` version `1.2.0`). The working tree now follows `/mnt/zoth-dev/zothos-lite` for the daemon, CLIs, web desktop, ISO builder, Electron shell, and QEMU scripts. Those files announce ZothOS-Lite v1.3. `package.json` is `1.3.0`.

Left as they are:

- Wire ids `ZothNet P2P v1.2` and `zothnet-p2p-v1.2`.
- `public/assets` already in the overlay. The asset tree was not replaced.
- Palette `#F7F7F4` and `#000000`.

The canonical Lite runbook is `/mnt/zoth-dev/zothos-lite/docs/OPERATIONS.md`. A copy sits beside the overlay README at `config/includes.chroot/opt/zothos-lite/docs/OPERATIONS.md`.

## Left for a later pass

- The hermetic wallpaper scenes were not opened in a Plasma session.
- `/usr/local/bin/zoth-cursor-daemon` was not replaced, and `zoth-mode` was not run on this machine.
- GitHub release `v3.4.0` still has no ISO binary. This pass does not publish the image.
- `NullAITech/zothos-lite` was not pushed. A previous push returned HTTP 403.
- No commit.
