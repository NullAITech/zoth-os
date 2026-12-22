#!/usr/bin/env bash
# ZothOS-Lite v1.3.0 — Read-Only ISO & Repository Verification Helper
set -euo pipefail

ISO_NAME="${1:-zothos-lite-1.3.0-monotone-amd64.iso}"
REPO_URL="https://github.com/1nc0gn30/zothos-lite.git"

echo "ZothOS-Lite v1.3.0 — Amnesic Monotone Linux OS (Debian 13 Live · RAM-Only)"
echo "Portal: https://zothos-lite.nullai.tech"
echo "Source: ${REPO_URL}"
echo ""

if [ -f "${ISO_NAME}" ]; then
  echo "Computing SHA-256 for ${ISO_NAME}:"
  sha256sum "${ISO_NAME}"
  if [ -f "${ISO_NAME}.sha256" ]; then
    sha256sum -c "${ISO_NAME}.sha256"
  fi
else
  echo "No local ISO (${ISO_NAME}) found in $(pwd)."
  echo "To run the full 81-check local verification suite:"
  echo "  git clone ${REPO_URL} && cd zothos-lite && npm test"
fi
