---
title: "Google Antigravity Agent"
tags: [os, desktop]
aliases: ["google-antigravity", "Google Antigravity Agent"]
---

# Google Antigravity Agent

Cloud agent through AGY. Hermes Agent by Nous Research is the other cloud-agent path.

## Desktop Entry Details

- **Name:** `Google Antigravity Agent`
- **Comment:** `Cloud agent through AGY`
- **Exec:** `/usr/local/bin/zoth-konsole --title "Google Antigravity CLI" -- antigravity`
- **Icon:** `/usr/share/pixmaps/zoth-ai.png`
- **Terminal:** `false`
- **Type:** `Application`
- **Categories:** `Development;AI;`
- **Startup Notify:** `true`
- **Keywords:** `google;antigravity;agy;agent;sdk;ai;`
- **File:** `/usr/share/applications/google-antigravity.desktop`

## Launch Configuration & Behavior

The desktop launcher registers the Google Antigravity Agent within the desktop application menu under the Development and AI categories. When launched, it invokes the custom terminal wrapper `/usr/local/bin/zoth-konsole` with the title `"Google Antigravity CLI"`, executing the `antigravity` agent binary within the Zoth environment with desktop startup notifications enabled.

## See also

[[Zoth OS]] · [[MOC Desktops]] · [[CLI antigravity|antigravity]] · [[CLI agy|agy]]