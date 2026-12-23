# ZothOS Lite operations

Checked 2026-12-20 on `/mnt/zoth-dev/zothos-lite`. Published HEAD is `c396c0c`. `package.json` version is `1.3.0`. The v1.3 identity edits in the CLIs, the ISO builder, the Electron shell, and the QEMU scripts are uncommitted. Nothing from this pass was pushed.

## Start the workstation

Requires Node.js 20+ and Python 3.10+.

```bash
cd /mnt/zoth-dev/zothos-lite
node server.js
```

`server.js` listens on `process.env.HOST || '127.0.0.1'` and `process.env.PORT || 8145`. The banner line includes `ZothOS-Lite v1.3`. Stop the process with Ctrl-C. One process owns the port.

`npm start` is the same `node server.js` command.

## Prove the tree

```bash
cd /mnt/zoth-dev/zothos-lite
npm test
```

`npm test` runs `node bin/verify-zothos-lite.mjs`. The harness:

1. Probes `http://127.0.0.1:8145/api/status`. When that port is down and `ZOTHOS_BASE_URL` is unset, it spawns `server.js` on a free ephemeral port.
2. Checks the CLI JSON contracts: `zoth-lite-net`, `zoth-lite-models`, `zoth-lite-welcome`, `zoth-lite-storage`, `zoth-lite-pkg`, `zothos-lite`, and `zothos-lite-tui`.
3. Runs `build/build-zothos-lite-iso.sh --dry-run` and requires stdout to contain `ZOTHOS-LITE v1.3`.
4. Rejects `frazier`, `frazer`, `nealfrazier`, `a1000`, `#d4af37`, `#08080b`, and `3009+` in the README, `package.json`, the Electron shell, and the public web files.
5. Runs `node --test` on `tests/test_lite_share.mjs` and `tests/zothos-lite.test.mjs`.

The dry-run writes `build/live-work/`. That directory is gitignored. The dry-run does not run `lb build` and does not produce an ISO.

On 2026-12-20, `ZOTHOS_BASE_URL=http://127.0.0.1:18245 npm test` finished `81/81 checks passed in 26.5s`. The server under test was `node server.js` from this tree on port 18245. A separate Lite server was already listening on `127.0.0.1:8145`. That process was left running. The dry-run staged the v1.3 CLI, wallpaper label, and welcome launcher into `build/live-work/`.

## ISO

```bash
./build/build-zothos-lite-iso.sh --dry-run
```

`VERSION` inside the builder is `1.3.0-monotone`. The image name is `zothos-lite-1.3.0-monotone-amd64.iso`. `--iso-volume` is `ZOTHOS_LITE_1_3`. A full live-build needs root and a Debian live-build host. This pass stops at the dry-run.

## QEMU scripts

```bash
npm run vm:build     # ./vm/build-vm-image.sh
npm run vm:launch    # ./vm/launch-vm.sh
```

Both scripts label the guest ZothOS-Lite v1.3. This pass did not build the initramfs and did not start QEMU.

## Identity

Operator-visible strings say v1.3: GTK comment, wallpaper SVG text, desktop launcher, CLI banners, Electron `TOOL_NAME`, GRUB menu entry, and the ISO application name.

These stay on the protocol version:

- `"protocol": "ZothNet P2P v1.2 (Ed25519 + ChaCha20-Poly1305)"` in the builder
- `protocol: 'zothnet-p2p-v1.2'` in `public/app.js`

Palette is paper ivory `#F7F7F4` and black `#000000`.

## Copy inside ZothOS

A future ZothOS image ships `/mnt/zoth-dev/zoth-os/config/includes.chroot/opt/zothos-lite`. On 2026-12-20 that directory was refreshed from this tree: daemon, CLIs (including `bin/zoth-lite-net`), web desktop, builder, Electron shell, QEMU scripts, and this runbook. `public/assets` was already there and was not replaced. The node test files stay in this repository. They are not copied into the ZothOS chroot: `tests/zothos-lite.test.mjs` contains the word DePay inside an assertion that the page has none, and ZothOS `test_zero_paywall_or_depay_regressions_in_chroot_opt` scans every `.mjs` under `config/includes.chroot/opt`. The old snapshot file `tests/lite.test.mjs` was removed from the overlay.

The ZothOS ISO at `/mnt/zoth-dev/iso-builds/zothos-3.4-amd64.iso` (9482332160 bytes, 2026-12-19 23:22) was built before this refresh.

## Left for a later pass

- No full Lite ISO (`sudo lb build`).
- No QEMU guest boot.
- No commit.
- `NullAITech/zothos-lite` was not updated. The checkout remote is `https://github.com/NullAITech/zothos-lite.git`. A previous push to the NullAITech repo returned HTTP 403.
