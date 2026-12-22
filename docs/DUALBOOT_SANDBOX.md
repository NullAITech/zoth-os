# ZothOS Dual-Boot Sandbox Environment (`zoth-sandbox`)

The **Zoth Dual-Boot Sandbox** keeps development caches, temporary build files, ISO workspaces, and experimental repository changes physically isolated on the dedicated SATA dev volume (`/mnt/zoth-dev`, label `ZOTH_DEV`, `/dev/sda3`) so **zero bytes** are written to the primary NVMe root drive (`/` on `/dev/nvme0n1p1`).

---

## Hardware & Mount Topology

| Role | Block Device | Label / FS | Mountpoint | Purpose |
| :--- | :--- | :--- | :--- | :--- |
| **Primary OS** | `/dev/nvme0n1p1` | `ext4` | `/` | Production ZothOS host (read-only reference from sandbox) |
| **Dual-Boot Lab** | `/dev/sda2` | `ZOTH_LAB_ROOT` | *(bootable via `zoth-dualboot`)* | Secondary ZothOS 3.3 lab environment |
| **Shared Dev Sandbox** | `/dev/sda3` | `ZOTH_DEV` (`ext4`) | `/mnt/zoth-dev` | Isolated repos, `.sandbox/` caches/tmp, and `iso-builds/` |

### Sandboxed Workspaces (`/mnt/zoth-dev`)

- `/mnt/zoth-dev/zoth-os` — ZothOS v3.4.0 ISO builder & chroot overlay
- `/mnt/zoth-dev/zothnet` — ZothNet Sphinx mixnet & Vaelor L1 DAG
- `/mnt/zoth-dev/zothos-lite` — ZothOS-Lite amnesic RAM-only edition
- `/mnt/zoth-dev/zoth-studio-v2` — Zoth Studio v2 workstation hub
- `/mnt/zoth-dev/zoth-civilization` — Zoth Civilization autonomous simulation
- `/mnt/zoth-dev/.sandbox/{cache,tmp,shots}` — Pinned Go/Node/npm/pip/Vite/pytest caches and temp storage
- `/mnt/zoth-dev/iso-builds` — Default `ZOTH_ISO_OUT` target for `build-iso.sh`, `pack-iso.sh`, and `split-iso.sh`

### Reserved Sandbox Port Allocations (`19081`–`19089`)

| Port | Service |
| :--- | :--- |
| `127.0.0.1:19081` | `zoth-studio-v2` (sandbox web) |
| `127.0.0.1:19082` | `zothnet` (sandbox web/API) |
| `127.0.0.1:19083` | `zothos-lite` (sandbox web) |
| `127.0.0.1:19084` | `zoth-civilization` (sandbox web) |
| `127.0.0.1:19085` | `zothnet-tor-mode` (sandbox SOCKS5) |
| `127.0.0.1:19086`–`19089` | Reserved for parallel sandbox services |

---

## CLI Usage (`zoth-sandbox`)

Located at `config/includes.chroot/usr/local/bin/zoth-sandbox` (mirrored at `bin/zoth-sandbox`). All subcommands support `--help` and `--json`.

### 1. Inspect Physical Isolation, Disk Space, Repos & Ports

```bash
zoth-sandbox status
zoth-sandbox status --json
```

Verifies `/mnt/zoth-dev` is mounted on a distinct filesystem and physical block device from `/`, prints free GB on both volumes, reports git branch/HEAD/dirty counts across all 5 sandbox repos, and probes ports `19081`–`19089`.

### 2. Pin Shell Caches & Temp Storage to `/mnt/zoth-dev/.sandbox`

```bash
eval "$(zoth-sandbox env)"
```

Exports:
- `ZOTH_DEV_ROOT=/mnt/zoth-dev`
- `ZOTH_SANDBOX_ROOT=/mnt/zoth-dev/.sandbox`
- `ZOTH_ISO_OUT=/mnt/zoth-dev/iso-builds`
- `GOCACHE`, `GOMODCACHE`, `NPM_CONFIG_CACHE`, `PIP_CACHE_DIR`, `VITE_CACHE_DIR`, `PYTEST_CACHE_DIR`, `XDG_CACHE_HOME`
- `TMPDIR=/mnt/zoth-dev/.sandbox/tmp`
- `PYTHONDONTWRITEBYTECODE=1`

### 3. Run Any Command Inside the Sandbox Environment

```bash
zoth-sandbox exec -- go test ./...
zoth-sandbox exec -- pytest -q tests/test_zoth_sandbox.py
```

### 4. Audit All Chroot Binaries Before ISO Packaging

```bash
zoth-sandbox audit-chroot
zoth-sandbox audit-chroot --json
```

Checks every entry in `config/includes.chroot/usr/local/bin/` for:
- Executable permission bit (`+x`) — prevents regressions like missing `+x` on `zoth-thermal-guard`
- Valid ELF header or `#!` shebang
- Syntax checks (`bash -n`, `sh -n`, `py_compile`, and `node --check`) without writing `.pyc` artifacts into the repo
- Relative symlink integrity

### 5. Compare Sandbox vs. Primary Repos (Strictly Read-Only)

```bash
zoth-sandbox diff-primary --primary-root /path/to/other/checkouts
zoth-sandbox diff-primary --json --primary-root /path/to/other/checkouts
```

Reads commit HEADs and dirty counts for the sandbox repos. The comparison root is opt-in through `--primary-root` or `ZOTH_PRIMARY_ROOT`. The command does not modify either tree.

---

## ISO Builds Off the NVMe Root Drive (`ZOTH_ISO_OUT`)

`build/build-iso.sh`, `build/pack-iso.sh`, and `build/split-iso.sh` automatically resolve `ISO_OUT_DIR` in order:
1. Explicit `ZOTH_ISO_OUT` environment variable
2. `/mnt/zoth-dev/iso-builds` when `/mnt/zoth-dev` is mounted
3. `$PROJECT_DIR/build` fallback on standalone hosts / CI

```bash
# Explicit override (recommended inside sandbox)
sudo ZOTH_ISO_OUT=/mnt/zoth-dev/iso-builds bash build/build-iso.sh
```

---

## ZothNet Tor-Grade Privacy Mode (`zothnet-tor-mode`)

`config/includes.chroot/usr/local/bin/zothnet-tor-mode` discovers the `zothnet` binary dynamically (never hardcoding broken paths) and configures 3-hop or 5-hop Sphinx 1,280-byte constant-MTU routing, loopback `socks5h://` proxying (zero DNS leaks), and Poisson cover-traffic chaff:

```bash
# Inspect binary discovery, live daemon API, SOCKS5 listeners, and invariants
zothnet-tor-mode status --json

# Export socks5h:// proxy and privacy env vars for terminal tools
eval "$(zothnet-tor-mode env --hops 5)"

# Preview launch command on sandbox ports (19082 / 19085) without spawning
zothnet-tor-mode start --sandbox --hops 5 --dry-run --json
```
