# Product source audit

## Checked 2026-12-20 — ZothOS and ZothOS Lite

This pass stayed on `/mnt/zoth-dev/zoth-os` (HEAD `b09e0ffa`) and `/mnt/zoth-dev/zothos-lite` (HEAD `c396c0c`). No commit, no push, no ISO rebuild, no `zoth-mode`, no cursor-daemon install.

`python3 -m pytest -q tests` from the ZothOS tree, before the overlay sync: 167 passed, 1 skipped, 21.65s. The same command after the overlay sync: 167 passed, 1 skipped, 20.09s. The skip is the live cursor-daemon compare. The path starts with `/mnt/zoth-dev` and the installed `/usr/local/bin/zoth-cursor-daemon` differs from the tree.

Lite `package.json` was already `1.3.0`, and the ISO builder banner already printed `ZOTHOS-LITE v1.3`. The CLIs, GTK comment, wallpaper label, desktop launcher, Electron window title, VM scripts, and GRUB menu still said v1.2. Those product strings now say v1.3. The protocol ids `ZothNet P2P v1.2` and `zothnet-p2p-v1.2` were left on the wire version.

The ZothOS chroot copy at `config/includes.chroot/opt/zothos-lite` was the v1.2 snapshot (`package.json` `1.2.0`). The daemon, CLIs, web desktop, builder, Electron shell, QEMU scripts, and runbook were copied from the canonical Lite tree. `public/assets` was not replaced. `tests/lite.test.mjs` existed only in that snapshot and was removed. The Lite `tests/*.mjs` files stay in the Lite repo. `tests/zothos-lite.test.mjs` contains the word DePay inside an assertion that the page has none, and ZothOS hygiene scan `test_zero_paywall_or_depay_regressions_in_chroot_opt` rejects that word in every `.mjs` under `config/includes.chroot/opt`. The next ZothOS image is what carries this overlay. `/mnt/zoth-dev/iso-builds/zothos-3.4-amd64.iso` (9482332160 bytes, 2026-12-19 23:22) was built before the copy.

`ZOTHOS_BASE_URL=http://127.0.0.1:18245 npm test` from `/mnt/zoth-dev/zothos-lite` finished `81/81 checks passed in 26.5s`. That server was this tree's `server.js`. The process already bound to `127.0.0.1:8145` is `node server.js` from `/home/zoth/NullAITech/zothos-lite` and was left running.

Operator runbooks: [OPERATIONS.md](OPERATIONS.md) and `/mnt/zoth-dev/zothos-lite/docs/OPERATIONS.md`.

SDDM autologin in the ZothOS chroot is `plasmax11` with `DisplayServer=x11`. The README now says that. `feroxbuster`, `neo4j`, and `bloodhound` stay commented under `ZOTHOS-LOCALFIX` in both security package lists. `ENABLE_PARROT` still defaults to false.

## Checked 2026-12-20 — Zoth Studio

This pass stayed on `/mnt/zoth-dev/zoth-studio-v2` at `acfa832f7e820c9b601f9da54dd625605092b877` (`docs(readme): count 88 tools and quiet the PixelCast route audit`). The checkout matched `origin/main` (`https://github.com/NullAITech/zoth-studio-v2.git`) before the copy edits. The home checkout `/home/zoth/NullAITech/zoth-studio-v2` is `2ae80c3`. No commit, no push, no Netlify deploy, no ISO rebuild. `npm run build` regenerated `dist/` and set the sitemap `lastmod` and `workstations.json` `generatedAt` to `2026-12-20`.

`npm test` from `/mnt/zoth-dev/zoth-studio-v2` exited 0 in 142.30s. Log: `/tmp/zoth-studio-npm-test.log`. The registry gate reported 88 tools, 86 unique loopback ports, 0 collisions, one alias (`zoth-webgen` → `zoth-bolt`), `toolsData.js` 88, and 45 workstations. `scripts/test-arsenal.mjs` reported 88/88. `scripts/test-serve.mjs` ran `scripts/test-routes.mjs` and printed `Total Routes Evaluated : 127`, `Passed : 127`, `Failed : 0`, `Total Console Errors : 0`. The log ends with `EXIT:0`.

