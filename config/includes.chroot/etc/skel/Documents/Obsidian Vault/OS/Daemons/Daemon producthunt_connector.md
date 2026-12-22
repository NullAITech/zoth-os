---
title: "producthunt-connector"
tags: [os, daemon]
aliases: ["producthunt_connector", "producthunt-connector"]
port: 8121
subsystem: "Commerce & POD"
status: "standby"
health_url: "http://127.0.0.1:8121/health"
repo: "/opt/producthunt-connector"
---

# producthunt-connector

Product Hunt listing watchdog for ZOTHOS

- **Name:** `producthunt-connector`
- **Ports:** 8121
- **Health:** `http://127.0.0.1:8121/health`
- **Stats:** `http://127.0.0.1:8121/api/stats`
- **Repo:** `/opt/producthunt-connector`
- **Optional:** `false`

Registered in `NullAITech/src/conductor.py`. Bind is loopback unless the spec says otherwise. Civilization remains paused.

## See also

[[Zoth OS]] · [[MOC Daemons]]