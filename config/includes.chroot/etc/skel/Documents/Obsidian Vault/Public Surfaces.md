---
title: "Public Surfaces, Domains & Android APK Ecosystem"
date: 2026-11-06
author: "1nc0gn30 (@1nc0gn30)"
status: verified
tags:
  - canon
  - deployment
  - netlify
  - github-pages
  - android
  - apk
aliases:
  - "Live Sites"
  - "Domains"
  - "Public Surfaces"
  - "Android APKs"
cluster: Canon
stdp_weight: 0.99
---

# 🌐 Public Surfaces, Production Domains & Android APK Ecosystem

Canonical directory of live production web properties, custom domains, GitHub organizations, and signed Android APK / multi-platform binary releases engineered by **1nc0gn30 (`@1nc0gn30`) • 1nc0gn30 • NullAI Platform**.

---

## 1. Live Production Web Domains & Portals

| Surface | Live Production URL | Local Workspace / GitHub Repo | Stack & Key Features |
| :--- | :--- | :--- | :--- |
| **1nc0gn30 Sovereign Hub** | [https://1nc0gn30.si](https://1nc0gn30.si) | `/opt/sites/1nc0gn30-si` (`1nc0gn30/nealsvision`) | 360° Volumetric Character Shader Stage (Hybrid, Braille, Dither, ASCII, 3D Voxel), [[World of Zoth]] (`game.html` + `world-of-zoth.apk`), FieldKit (`fieldkit.html`), 72-Tool Directory |
| **GitHub × 1nc0gn30 Collab Portal** | [https://1nc0gn30.github.io](https://1nc0gn30.github.io) | `/opt/1nc0gn30.github.io` (`1nc0gn30/1nc0gn30.github.io`) | Interactive 3D WebGL + Unicode `U+2800` Braille & Bayer 8×8 Dither Octo-Merkaba Core, 52-week contribution matrix, ecosystem funnel |
| **1nc0gn30 Hub** | [https://1nc0gn30.si](https://1nc0gn30.si) | `/opt/1nc0gn30-si` | Personal & professional AI, full-stack, and security engineering hub |
| **757 Tech Pro** | [https://757tech.pro](https://757tech.pro) | `/opt/sites` | Hampton Roads (`757`) technical engineering & edge AI portal |
| **NullAI Platform Hub** | [https://nullai.tech](https://nullai.tech) | `/opt/nullai2026` (`1nc0gn30/nullai2026`) | Ghost Byte 3D Engine, 72 Open-Access Tools, ZothOS v3.4 + Lite v1.1, Pantheon 21, Adytum 22, `/manifest.json`, `/llms.txt` |
| **Zoth Studio v2** | [https://zoth.nullai.tech](https://zoth.nullai.tech) | `/opt/zoth-studio-v2` (`NullAITech/zoth-studio-v2`) | 72-Tool God-Mode Workstation, 8-Planet 3D Star System (`/world`), Pantheon 21, Adytum 22 Tarot 3D Engine (`/adytum`), Second Brain (`/memory`) |
| **ZothOS Official Site & Lite** | [https://zothos.nullai.tech](https://zothos.nullai.tech) | `/opt/zoth-os-website` & `/opt/zothos-lite` | Interactive Braille/Dither 3D Pyramid & Octahedron Core logo + responsive [[ZothOS-Lite Web Desktop|ZothOS-Lite v1.1]] A100 window manager |
| **ZothNet v1.2.2 Sovereign Mesh** | [https://zothnet.nullai.tech](https://zothnet.nullai.tech) | `/opt/zothnet-website` (`1nc0gn30/zothnet`) | Cobe 5KB 3D Mixnet Globe, 60fps Braille Radar, 5 First Flight Scenarios, 6 Broadcast Channels, Multi-Platform & APK Download Hub ([Mirror](https://zothnet-mesh.netlify.app)) |
| **ZML Live Studio & Spec** | [https://zml.nullai.tech](https://zml.nullai.tech) | `/opt/zml-website` & `zothnet.nullai.tech/zml/` | Split-pane 1.4ms Zoth Markup Language AST compiler, sandboxed preview, 6 starter templates, and ZothSDK bridge docs |
| **FieldKit Physical AI Portal** | [https://nullai-fieldkit.netlify.app](https://nullai-fieldkit.netlify.app) | `/opt/fieldkit` & `1nc0gn30.si/fieldkit.html` | 5-Layer Physical AI Specification, Ray-Ban Meta Smart Glasses (DAT SDK 1.0.1) + Pixel 10 Pro Spotter reference |
| **30 Days of Linux Dojo v3.4** | [https://30-days-of-linux.netlify.app](https://30-days-of-linux.netlify.app) | `/opt/30-days-of-Linux-Fundamentals` | 90 Digestible Meals (`Breakfast`, `Lunch`, `Dinner`), 60fps Braille Kernel Lattice, interactive `chmod` / FHS `/` / Pipe simulators + C TUI |
| **Product Hunt Launch** | [producthunt.com/products/zothos](https://www.producthunt.com/products/zothos?launch=zothos) | See [[Product Hunt]] | Featured badge `post_id=1276873`, Review badge `product_id=1333989` |

---

## 2. Sovereign Android APK, F-Droid & Mobile Ecosystem

All Android packages are built reproducibly via Android SDK Build-Tools (`aapt2`, `javac`, `d8`, `zipalign`, `apksigner` v1+v2+v3+v4 schemes) with zero proprietary telemetry or Google Play Services lock-in:

| Application | Signed APK Artifact / URL | Target / Verification | Key Capabilities |
| :--- | :--- | :--- | :--- |
| **ZothNet Android v1.2.2** | [`zothnet-arm64.apk`](https://zothnet.nullai.tech/downloads/zothnet-arm64.apk) (`/opt/zothnet/bin/zothnet-arm64.apk`) | Android 17 (API 37) PIE `-buildmode=pie` • Verified on **Google Pixel 10 Pro**, **Moto G 2025**, **Moto G Stylus** | Native Go ARM64 `libzothnet.so` daemon, `ZothNetService` ForegroundService, `PARTIAL_WAKE_LOCK`, `MulticastLock` (`:42069`), WebKit `:9900` workstation |
| **World of Zoth v0.2 RPG** | [`world-of-zoth.apk`](https://1nc0gn30.si/world-of-zoth.apk) (`/opt/sites/1nc0gn30-si/world-of-zoth.apk`) | Android ARM64 / Universal (`1.9 MB`) | Full 3D Lattice Cyber-RPG: 5 Acts, 18 Main Missions, 21 Pantheon Crew, Timed Parry Combat, 100% Offline |
| **Zoth Cursorz Mobile** | `/opt/zoth-cursorz/android/dist/zoth-cursorz-arm64.apk` | Android ARM64 (`TYPE_APPLICATION_OVERLAY` + `AccessibilityService`) | Multi-agent virtual pointers, 3D Braille trails, and `dispatchGesture` tap/swipe automation |
| **ZothTerm (Termux Sovereign)** | `/opt/zoth-termux/dist/zothterm-0.5_arm64-v8a.apk` | Android ARM64 / x86_64 / Universal (F-Droid compatible) | Sovereign terminal environment pre-configured for ZothOS CLI & agent bridges |
| **FieldKit Relay & Spotter** | `/opt/fieldkit` | Google Pixel 10 Pro + Ray-Ban Meta Smart Glasses (DAT SDK 1.0.1) | Sub-127ms spatial grounding, wearer-only acoustic voice gate, AES-256-GCM on-device biometric vault |

---

## 3. 8-Point Pre-Deployment Production Guardrail

Every public surface enforces the **8-Point Sovereign Production Guardrail**:
1. **AEO & SEO Schema.org `@graph`** (`WebApplication` / `SoftwareApplication` + `FAQPage`, creator `1nc0gn30 / 1nc0gn30`).
2. **`robots.txt` & `sitemap.xml`** explicitly allowing `GPTBot`, `ClaudeBot`, `PerplexityBot`, `Googlebot`, `Applebot` with `0` crawl delay.
3. **Netlify Security & SPA Redirects** (`X-Frame-Options: SAMEORIGIN`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: strict-origin-when-cross-origin`, `/* /index.html 200`).
4. **Media Hygiene & Accessibility** (100% descriptive `alt` attributes and labeled interactive controls).
5. **Full OpenGraph & Twitter Card Headers** (`og:title`, `og:description`, `og:image`, `twitter:card = "summary_large_image"`, `@1nc0gn30`).
6. **Triple-Viewport Zero Overflow** (`overflowPx === 0` at `375px` mobile, `768px` tablet, and `1440px` desktop verified via `capture.mjs`).
7. **HTML Tag Integrity & Zero-White-Page Guarantee** (`consoleErrors.length === 0`, verified via `site_guardrail.js`).
8. **100% Open-Access Utility (`$0.00`)** with optional **"☕ Buy Us a Coffee"** (`https://buy.stripe.com/3cIfZg27PdKo2D64Ocfw40X`) and Solana tip address (`GG2eQbVh8ut1BK6j1A2tz7pSySdLpD38BgyEhGcxdXoK`).

---

## Related Notes

- [[00 Home]] · [[1nc0gn30 Sovereign Hub]] · [[ZothNet Sovereign Mesh]] · [[World of Zoth]] · [[Zoth OS]] · [[ZothOS-Lite Web Desktop]] · [[Zoth Studio]] · [[30 Days of Linux Fundamentals]]
- [[Zoth Ecosystem & Public Surfaces.base]]