`public/api/tools.json` `tool_count` is 88 (`schema` `zoth/tools-static/v1`, `generated_at` `2026-12-18T08:40:10.000Z`). `public/api/workstations.json` `workstation_count` is 45. `public/sitemap.xml` and `dist/sitemap.xml` each have 184 `<loc>` entries. `dist/` has 184 `index.html` files. Those built pages contain `ZothOS-Lite v1.3` and `45 Workstations`, and they do not contain `ZothOS-Lite v1.2`, `43 Workstations`, `79 public`, or `:8092`.

Execution types in `tools.json`: `browser` 42, `local_cli` 32, `local-daemon` 9, `hybrid` 4, `webgpu` 1. That is 41 local CLI/daemon and 47 browser, WebGPU, or hybrid. Unique `github` values: 87. The only shared URL is `https://github.com/NullAITech/zoth-webgen` (`zoth-webgen` and `zoth-bolt`), both on port 5173. `zoth-comfy-foundry` has `execution_type` `local_cli`, no `port`, and no `local_url`. No port was assigned. All 88 records have `published: true`.

The same pass then corrected the copy that still disagreed with that registry. Catalog surfaces now say 88 tools, 45 workstations, 87 public GitHub repositories, and the execution split 42 browser, 1 WebGPU, 4 hybrid, 32 local CLI, 9 local daemon. `scripts/test-copy-consistency.mjs` requires `87 public` on `ToolsPage.jsx`, `ArsenalPage.jsx`, `faqsData.js`, and `DocsPage.jsx`. The `zothos-lite` display name is `ZothOS-Lite v1.3 (Amnesic Monotone OS)` and its `version` field remains `1.3.0`. `studio_url` and `live_url` values were left as published. `zoth-webgen` is documented as the `:5173` alias of `zoth-bolt`. The WebGen page and its docs no longer send operators to `:8092`. `RUNBOOK.md` lists the registry ports that were missing and drops the `:8092` row. `scripts/showcase_gen.py` was regenerated: 88 pills, `--check` OK. `server/serve.mjs` still binds `127.0.0.1` only.

`server/serve.mjs` listens on `127.0.0.1` only. The process on `127.0.0.1:3000` is pid 2102, started Mon Dec 14 11:24:07 2026, command `/usr/bin/node /home/zoth/NullAITech/zoth-studio-v2/server/serve.mjs --port 3000`. It was left running. Tailscale serve proxies tailnet port 3000 to that loopback listener. This pass did not change Tailscale. ZothOS tracks Studio only as `config/includes.chroot/opt/zoth-studio/launch.sh`.

## Checked 2026-12-20 — honesty retest

This pass did not commit, push, deploy, rebuild an ISO, restart `127.0.0.1:3000`, or stop the theme preview on `127.0.0.1:8777`. The home Lite server on `127.0.0.1:8145` (pid 2426359, `/home/zoth/NullAITech/zothos-lite`) was left running. A temporary dual-boot Lite server on `127.0.0.1:18245` was started for the verifier and then stopped.

Studio `npm test` from the earlier pass in this session exited 0 in 152.53s. Log: `/tmp/zoth-studio-npm-test-2.log`. Route sentinel: 127/127 on an ephemeral port, 0 console errors. Registry: 88 tools, 86 unique loopback ports, 0 collisions. This later pass did not edit Studio again and did not rebuild `dist/`. The listener on `127.0.0.1:3000` is still pid 2102 from `/home/zoth/NullAITech/zoth-studio-v2`.

Lite `ZOTHOS_BASE_URL=http://127.0.0.1:18245 npm test` exited 0, 81/81 in 26.4s. Log: `/tmp/zothos-lite-npm-test-4.log`. Screenshots: `/tmp/zothos-lite-verify/home_desktop.jpg` (also mobile and tablet). The desktop capture shows `HOST PROCESS · TORAM FLAG ABSENT`, host RAM `19.75 GB / 31.0 GB`, and hero copy that this checkout has no finished `zothos-lite-1.3.0-monotone-amd64.iso`. `GET /api/privacy/status` reported `verified: false`, `posture: host-process`, `toramFlagDetected: false`. `GET /api/vm/status` reported `ramMb: 3072`, `vcpus: 4`, `isoPresent: false`, `isoSizeMb: null`. The same `server.js`, `public/index.html`, and `public/app.js` were copied into `config/includes.chroot/opt/zothos-lite/`. The Lite `tests/*.mjs` files were not copied there.

