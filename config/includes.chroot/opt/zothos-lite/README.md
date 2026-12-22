<div align="center">

# ZothOS-Lite v1.3 (`zothos-lite`)

Amnesic Debian 13 Live builder, ZothNet ephemeral privacy enclave, CLI/TUI suite, MCP memory server, and loopback browser workstation on `127.0.0.1:8145`.

[![License: MIT](https://img.shields.io/badge/License-MIT-000000.svg?style=flat-square)](LICENSE)
[![Version: 1.3.0](https://img.shields.io/badge/Version-1.3.0-000000.svg?style=flat-square)](package.json)
[![Node: 20+](https://img.shields.io/badge/Node-20+-000000.svg?style=flat-square)](server.js)
[![Python: 3.10+](https://img.shields.io/badge/Python-3.10+-000000.svg?style=flat-square)](bin/zoth_cot_mcp.py)

</div>

| Models | Privacy enclave | Loopback daemon | Boot mode |
| :---: | :--- | :---: | :--- |
| 58 curated / 9 providers (`bin/zoth-lite-models`) | RAM Ed25519/X25519 `.zoth` · 3/5-hop Sphinx + chaff | `http://127.0.0.1:8145` (`server.js`, `PORT`, default `8145`) | `toram noswap`, zero host-disk mounts |

- **Web Desktop & Live Spec**: [https://zothos-lite.nullai.tech](https://zothos-lite.nullai.tech)
- **Zoth Studio v2 Dossier**: [https://zoth.nullai.tech/tools/zothos-lite](https://zoth.nullai.tech/tools/zothos-lite)
- **Support Development**: [https://buy.stripe.com/3cIfZg27PdKo2D64Ocfw40X](https://buy.stripe.com/3cIfZg27PdKo2D64Ocfw40X)

---

## 30-Second Quickstart

Requires Node.js 20+ and Python 3.10+.

```bash
git clone https://github.com/1nc0gn30/zothos-lite.git
cd zothos-lite

# Launch the HTTP daemon & Web Desktop on http://127.0.0.1:8145
node server.js
```

Then, in a second terminal:

```bash
./build/build-zothos-lite-iso.sh --dry-run
./bin/zoth-lite-net status --json
./bin/zothos-lite --json
./bin/zothos-lite-tui --json
```

The operator runbook is [docs/OPERATIONS.md](docs/OPERATIONS.md): daemon, `npm test`, ISO dry-run, and the QEMU scripts.

---

## Architecture

```mermaid
flowchart LR
    Browser["Browser desktop<br/>public/index.html :8145"] --> Daemon["server.js<br/>127.0.0.1:8145"]
    CLI["bin/zothos-lite<br/>+ zoth-lite-net / *"] --> Daemon
    MCP["bin/zoth_cot_mcp.py<br/>Model Context Protocol stdio"] --> Daemon
    Daemon --> Privacy["ZothNet Privacy Enclave<br/>RAM .zoth · 3/5-hop Sphinx"]
    Daemon --> Models["58 models / 9 providers<br/>RAM key enclave"]
    Daemon --> Guard["Thermal guard 80C / 85C<br/>hwmon server-side"]
    Daemon --> ISO["build/build-zothos-lite-iso.sh<br/>Debian 13 toram noswap"]
    Daemon --> VM["vm/build-vm-image.sh<br/>vm/launch-vm.sh QEMU"]
```

| Component | Path | Responsibility |
| :--- | :--- | :--- |
| Loopback Daemon | `server.js` | Zero-npm-dependency Node.js HTTP server on `127.0.0.1:8145`; serves RAM privacy enclave, dual-boot sandbox telemetry, and `80C`/`85C` `hwmon` guardrails (`ZOTHOS_HWMON_ROOT`) |
| Web Desktop UI | `public/index.html`, `public/app.js`, `public/style.css` | Paper Ivory (`#F7F7F4`) & Black Ink (`#000000`) workstation UI with 2px borders, Bayer dither, `U+2800` Braille, and ZothNet Privacy Enclave panel |
| OS CLI Suite | `bin/zothos-lite`, `bin/zoth-lite-net`, `bin/zoth-lite-*` | Tor-grade ephemeral privacy, model routing, welcome onboarding, removable storage, modular packages, Braille TUI |
| Zoth-CoT MCP Server | `bin/zoth_cot_mcp.py`, `bin/zoth-cot-mcp` | JSON-RPC 2.0 `stdio` Model Context Protocol server for Chain-of-Thoughts working memory |
| Debian 13 Live Builder | `build/build-zothos-lite-iso.sh` | Stages SquashFS `toram noswap` chroot and bootable hybrid ISO (`--dry-run` supported, sandbox-aware `/mnt/zoth-dev/iso-builds`) |
| QEMU RAM VM Harness | `vm/build-vm-image.sh`, `vm/launch-vm.sh` | Builds and boots an isolated volatile QEMU guest image |
| E2E Verification Suite | `bin/verify-zothos-lite.mjs` (`npm test`) | Live contract, mock-`hwmon` bypass refusal, CDP 3-viewport `overflowPx === 0`, 7-CLI + ISO dry-run, unit tests, and attribution/theme audit |

---

## What It Does

ZothOS-Lite v1.3 (**Dual-Boot Sandbox & ZothNet Privacy Edition**) boots into volatile system RAM (`toram noswap`) with zero automatic mounts of host internal drives, manages Tor-grade ephemeral `.zoth` identities with Sphinx routing and cover-traffic chaff, verifies dual-boot `/mnt/zoth-dev` sandbox isolation, keeps provider keys in a RAM-backed credential enclave, and enforces non-bypassable server-side hardware thermal limits (`80C` throttle / `85C` pause).

1. **ZothNet Tor-grade privacy & ephemeral identity enclave (`bin/zoth-lite-net`)**:
   - Generates volatile RAM-only Ed25519 + X25519 keypairs (`<20-hex>.zoth`) stored strictly in `/dev/shm` or sandbox `TMPDIR` — private keys are never written to persistent disk.
   - Supports **3-Hop Sphinx + Chaff** (`adaptive-poisson`, `4.2 pps`) and **5-Hop Paranoid** (`constant-rate-paranoid`, `12.0 pps`) onion routing profiles over 1024-byte Sphinx packets.
   - One-click **ROTATE IDENTITY / RAM SCRUB** (`POST /api/privacy/new-identity` and `zoth-lite-net new-identity`) zero-fills volatile scratch buffers, drops prior key references, rotates the ephemeral `.zoth` fingerprint, and audits zero disk trace.
2. **Dual-boot sandbox & ISO readiness telemetry (`GET /api/sandbox/iso-readiness`)**:
   - Inspects `/mnt/zoth-dev` vs primary `/` mounts and free disk headroom, validates `/mnt/zoth-dev/iso-builds` writability and `build/build-zothos-lite-iso.sh` dry-run readiness, and confirms zero writes to primary `/`.
3. **58 curated AI models across 9 providers (`bin/zoth-lite-models`)**:
   - **Ollama Local** (10 models: `qwen2.5-coder:7b`, `qwen2.5-coder:32b`, `deepseek-r1:8b`, `deepseek-r1:14b`, `hermes3:8b`, `hermes3:70b`, `llama3.3:70b`, `llama3.2:3b`, `mistral-small:24b`, `phi4:14b`) targeting `127.0.0.1:11434` or a custom LAN host.
   - **Hermes / Nous Research** (5 models: `deepseek-flash`, `hermes-4-405b`, `hermes-3-llama-3.1-405b`, `hermes-3-llama-3.1-70b`, `hermes-3-llama-3.1-8b`).
   - **AGY CLI** (`auth_mode: cli`, binary `agy`, 2 models: `gemini-4-neon-high`, `claude-sonnet-5-5-medium`). Sign in with `agy login`. The router calls `agy --model <id> --print <prompt> --output-format text` and does not pass a permission-skip flag. `--offline`, or a missing binary, stays in the RAM enclave.
   - **DeepSeek** (4 models: `deepseek-flash`, `deepseek-chat`, `deepseek-reasoner`, `deepseek-coder`).
   - **OpenRouter** (11 curated models + live catalog lookup), **OpenAI** (7 models), **Anthropic Claude** (6 models), **Google Gemini** (6 models), and **Groq LPU** (7 models).
   - **Volatile RAM Key Enclave**: `--set-key <provider>` writes `0600` key files only to `/run/user/$UID/zoth-keys.env` or `/dev/shm`, cleared on power-off unless exported via `--export-keys`.
4. **First-boot onboarding (`bin/zoth-lite-welcome`)**: 5-chapter terminal walkthrough (`--all`, `--topic 1-5`, `--check`, `--interactive`) covering model/LAN setup, `toram noswap` RAM discharge behavior, modular package installation, ZothNet P2P messaging, and intentional external storage sync.
5. **Intentional external persistence (`bin/zoth-lite-storage`)**: enumerates removable USB/NVMe partitions without touching internal host disks; `status`, `list`, `remotes`, `mount`, `unmount`, `sync` plus `SHA256SUMS.manifest.json` integrity manifests for external drives or `rclone` remotes.
6. **Server-side hardware thermal guardrail (`server.js`)**: reads Linux `hwmon` package sensors and enforces `absoluteGuard: { throttleC: 80, pauseC: 85, enforced: "server-side" }` across `/api/status`, `/api/thermals`, `/api/system-status`, `/api/vaelor/dashboard`, `/api/privacy/status`, `/api/sandbox/iso-readiness`, and `POST /api/vaelor/mine` (even when `force: true` is supplied).
7. **Browser workstation (`public/index.html` on `:8145`)**: monotone desktop shell bundling the ZothNet Privacy & Sandbox Enclave panel, 58-model agent runner, ZothNet P2P cold-signer, frame-accurate video/audio spectrum inspector, uncompressed RAM image inspector, client-side CRC-32 PKZIP packager, and Zoth-CoT thought DAG explorer.

---

## CLI & API

Every binary supports `--help` and `--json`.

| Interface | Command / Route | Purpose |
| :--- | :--- | :--- |
| CLI | `./bin/zothos-lite --help` / `--status` / `--models` / `--providers` / `--json` | System & workstation overview (`usage: zothos-lite`) |
| CLI | `./bin/zoth-lite-net status` / `circuit --hops 3\|5` / `new-identity` / `--json` | Tor-grade RAM `.zoth` identity, 3/5-hop Sphinx circuit & RAM scrub |
| CLI | `./bin/zothos-lite-tui --status` / `--json` / `--benchmark` | Amnesic monotone Braille TUI telemetry |
| CLI | `./bin/zoth-lite-models --providers` / `--list` / `--status` / `--test` / `--run MODEL PROMPT` / `--json` | 58-model / 9-provider router & volatile RAM key enclave |
| CLI | `./bin/zoth-lite-welcome --all` / `--topic models` / `--check` / `--json` | 5-chapter first-boot operator guide |
| CLI | `./bin/zoth-lite-storage status` / `list` / `remotes` / `mount` / `unmount` / `sync` / `--json` | Removable USB/NVMe & cloud persistence manager |
| CLI | `./bin/zoth-lite-pkg status` / `list` / `install` / `pull` / `purge` / `--json` | On-demand modular tool installer |
| MCP | `python3 bin/zoth_cot_mcp.py` (stdio) | Model Context Protocol server: `cot_status`, `cot_add_turn`, `cot_pin_fact`, `cot_add_step`, `cot_compile_prompt`, `cot_search` |
| `GET` | `/api/status` | Service health and `absoluteGuard` (`80C` throttle / `85C` pause) contract |
| `GET` | `/api/thermals` | Live Linux `hwmon` package sensor reading, source path, and governor state |
| `GET` | `/api/system-status` | Host RAM (`totalMb`, `usedMb`), `loadAvg`, `thermals`, `daemons[]`, `peers[]`, ISO status |
| `GET` | `/api/privacy/status` | Volatile RAM `.zoth` identity fingerprint, 3/5-hop Sphinx + chaff posture, zero-disk-trace audit, RAM headroom, `/mnt/zoth-dev` sandbox info |
| `POST` | `/api/privacy/new-identity` | Zero-scrub volatile RAM buffers, rotate Ed25519/X25519 `.zoth` identity, optionally switch 3/5-hop circuit posture |
| `GET` | `/api/sandbox/iso-readiness` | `/mnt/zoth-dev/iso-builds` status, sandbox vs `/` disk headroom, `build-zothos-lite-iso.sh` dry-run readiness, zero-write primary confirmation |
| `GET` / `POST` | `/api/agent/providers`, `/api/agent/chat` | 9-provider / 58-model catalog and chat dispatch |
| `GET` / `POST` | `/api/cot/state`, `/api/cot/pin`, `/api/cot/recall` | Zoth-CoT working memory inspection, fact pinning (`IDENTITY`, `MISSION`, `MEMORY`, `ARSENAL`), and recall |
| `POST` | `/api/crypto/cold-sign`, `/api/ghostbyte/strip` | Offline payload signing and metadata/EXIF scrubbing |
| `GET` / `POST` | `/api/vaelor/dashboard`, `/api/vaelor/mine` | Thermal-gated Proof-of-Useful-Work telemetry and block submission |
| `GET` / `POST` | `/api/vm/status`, `/api/vm/exec`, `/api/vm/screen.png` | QEMU guest status, command execution, framebuffer snapshot |

Configure `zoth-cot-mcp` in Claude Desktop, Cursor, or Hermes Agent:

```json
{
  "mcpServers": {
    "zoth-cot": {
      "command": "python3",
      "args": ["/path/to/zothos-lite/bin/zoth_cot_mcp.py"]
    }
  }
}
```

---

## ZothOS & Zoth Studio Integration

- **Zoth Studio v2**: indexed as `zothos-lite` at [https://zoth.nullai.tech/tools/zothos-lite](https://zoth.nullai.tech/tools/zothos-lite) (`http://127.0.0.1:3000/tools/zothos-lite`).
- **ZothOS v3.4.0 CLI**: pre-linked in `/usr/local/bin/zothos-lite` and `/usr/local/bin/zothos-lite-tui`.

---

## Testing & Verification

Run the end-to-end verification suite (`bin/verify-zothos-lite.mjs`), which validates live API contracts (including `/api/privacy/status`, `POST /api/privacy/new-identity`, and `/api/sandbox/iso-readiness`), spawns an isolated ephemeral server with mock `hwmon` sensors at `82C` and `86C` to prove `force: true` cannot bypass thermal throttling/pausing, verifies `overflowPx === 0` and `imgsMissingAlt === 0` across mobile (`375x812`), tablet (`768x1024`), and desktop (`1440x900`) in headless Chrome, tests all 7 CLI binaries + ISO `--dry-run`, runs the `tests/` unit suite, and audits monotone/attribution hygiene:

```bash
npm test
gitleaks detect --source . --no-banner --redact
```

---

<details>
<summary>Repository tree</summary>

```text
zothos-lite/
├── server.js                  # loopback daemon (127.0.0.1:8145)
├── package.json               # scripts: start, test, iso:dry-run, vm:build, vm:launch
├── bin/
│   ├── zothos-lite           # system & workstation CLI
│   ├── zoth-lite-net         # Tor-grade RAM .zoth privacy enclave & Sphinx circuit CLI
│   ├── zothos-lite-tui       # Braille TUI
│   ├── zoth-lite-models      # 58-model / 9-provider router + RAM key enclave
│   ├── zoth-lite-welcome     # 5-chapter first-boot guide
│   ├── zoth-lite-storage     # external USB/NVMe + rclone sync
│   ├── zoth-lite-pkg         # modular tool installer
│   ├── zoth-cot / zoth-cot-mcp / zoth_cot_mcp.py  # MCP memory server
│   └── verify-zothos-lite.mjs # E2E verification suite
├── build/build-zothos-lite-iso.sh  # Debian 13 toram noswap ISO builder
├── vm/ (build-vm-image.sh, launch-vm.sh)  # QEMU RAM harness
├── public/ (index.html, app.js, style.css, llms.txt, og-banner.jpg)  # web desktop
├── electron/main.cjs         # desktop shell
├── tests/ (zothos-lite.test.mjs, test_lite_share.mjs)
├── prompts/ motion-edit/ data/  # media + support assets
└── README.md LICENSE netlify.toml
```

</details>

---

## License

MIT License. Copyright (c) 2026 1nc0gn30 ([`@1nc0gn30`](https://github.com/1nc0gn30)) & NullAI ([https://nullai.tech](https://nullai.tech)). See [LICENSE](LICENSE).
