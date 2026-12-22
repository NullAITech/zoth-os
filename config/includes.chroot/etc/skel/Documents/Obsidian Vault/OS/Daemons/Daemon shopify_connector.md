---
title: "shopify-connector"
tags: [os, daemon]
aliases: ["shopify_connector", "shopify-connector"]
port: 8113
subsystem: "Commerce & POD"
status: "standby"
health_url: "http://127.0.0.1:8113/health"
repo: "/opt/shopify-connector"
---

# shopify-connector

Shopify GraphQL Admin & POD Sync Engine

- **Name:** `shopify-connector`
- **Ports:** 8113
- **Health:** `http://127.0.0.1:8113/health`
- **Stats:** `http://127.0.0.1:8113/api/stats`
- **Repo:** `/opt/shopify-connector`
- **Optional:** `false`

Registered in `NullAITech/src/conductor.py`. Bind is loopback unless the spec says otherwise. Civilization remains paused.

## See also

[[Zoth OS]] · [[MOC Daemons]] · [[Studio shopify-connector|Shopify Connector]] · [[Workstation shopify-connector|Shopify Connector // GraphQL Admin & POD Sync Engine]]