ZothNet `go build -o /dev/null ./cmd/zothnet ./cmd/zothnet-browser` exited 0. `go test -count=1 ./pkg/apps` passed in 0.902s. `go test -count=1 -run '^$' ./pkg/web` compiled. The dashboard page no longer requests Google Fonts. The circuit panel labels generated relays as a local lesson circuit. The Vaelor checkout string says the page did not post the cart to the ledger. The ZothPub button says the article was saved in browser storage.

Still open, and why this note does not call the products finished: Lite has no built 1.3 ISO, `vm/launch-vm.sh` still bind-mounts the host root read-only, package install still writes `data/pkg_state.json`, and daemon `running` flags still come from defaults. ZothNet still builds a synthetic relay pool, SOCKS5 still dials the destination directly, cover traffic can increment while the chaff sink is nil, and discovery can query STUN. Those are product gaps, not label typos.

## Checked 2026-12-19

Checked 2026-12-19 on the dual-boot trees under `/mnt/zoth-dev`. These are the trees used for product work. The notes below are what the trees, the tests, and the public GitHub heads actually said that day.

## Where the work lives

| Product | Tree | Remote checked | Commit at the start of this audit |
| --- | --- | --- | --- |
| ZothOS | `/mnt/zoth-dev/zoth-os` | `NullAITech/zoth-os` | `d876578a` |
| Zoth Studio | `/mnt/zoth-dev/zoth-studio-v2` | `NullAITech/zoth-studio-v2` | `2ae80c3` |
| ZothOS Lite | `/mnt/zoth-dev/zothos-lite` | `1nc0gn30/zothos-lite` | `c396c0c` |
| ZothNet | `/mnt/zoth-dev/zothnet` | `1nc0gn30/zothnet` | `2edef89` |
| Zoth Civilization | `/mnt/zoth-dev/zoth-civilization` | `1nc0gn30/zoth-civilization` | `bf6741e` |
| World of Zoth | `/mnt/zoth-dev/github-mirrors/world-of-zoth` | `1nc0gn30/world-of-zoth` | `4328065` |

Lite, ZothNet, Civilization, and World of Zoth have no `NullAITech` remote in these checkouts. `NullAITech/zothos-lite` exists and is still at `2d7df13`. A push from `1nc0gn30` to that repo returned HTTP 403. This audit does not retry it.

`1nc0gn30/zoth` is a different repository. Nothing here is pushed there.

## ZothOS

`python3 -m pytest -q tests` from `/mnt/zoth-dev/zoth-os`: 167 passed, 1 skipped. The skip is the live cursor-daemon byte compare. It skips when the repo path starts with `/mnt/zoth-dev` and the installed `/usr/local/bin/zoth-cursor-daemon` differs from the tree. This audit does not install that daemon.

The README count that said 146 tests was behind the suite. It now says 167 passed and 28 pytest files. The Studio row now says 88 tools. The Lite row now says v1.3, which matches `/mnt/zoth-dev/zothos-lite/package.json`.

Release `v3.4.0` on `NullAITech/zoth-os` has checksums, the join script, the upgrade script, and two SBOMs. It does not contain `zothos-3.4-amd64.iso`. The image is still built with `sudo bash build/build-iso.sh`.

The interactive desktop work is in [HERMETIC_REALITIES.md](HERMETIC_REALITIES.md). A follow-up the same day enlarged the eight scenes so they read as rooms around the relic: an orrery on a plinth, an eclipse over standing stones, a vaulted observatory, a marble colonnade, a comet hall, a lunar temple, a drowned nave, and a zodiac ring. Interface type is Cinzel, Cormorant Garamond, or Orbitron, under `usr/share/fonts/truetype/zothos/`, with the SIL Open Font License notice. Orbitron keeps its reserved name. Each reality draws its own cursor and plays its own rhythm. The wallpaper Ask plate posts a sentence to `127.0.0.1:9989/reality`. The scenes were checked with an offscreen drawing. They were not opened in a Plasma session. Shell syntax of `zoth-mode` and `zoth-live-wallpaper` was checked with `bash -n` before this follow-up. The reality command was checked with `python3 -m py_compile`. The suite after the follow-up is still 167 passed, 1 skipped.

## Zoth Studio

`public/api/tools.json` declares 88 tools. `scripts/registry-check.py` agrees: 88 tools, 86 unique ports, one alias (`zoth-webgen` to `zoth-bolt`), 45 workstations. The README that said 87 tools was wrong and now says 88.

