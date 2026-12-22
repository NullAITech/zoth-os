---
title: "agent-voice-call"
tags: [os, daemon]
aliases: ["voice_call", "agent-voice-call"]
port: 8114
subsystem: "Voice & Audio"
status: "standby"
health_url: "http://127.0.0.1:8114/health"
repo: "/opt/agent-voice-call"
---

# agent-voice-call

Sovereign Live Voice Calling & Full-Duplex Cockpit

- **Name:** `agent-voice-call`
- **Ports:** 8114
- **Health:** `http://127.0.0.1:8114/health`
- **Stats:** `http://127.0.0.1:8114/health`
- **Repo:** `/opt/agent-voice-call`
- **Optional:** `false`

Registered in `NullAITech/src/conductor.py`. Bind is loopback unless the spec says otherwise. Civilization remains paused.

## See also

[[Zoth OS]] · [[MOC Daemons]] · [[Studio agent-voice-call|Agent Voice Call]] · [[Workstation agent-voice-call|Agent Voice Station // Full-Duplex Calling Cockpit]]