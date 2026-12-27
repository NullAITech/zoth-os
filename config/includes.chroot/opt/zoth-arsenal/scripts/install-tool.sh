#!/usr/bin/env bash
# ==============================================================================
#  ZOTH ARSENAL - Universal Tool Installer
# ==============================================================================
set -euo pipefail

TOOL_ID="${1:-}"
if [[ -z "$TOOL_ID" ]]; then
    echo "Usage: $0 <tool_id_or_package>"
    exit 1
fi

# P0: the id travels as argv and must match this charset before python3, apt,
# sudo, curl, or the network are ever touched. Anything else exits 1.
if [[ ! "$TOOL_ID" =~ ^[A-Za-z0-9._+-]+$ ]] || [[ "$TOOL_ID" == -* ]]; then
    echo "[!] Invalid tool id '$TOOL_ID' (allowed: A–Z a–z 0–9 . _ + -, no leading dash)." >&2
    exit 1
fi

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
INDEX_FILE="$HERE/manifests/index.json"

GREEN="\e[1;32m"
CYAN="\e[1;36m"
YELLOW="\e[1;33m"
RED="\e[1;31m"
RESET="\e[0m"

# argv-pinned lookup: the id never enters the python source string.
TOOL_INFO=$(python3 - "$INDEX_FILE" "$TOOL_ID" <<'PYEOF'
import json, sys
with open(sys.argv[1]) as f:
    idx = json.load(f)
tools = idx.get('tools', {})
tool = tools.get(sys.argv[2])
if not tool:
    # search by pkg name
    for t in tools.values():
        if t.get('pkg') == sys.argv[2]:
            tool = t
            break
if tool:
    print("|".join(str(tool.get(k, "")) for k in ("id", "pkg", "type", "desc")))
else:
    print('NOT_FOUND')
PYEOF
)

if [[ "$TOOL_INFO" == "NOT_FOUND" ]]; then
    # Fail-closed direct-apt path: the id already passed the charset gate
    # above (no leading dash, so no apt option injection).
    echo -e "${YELLOW}[*] '$TOOL_ID' not in curated index. Attempting direct apt install...${RESET}"
    sudo apt-get update -y
    sudo apt-get install -y "$TOOL_ID"
    exit $?
fi

IFS="|" read -r ID PKG TYPE DESC <<< "$TOOL_INFO"

# Index-integrity allowlists: these values reach sudo/apt/pip/npm/curl, so a
# hostile or typo'd index entry fails closed instead of executing.
if [[ ! "$ID" =~ ^[A-Za-z0-9._+-]+$ ]] || [[ ! "$PKG" =~ ^[A-Za-z0-9._+-]+$ ]] || [[ "$PKG" == -* ]]; then
    echo -e "${RED}[!] Index entry has unsafe id/pkg ('$ID'/'$PKG') — refusing.${RESET}"
    exit 1
fi
case "$TYPE" in
    apt|pip|npm|binary|binary_or_apt|cargo_or_apt|pip_or_apt|go_or_apt|apt_or_appimage|script) ;;
    *) echo -e "${RED}[!] Unknown install type '$TYPE' for '$ID' — refusing.${RESET}"; exit 1 ;;
esac

echo -e "${CYAN}[+] Installing $ID (${DESC})...${RESET}"

case "$TYPE" in
    apt|go_or_apt|apt_or_appimage)
        sudo apt-get update -y
        sudo apt-get install -y "$PKG"
        ;;
    pip|pip_or_apt)
        if [[ "$TYPE" == "pip_or_apt" ]] && sudo apt-get install -y "$PKG" 2>/dev/null; then
            echo -e "${GREEN}[✓] Installed $ID via apt.${RESET}"
        else
            pip install --upgrade --break-system-packages "$PKG" 2>/dev/null || pip install --upgrade "$PKG"
        fi
        ;;
    npm)
        sudo npm install -g "$PKG"
        ;;
    binary|binary_or_apt|cargo_or_apt)
        # Try apt first, fall back to specialized method
        if sudo apt-get install -y "$PKG" 2>/dev/null; then
            echo -e "${GREEN}[✓] Installed $ID via apt.${RESET}"
        else
            case "$ID" in
                ollama)
                    curl --proto =https --tlsv1.2 -fsSL https://ollama.com/install.sh | sh
                    ;;
                cline)
                    npm install -g cline 2>/dev/null || true
                    ;;
                hermes-agent)
                    /usr/local/bin/hermes setup || pip install --break-system-packages hermes-agent
                    ;;
                foundry)
                    curl --proto =https --tlsv1.2 -fL https://foundry.paradigm.xyz | bash && ~/.foundry/bin/foundryup
                    ;;
                solana-cli)
                    sh -c "$(curl -sSfL https://release.anza.xyz/stable/install)"
                    ;;
                zeditor)
                    echo -e "${YELLOW}[*] Kali 'zeditor' requires libc6 >= 2.43; installing official upstream Zed Linux build...${RESET}"
                    curl --proto =https --tlsv1.2 -fsSL https://zed.dev/install.sh | sh
                    if [[ -x "$HOME/.local/bin/zed" ]] && [[ ! -e "$HOME/.local/bin/zeditor" ]]; then
                        ln -sf "$HOME/.local/bin/zed" "$HOME/.local/bin/zeditor"
                    fi
                    ;;
                rekono)
                    echo -e "${YELLOW}[*] Kali 'rekono' requires postgresql-18 (libc6 >= 2.43); provisioning via Docker/Podman...${RESET}"
                    if command -v docker >/dev/null 2>&1; then
                        docker pull ghcr.io/pablosnt/rekono:latest || docker pull rekono/rekono:latest
                    elif command -v podman >/dev/null 2>&1; then
                        podman pull ghcr.io/pablosnt/rekono:latest || podman pull rekono/rekono:latest
                    else
                        echo -e "${RED}[!] Install docker or podman to run Rekono on Debian Trixie (libc6 2.41).${RESET}"
                        exit 1
                    fi
                    ;;
                *)
                    echo -e "${RED}[!] Automatic installer for $ID ($TYPE) encountered an issue.${RESET}"
                    exit 1
                    ;;
            esac
        fi
        ;;
    script)
        case "$ID" in
            anonsurf)
                if [[ ! -d /opt/anonsurf ]]; then
                    sudo git clone https://github.com/Und3rf10w/kali-anonsurf.git /opt/anonsurf 2>/dev/null || true
                    if [[ -d /opt/anonsurf ]]; then
                        (cd /opt/anonsurf && sudo ./installer.sh)
                    fi
                fi
                ;;
            *)
                echo -e "${YELLOW}[*] Custom script installation for $ID${RESET}"
                ;;
        esac
        ;;
esac

echo -e "${GREEN}[✓] $ID installed successfully.${RESET}"
