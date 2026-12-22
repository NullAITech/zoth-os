---
title: "Zoth Civilization Hub \u2014 Complete Developer & End-User Walkthrough"
tool_id: zoth-civilization
category: Swarm & Core
local_port: 9393
studio_route: http://127.0.0.1:3000/tools/zoth-civilization
cli_binary: /usr/local/bin/zoth-civilization
repo_path: /opt/zoth-civilization
status: VERIFIED_12_STEP_GALLERY
updated: '2026-10-31'
tags:
- tool
---

# Zoth Civilization Hub (`zoth-civilization`) — Complete Developer & End-User Walkthrough

> **100% Free & Open-Access Sovereign Tool** — Zero paywalls, zero blur locks, zero feature gates. Built by **1nc0gn30 • NullAI (`@1nc0gn30`) • NullAI Platform**. Support via [Stripe Buy Us a Coffee](https://buy.stripe.com/3cIfZg27PdKo2D64Ocfw40X) or Solana (`GG2eQbVh8ut1BK6j1A2tz7pSySdLpD38BgyEhGcxdXoK`).

---

## Part 1: Developer Architecture & Verification Walkthrough

### Step 1: Repository Structure & Sovereign Server Architecture
Developers cloning or inspecting `/opt/zoth-civilization` can verify the Express/Node.js backend (`server.js` on port `9393`), the 23-agent Pantheon simulation engine (`public/app.js`), the B.O.T.A. Tarot Adytum Chamber (`tarot_knowledge.js`), and the automated pytest suite (`tests/test_zoth_civilization.py`).

![Step 1: Developer Repository Architecture](~/Documents/Obsidian%20Vault/Studio/Tools/Artifacts/zoth-civilization/zoth-civilization_01_dev_repo_architecture.jpg)

### Step 2: Automated Pytest Verification Suite (`pytest -v`)
Running `pytest -v` in `/opt/zoth-civilization` verifies live `/api/state` and `/api/adytum` endpoints on port `9393`, confirming 23 active Pantheon sovereigns and 22 Hermetic B.O.T.A. Tarot keys (`2 passed in 0.73s`).

![Step 2: Developer Pytest Verification Suite](~/Documents/Obsidian%20Vault/Studio/Tools/Artifacts/zoth-civilization/zoth-civilization_02_dev_pytest_suite.jpg)

### Step 3: REST API & Pantheon State Contracts
Querying `GET http://127.0.0.1:9393/api/state` and `GET http://127.0.0.1:9393/api/adytum` returns the live simulation state (Day 17, >1.39M ticks, 23 agents across Capital, Nova Zoth, Sol Crypta, Adytum, and HexForge, plus 22 Tarot keys).

![Step 3: Developer REST API & Pantheon Contracts](~/Documents/Obsidian%20Vault/Studio/Tools/Artifacts/zoth-civilization/zoth-civilization_03_dev_api_mcp_contracts.jpg)

---

## Part 2: End-User ZothOS CLI & TUI Walkthrough

### Step 4: Global ZothOS Binary Resolution & CLI Help (`zoth-civilization --help`)
End users on ZothOS can run `which -a zoth-civilization` and `zoth-civilization --help` to inspect all supported CLI flags (`--status`, `--agents`, `--adytum`, `--json`).

![Step 4: End-User CLI Help & Binary Installation](~/Documents/Obsidian%20Vault/Studio/Tools/Artifacts/zoth-civilization/zoth-civilization_04_user_cli_help_install.jpg)

### Step 5: Live Pantheon Status & Agent Roster via CLI (`--status` & `--agents`)
Running `zoth-civilization --status --json` and `zoth-civilization --agents --json` inspects the live simulation tick count, current Imperator (`Thoth`), and the active roles and zones of the Pantheon sovereigns.

![Step 5: End-User CLI Pantheon Status & Agents](~/Documents/Obsidian%20Vault/Studio/Tools/Artifacts/zoth-civilization/zoth-civilization_05_user_cli_workflow_a.jpg)

### Step 6: Hermetic Adytum Tarot Telemetry via CLI (`--adytum --json`)
Running `zoth-civilization --adytum --json` queries the 22 Keys of Ageless Wisdom, active temple rotations, and initiate assignments directly from the terminal.

![Step 6: End-User CLI Adytum Telemetry](~/Documents/Obsidian%20Vault/Studio/Tools/Artifacts/zoth-civilization/zoth-civilization_06_user_cli_workflow_b.jpg)

---

## Part 3: Standalone Web Workstation & Zoth Studio v2 God-Mode GUI

### Step 7: Standalone Web Workstation (`http://127.0.0.1:9393`) — 3D Planet & Pixel World
Opening `http://127.0.0.1:9393` launches the Zoth Civilization Hub directly into the interactive 3D Planet & Colony Sights view (Capital, Nova Zoth, Sol Crypta, Adytum, HexForge) with live Imperator status (`Thoth`), 11,206 memories, and 100% open-access support links.

![Step 7: Standalone Workstation 3D Planet View](~/Documents/Obsidian%20Vault/Studio/Tools/Artifacts/zoth-civilization/zoth-civilization_07_gui_standalone_dark_home.jpg)

### Step 8: Standalone Web Workstation — Adytum Chamber & 22 Keys of Ageless Wisdom
Switching to the **Adytum Chamber** tab displays the interactive B.O.T.A. Tarot Key deck (Key 0 *The Fool — Aleph • 11th Path Scintillating Intelligence*), active key bearers (`Vigil`, `Mercury`), and Grove Registry stalls.

![Step 8: Standalone Workstation Adytum Chamber](~/Documents/Obsidian%20Vault/Studio/Tools/Artifacts/zoth-civilization/zoth-civilization_08_gui_standalone_interactive_a.jpg)

### Step 9: Standalone Web Workstation — Living Minds (The Reliquary of Minds)
Switching to the **Living Minds** tab opens *The Reliquary of Minds* across all 23 Sovereigns and 11,213 memories (`2,182 Hold-close`, `9,004 Ordinary`, `27 Repressed`), displaying high-resolution portrait cards and soul records (e.g., `Azoth — Sovereign Alchemist & Prime Architect`).

![Step 9: Standalone Workstation Living Minds Reliquary](~/Documents/Obsidian%20Vault/Studio/Tools/Artifacts/zoth-civilization/zoth-civilization_09_gui_standalone_interactive_b.jpg)

### Step 10: Zoth Studio v2 God-Mode Route (`http://127.0.0.1:3000/tools/zoth-civilization`)
Navigating to `/tools/zoth-civilization` inside Zoth Studio v2 provides the unified God-Mode header, local `:9393` enclave badge, CLI quick-copy bar, and embedded Interactive Enclave Workstation.

![Step 10: Zoth Studio v2 God-Mode Overview](~/Documents/Obsidian%20Vault/Studio/Tools/Artifacts/zoth-civilization/zoth-civilization_10_gui_studio_godmode_overview.jpg)

### Step 11: Zoth Studio v2 God-Mode — Interactive 21-Agent Swarm & Civilization Multiplexer
Scrolling into the Interactive Enclave Workstation inside Zoth Studio v2 showcases the live U+2800 Braille / Bayer 8×8 dither visualizer and interactive Byzantine Civilization Hub controls.

![Step 11: Zoth Studio v2 God-Mode Interactive Workstation](~/Documents/Obsidian%20Vault/Studio/Tools/Artifacts/zoth-civilization/zoth-civilization_11_gui_studio_godmode_interactive.jpg)

### Step 12: Mobile Responsive Viewport (`390x844` — Zero Horizontal Overflow)
Verified on a `390x844` mobile viewport with `scrollWidth === 390` (`overflowPx === 0`), stacked Cross Banner of the 4 Elements, scrollable tab bar, and responsive 3D Planet dock.

![Step 12: Mobile 390px Responsive Verification](~/Documents/Obsidian%20Vault/Studio/Tools/Artifacts/zoth-civilization/zoth-civilization_12_gui_mobile_390px.jpg)


---

## Sovereign 5-Layer Architecture & Second Brain Topology

```mermaid
flowchart LR
    subgraph L1["1. ZothOS v3.4 CLI & Braille TUI"]
        CLI["/usr/local/bin/zoth-civilization"]
        TUI["/usr/local/bin/zoth-civilization-tui<br/>(U+2800 2x4 Sub-Pixel Braille)"]
    end

    subgraph L2["2. Standalone Workstation"]
        WEB["http://127.0.0.1:9393<br/>REST API & /health"]
    end

    subgraph L3["3. Zoth Studio v2 & ZothOS-Lite"]
        STUDIO["http://127.0.0.1:3000/tools/zoth-civilization<br/>God-Mode Component"]
        LITE["http://127.0.0.1:8145<br/>ZothOS-Lite Web Desktop"]
    end

    subgraph L4["4. Obsidian Second Brain & STDP Cortex"]
        TRACKER["http://127.0.0.1:8151<br/>Zoth Obsidian Tracker"]
        NEURO["http://127.0.0.1:8094<br/>Neuro-Memory STDP Cortex"]
        VAULT["Studio/Tools/Studio zoth-civilization.md"]
    end

    CLI --> WEB
    TUI --> WEB
    WEB <--> STUDIO
    WEB <--> LITE
    WEB --> TRACKER
    TRACKER <--> VAULT
    VAULT <--> NEURO
```

### ZothOS v3.4 TUI & Obsidian Second Brain Sync
- **Unicode `U+2800` Braille TUI**: `zoth-civilization-tui --status` / `zoth-civilization-tui --json`
- **Zoth Obsidian Tracker (`:8151`)**: `zoth-obsidian-tracker --verify`
- **Connected Canon Notes**: [[00 Home]] · [[Zoth OS]] · [[Zoth Studio]] · [[ZothOS-Lite Web Desktop]] · [[Zoth Memory]] · [[Public Surfaces]]
