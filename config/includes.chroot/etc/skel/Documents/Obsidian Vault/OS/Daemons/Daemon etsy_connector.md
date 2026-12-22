---
title: "etsy-connector"
tags: [os, daemon]
aliases: ["etsy_connector", "etsy-connector"]
port: 8108
subsystem: "Commerce & POD"
status: "standby"
health_url: "http://127.0.0.1:8108/health"
repo: "/opt/etsy-connector"
---

# etsy-connector

Etsy Open API v3 & Antigravity MCP Suite

- **Name:** `etsy-connector`
- **Ports:** 8108
- **Health:** `http://127.0.0.1:8108/health`
- **Stats:** `http://127.0.0.1:8108/api/stats`
- **Repo:** `/opt/etsy-connector`
- **Optional:** `false`

Registered in `NullAITech/src/conductor.py`. Bind is loopback unless the spec says otherwise. Civilization remains paused.

## See also

[[Zoth OS]] · [[MOC Daemons]] · [[Studio etsy-connector|Etsy Connector]] · [[Workstation etsy-connector|Etsy Connector // Open API v3 & MCP Bridge]] · [[CLI etsy-connector|etsy-connector]] · [[Unit etsy-connector.service|etsy-connector.service]]