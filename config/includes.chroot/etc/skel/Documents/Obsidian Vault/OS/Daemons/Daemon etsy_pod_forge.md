---
title: "etsy-pod-forge"
tags: [os, daemon]
aliases: ["etsy_pod_forge", "etsy-pod-forge"]
port: 8107
subsystem: "Commerce & POD"
status: "standby"
health_url: "http://127.0.0.1:8107/api/health"
repo: "/opt/etsy-pod-forge"
---

# etsy-pod-forge

Autonomous Etsy POD & Listing Studio

- **Name:** `etsy-pod-forge`
- **Ports:** 8107
- **Health:** `http://127.0.0.1:8107/api/health`
- **Stats:** `http://127.0.0.1:8107/api/stats`
- **Repo:** `/opt/etsy-pod-forge`
- **Optional:** `false`

Registered in `NullAITech/src/conductor.py`. Bind is loopback unless the spec says otherwise. Civilization remains paused.

## See also

[[Zoth OS]] · [[MOC Daemons]] · [[Studio etsy-pod-forge|Etsy POD Forge]] · [[Workstation etsy-pod-forge|Etsy POD Forge // Print-on-Demand Studio]] · [[CLI etsy-pod-forge|etsy-pod-forge]] · [[Unit etsy-pod-forge.service|etsy-pod-forge.service]]