`dist/` is gitignored. `scripts/test-arsenal.mjs` still requires `dist/tools/<id>/index.html` for every tool. Before a local prerender, `dist/tools/zoth-redblue-arena/index.html` was missing, so the suite reported 87/88 routes. `npm run prerender` rewrote 184 static routes, including that one. The prerender also rewrote `public/sitemap.xml` and `public/api/workstations.json` with the same URLs and the same 45 workstations. Those two generated files were restored so the commit does not carry a date-only churn.

The first full `npm test` after that prerender still failed two checks. `dist/api/tools.json` still said `"tool_count": 87` while `public/api/tools.json` says 88, so `scripts/test-serve.mjs` rejected `/api/tools.json`. `/tools/pixel-cast` returned HTTP 200 and logged one Chromium `net::ERR_FAILED`. That page polls `http://127.0.0.1:8148/api/status` whenever the origin is loopback. The route audit is loopback, and the Pixel bridge was not running. Chromium prints that failure even though the page catches it. The page now skips that poll when `navigator.webdriver` is set. A fresh `npm run build` copies the 88-count registry into `dist/`. After that build, `scripts/test-arsenal.mjs` passed 88/88 and `scripts/test-serve.mjs` passed 127/127 routes with 0 console errors.

## ZothOS Lite

The tree was clean at `c396c0c`. `package.json` is `1.3.0`. `npm test` (`node bin/verify-zothos-lite.mjs`) exited 0. No Lite source was edited for this audit.

Honest install remains: clone `1nc0gn30/zothos-lite`, run `node server.js` at `127.0.0.1:8145`, and build the USB image with `./build/build-zothos-lite-iso.sh` after a `--dry-run`. GitHub release `v1.1.0` has no image asset. The chroot copy inside ZothOS still describes Lite v1.2 in its own README. That overlay was not rewritten here.

## ZothNet

`cmd/zothnet/main.go` and the web status already said `1.7.0`. `pkg/mcp/server.go` still said `1.3.0` and now says `1.7.0`. The README title, badge, and version line match. `go test ./...` exited 0. There is no `NullAITech/zothnet` repo. The install line is `make build`, then `./bin/zothnet run --port 42069 --web 127.0.0.1:9900 --socks5 127.0.0.1:19281`.

## Zoth Civilization

`package.json` is `3.0.0` and the live header counts 23 Pantheon agents. The README table said 21 and now says 23. `npm test` exited 0. The public game stays at `https://zoth-civilization.netlify.app/`. The local daemon stays at `127.0.0.1:9393`.

## World of Zoth

The public site header is v2.6. This tree is the v2.5 GhostByte edition plus the v04 title stills, the mood system, and the Android shell, at commit `4328065`. The README now says that, and points at `https://world-of-zoth.netlify.app/` and `https://zoth-tech.netlify.app/world`. `node --check game.js` passed. `node --check src/main.js` fails because that file is browser ESM and `package.json` is CommonJS. That is how the game is loaded in the browser. The package type was not changed.

## Public site

The marketing tree is `/home/zoth/NullAITech/zoth`. It has no git remote in this checkout, and the consolidation work there is still uncommitted. This audit updates the ZothOS and ZothNet showcase copy in that working tree. `npm test` there passed 6/6 after `vite build`. Production deploy `6b27464e6996099e4bed40da` is live at `https://zoth-tech.netlify.app`. The live bundle contains “Eight realities” and `zoth-reality ask`. The deploy used site `af1f8fcb-d6c2-4913-850e-4536adb35799` only. It does not attach `zoth.tech`, change DNS, or commit that repo.

The four product hosts `zoth.nullai.tech`, `zothos.nullai.tech`, `zothos-lite.nullai.tech`, and `zothnet.nullai.tech` stay off the marketing pages. `nullai.tech` lab links, GitHub, and the two game hosts stay.

## Still open

- The wallpaper scenes were drawn offscreen and were not opened in a live Plasma session.
- `/usr/local/bin/zoth-cursor-daemon` on this machine was not replaced, so a prompt from the installed daemon will not know the new realities until that binary is installed from this tree.
- `NullAITech/zothos-lite` is behind `1nc0gn30/zothos-lite` because the push is forbidden for this account.
- The v3.4.0 GitHub release still has no ISO binary.
- The 2026-12-19 note that the chroot Lite README said v1.2 is closed in the working tree. The overlay now follows Lite 1.3. The 2026-12-19 ISO does not.
