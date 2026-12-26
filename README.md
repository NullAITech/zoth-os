<div align="center">

<img src="assets/brand/zothos-x-launch-banner.jpg" alt="ZOTHOS Linux v3.4.0 — Debian 13 KDE Plasma 6.3 OS for Local AI Agents & Security Engineering" width="100%" />

<br />

# ZOTHOS Linux v3.4.0

**Debian 13 (Trixie) + KDE Plasma 6.3 Workstation OS for Local AI Agents, Cryptographic Secrets & Security Engineering**

[![Base](https://img.shields.io/badge/Debian%2013-Trixie%20%C2%B7%20Kernel%206.12-D70A53?style=flat-square)](https://www.debian.org)
[![Desktop](https://img.shields.io/badge/KDE%20Plasma-6.3%20plasmax11-1D99F3?style=flat-square)](https://kde.org/plasma-desktop/)
[![Binaries](https://img.shields.io/badge/Chroot%20CLIs-444%20Binaries-D4AF37?style=flat-square)](#core-cli--daemon-architecture)
[![Tests](https://img.shields.io/badge/Pytest-167%20Passed-15803D?style=flat-square)](#building--verifying-the-iso)
[![License: MIT](https://img.shields.io/badge/License-MIT-101828?style=flat-square)](LICENSE)

[Website](https://zoth.tech/os) &nbsp;&middot;&nbsp; [ISO Releases](https://github.com/NullAITech/zoth-os/releases) &nbsp;&middot;&nbsp; [Zoth Studio](https://zoth.tech) &nbsp;&middot;&nbsp; [Verify Signatures](docs/VERIFYING.md) &nbsp;&middot;&nbsp; [Security Scope](SECURITY.md)

</div>

---

<table>
  <tr>
    <td align="center" width="25%"><strong>444</strong><br /><sub>Prebuilt Chroot Binaries</sub></td>
    <td align="center" width="25%"><strong>75+</strong><br /><sub>Kali &amp; Parrot Security Tools</sub></td>
    <td align="center" width="25%"><strong>167</strong><br /><sub>Automated Hygiene Tests</sub></td>
    <td align="center" width="25%"><strong>x86_64</strong><br /><sub>Hybrid UEFI / BIOS Live ISO</sub></td>
  </tr>
</table>

## Visual Tour

<table>
  <tr>
    <td width="50%">
      <img src="docs/screenshots/zothos-desktop.png" alt="ZOTHOS 3.4 KDE Plasma 6.3 Desktop" width="100%" />
      <p align="center"><sub><strong>KDE Plasma 6.3</strong> · SDDM session <code>plasmax11</code> · Deterministic 4-Folder Desktop &amp; Gold Cursors</sub></p>
    </td>
    <td width="50%">
      <img src="docs/screenshots/zoth-cockpit-gold.png" alt="Zoth Cockpit & Daemon Control Deck" width="100%" />
      <p align="center"><sub><strong>Zoth Cockpit</strong> · Local Loopback Daemons, Swarm &amp; Telemetry</sub></p>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img src="docs/screenshots/zoth-vault.png" alt="Zoth Sovereign Secrets Vault" width="100%" />
      <p align="center"><sub><strong>Sovereign Vault (<code>zoth-vault</code>)</strong> · Argon2id + ChaCha20-Poly1305 Secrets Daemon</sub></p>
    </td>
    <td width="50%">
      <img src="docs/screenshots/kickoff-menu.png" alt="ZothOS Kickoff Application Menu" width="100%" />
      <p align="center"><sub><strong>Curated Kickoff Menu</strong> · AI Agents, Security Arsenal &amp; Dev Workstations</sub></p>
    </td>
  </tr>
</table>

<details>
<summary><strong>More workstation screenshots (Aider, Netlify Ops, Streamlit, Tor, Burp Suite)</strong></summary>
<br />

| Aider AI Workstation | Netlify CLI Deck |
| :---: | :---: |
| ![Aider Workstation](docs/screenshots/aider-workstation.png) | ![Netlify CLI Deck](docs/screenshots/zoth-netlify.png) |

| Streamlit ML Station | Tor Browser &amp; Security Tools |
| :---: | :---: |
| ![Streamlit Station](docs/screenshots/zoth-streamlit.png) | ![Tor Browser](docs/screenshots/tor-browser.png) |

</details>

---

## Hermetic desktop

The interactive wallpaper is `org.zothos.interactive`. Four house realities remain: gold, ghost, matrix, and incognito. Eight more recolor the desktop, the type, the cursor, and a short cue.

`zoth-mode temple` applies Lunar Temple. The wallpaper Ask plate, and `zoth-reality ask`, take a sentence. A clear phrase is matched on this machine. A sentence that does not match is offered to Ollama on `127.0.0.1:11434` and must come back as one reality id.

The eight scenes are an orrery on a stone plinth, a black-sun eclipse, a vaulted star chart, a marble colonnade, a comet procession, a lunar temple, a drowned nave, and a zodiac chamber. Interface type is Cinzel, Cormorant Garamond, or Orbitron. Each reality draws its own cursor and plays its own rhythm. The field guide is [docs/HERMETIC_REALITIES.md](docs/HERMETIC_REALITIES.md). The operator runbook is [docs/OPERATIONS.md](docs/OPERATIONS.md). The source audit is [docs/PRODUCT_SOURCE_AUDIT.md](docs/PRODUCT_SOURCE_AUDIT.md). The public showcase is [zoth-tech.netlify.app/os](https://zoth-tech.netlify.app/os).

## Core Capabilities

| Pillar | Stack | Highlights |
| :--- | :--- | :--- |
| **OS Foundation** | **Debian 13 Trixie · Linux 6.12** | Tri-repository APT pinning (Debian 13 + Kali Rolling + Parrot Security), stock KMS/DRM graphics, hybrid UEFI/BIOS Calamares installer with optional LUKS encryption. |
| **AI Agent Suite** | **AGY · Hermes · Muse · Ollama · Aider** | Pre-wired for local & multi-model autonomous coding agents, Google Colab CLI (`colab`) burst GPUs, and 24/7 off-laptop VPS orchestration via **`zoth-vps`**. |
| **Secrets & Privacy** | **`zoth-vault` · Ghostmode · Tor** | Local loopback secrets daemon (`127.0.0.1:8787`, Argon2id + ChaCha20-Poly1305), memory-only child process injection, one-touch Tor routing & MAC spoofing. |
| **Zoth Studio Arsenal** | **88 Tools · 45 Workstations** | Full CLI and loopback daemon parity with [Zoth Studio v2](https://github.com/NullAITech/zoth-studio-v2) (`127.0.0.1:3000`), Neuro-Memory (`:8094`), Vaelor L1 (`:8140`), Swarm (`:8141`), and Memory Vault (`:8161`). |
| **Companion Edition** | **[ZothOS-Lite v1.3](https://github.com/NullAITech/zothos-lite)** | Tails-style amnesic RAM-only edition with AZOTH `U+2800` Braille agent, Kokoro ONNX voice, `zoth-cot` SHA-256 thought chain, and 75+ CLI tools. |

---

## Core CLI & Daemon Architecture

```mermaid
flowchart TB
    User["Operator (KDE Plasma 6.3 / Terminal)"] --> CLI["444 Chroot CLI Binaries (/usr/local/bin)"]
    CLI --> Agents["AI Agents<br/>agy · hermes · muse · aider · colab"]
    CLI --> VPS["zoth-vps v2.6<br/>24/7 VPS Doctor, Disk, CI-Heal & SSH Tunnels"]
    CLI --> Vault["zoth-vault (:8787)<br/>Argon2id + ChaCha20-Poly1305"]
    CLI --> Studio["Zoth Studio v2 (:3000)<br/>86 Loopback Workstations (:5173–:9995)"]
    CLI --> Sec["Security & Privacy<br/>Ghostmode · Tor · Nmap · Burp · Caido · Ghidra"]
    Studio --> Mem["Neuro-Memory (:8094) & Memory Vault (:8161)"]
```

### Everyday Sovereign Commands

```bash
zoth-vault status          # Unlock & inspect local Argon2id encrypted secrets vault
zoth-vps doctor            # Run 20-point automated 24/7 VPS health, backup, CI & API check
zoth-vps disk              # Unified local (zoth-disk-guard) + VPS storage, swap & journal audit
zoth-vps tunnel            # Forward private VPS dashboards (Mission Control, Kuma, n8n, Webchat)
zoth-test-fleet --all      # Run multi-repo test sweep & self-healing gate (zoth-test-heal)
zoth-memory-vault recall   # Search past Hermes + AGY sessions & unfinished threads
zoth-ghostmode on          # Enable Tor transparent routing & ephemeral MAC/hostname
zoth-sandbox status        # Verify dual-boot /mnt/zoth-dev isolation, repos & chroot integrity
zothnet-tor-mode status    # Inspect 3/5-hop Sphinx mixnet, socks5h:// proxy & cover chaff
```

---

## Installation & Live Boot

### 1. Download & Verify the ISO

Download the latest split or full ISO from [**GitHub Releases**](https://github.com/NullAITech/zoth-os/releases), rejoin parts if applicable, and verify checksums + Cosign signature (see [`docs/VERIFYING.md`](docs/VERIFYING.md)):

```bash
sha256sum -c zothos-3.4-amd64.iso.sha256
```

### 2. Flash to USB (`>= 16 GB`)

```bash
lsblk -d -o NAME,MODEL,SIZE,TRAN      # Confirm exact target USB device (e.g. /dev/sdX)
sudo dd if=zothos-3.4-amd64.iso of=/dev/sdX bs=4M status=progress oflag=sync
```

Boot via UEFI, explore the Live Desktop (`toram` supported), or launch **Install ZothOS** (Calamares) for full-disk or dual-boot installation.

---

## Building & Verifying the ISO

```bash
git clone https://github.com/NullAITech/zoth-os.git
cd zoth-os

# Run full hygiene, wrapper parity & security test suite (167 passed, 1 skipped on this tree)
pytest -q
bash tools/scan-secrets.sh

# Build fresh hybrid UEFI/BIOS ISO (Debian 13 host, ~30 GB free disk required).
# VERSION 3.4.0 → zothos-3.4-amd64.iso. On this host that file is
# /mnt/zoth-dev/iso-builds/zothos-3.4-amd64.iso. build-iso.sh deletes live_workspace first.
sudo bash build/build-iso.sh
```

<details>
<summary><strong>Repository structure, hotkeys &amp; security verification links</strong></summary>

```text
zoth-os/
├── build/                 # build-iso.sh, pack-iso.sh, split-iso.sh, sign-release.sh
├── config/includes.chroot/
│   ├── usr/local/bin/     # 444 verified ZothOS CLI binaries & wrappers
│   └── etc/skel/          # Deterministic 4-folder KDE Plasma 6.3 desktop layout
├── docs/                  # VERIFYING.md, OPENSSF_BEST_PRACTICES.md, screenshots
├── installer/calamares/   # Calamares 24K UEFI/BIOS installer branding & modules
├── package-lists/         # Debian 13, Kali Rolling & Parrot Security package manifests
└── tests/                 # 28 pytest files (167 passed, 1 live-daemon skip)
```

- **Security & Trust:** [`SECURITY.md`](SECURITY.md) &middot; [`docs/VERIFYING.md`](docs/VERIFYING.md) &middot; [`REPRODUCIBLE_BUILDS.md`](REPRODUCIBLE_BUILDS.md) &middot; [`docs/DUALBOOT_SANDBOX.md`](docs/DUALBOOT_SANDBOX.md)
- **Desktop Hotkeys:** `Meta` (Kickoff Menu) &middot; `Ctrl+Alt+T` (Konsole) &middot; `Meta+V` (Zoth Vault) &middot; `Meta+S` (Zoth Studio)

</details>

---

## License & Attribution

100% free and open-source under the [MIT License](LICENSE). Optional patronage: [Buy Us a Coffee](https://buy.stripe.com/3cIfZg27PdKo2D64Ocfw40X).

Engineered by **Neal Frazier Tech** ([@1nc0gn30](https://github.com/1nc0gn30)) &bull; **NullAI Platform** ([nullai.tech](https://nullai.tech)) &bull; Mirrors: [NullAITech/zoth-os](https://github.com/NullAITech/zoth-os) &middot; [1nc0gn30/zoth-os](https://github.com/NullAITech/zoth-os).

---

**Ecosystem:** [nullai.tech](https://nullai.tech) · [zoth.tech](https://zoth.tech) · [1nc0gn30.si](https://1nc0gn30.si) · [nealfrazier.tech](https://www.nealfrazier.tech)
