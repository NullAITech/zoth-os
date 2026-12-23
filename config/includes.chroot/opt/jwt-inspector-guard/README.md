<div align="center">

# JWT Inspector Guard

Offline JWT decoder, HMAC/RSA/ECDSA verifier, claims validator, linter, DPoP tool, and JWKS simulator (Python stdlib only).

[![CI](https://github.com/NullAITech/jwt-inspector-guard/actions/workflows/ci.yml/badge.svg)](https://github.com/NullAITech/jwt-inspector-guard/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-green?style=flat-square)](LICENSE)
[![Python 3.9+](https://img.shields.io/badge/Python-3.9%2B-blue?style=flat-square)](pyproject.toml)
[![Port 8124](https://img.shields.io/badge/loopback-127.0.0.1%3A8124-lightgrey?style=flat-square)](#quickstart)

</div>

| Python | Dependencies | Default bind | Test command |
| :--- | :--- | :--- | :--- |
| `>=3.9` | `0` (stdlib only) | `127.0.0.1:8124` | `python3 -m pytest -q` |

## 30-Second Quickstart

```bash
git clone https://github.com/NullAITech/jwt-inspector-guard.git
cd jwt-inspector-guard
python3 -m pip install -e .
jwt-inspector-guard --version
jwt-inspector-guard catalog -g weak-secret-jwt | xargs -I{} jwt-inspector-guard audit "{}"
python3 server.py  # UI + REST at http://127.0.0.1:8124 (or: npm start)
```

## How It Fits Together

```mermaid
flowchart LR
    CLI["jwt-inspector-guard / jwt-guard"] --> CORE["src/jwt_inspector_guard"]
    MCP["MCP client -- stdio"] --> MS["mcp_server.py"]
    WEB["public/index.html"] --> SRV["server.py / ui_server.py :8124"]
    MS --> CORE
    SRV --> CORE
```

## CLI & API

Entry points `jwt-inspector-guard` and `jwt-guard` map to `jwt_inspector_guard.cli:main` (`pyproject.toml`). Tokens pass as argument or stdin. Most commands accept `--json`.

| Command | Use |
| :--- | :--- |
| `decode [TOKEN]` | Decode header, payload, signature |
| `verify [TOKEN] -s SECRET [-a ALG] [--iss] [--aud] [--leeway]` | Verify signature and `exp`/`nbf`/`iat`/`iss`/`aud` |
| `encode -p PAYLOAD [-s SECRET] [-a ALG] [--exp] [--sub] [--iss] [--aud] [--header]` | Mint and sign a token |
| `audit [TOKEN] [-s SECRET]` | Lint (`none` alg, alg confusion, `jku`/`x5u`/`jwk`/`kid`, weak secret, payload data) with score |
| `crack [TOKEN] [-w WORDLIST] [--max-attempts N]` | Dictionary check of HMAC secret |
| `samples` / `catalog [-c CATEGORY] [-g NAME]` | List built-in sample and CVE vectors |
| `jwks [--rotate] [-f FILE] [--resolve TOKEN]` | JWKS audit and rotation simulation |
| `timing [--test-vulnerable] [--trials N]` | Constant-time comparison benchmark |
| `dpop-create [-m METHOD] [-u URL] [-t TOKEN] [-n NONCE]` | Create RFC 9449 DPoP proof |
| `dpop-verify PROOF [-m] [-u] [-t] [-n] [--jkt=THUMBPRINT] [--max-age]` | Verify DPoP proof |
| `serve [--host H] [-p PORT] [--no-browser]` | Web UI + REST API (default `127.0.0.1:8124`) |
| `mcp` | MCP stdio server (`python3 -m jwt_inspector_guard mcp`) |
| `diagnostics` / `doctor` / `platform`, `test` | Platform diagnostics, built-in self-test |

REST base `http://127.0.0.1:8124` (`server.py`; `PORT` or `JWT_GUARD_PORT` overrides). `GET /health`, `/api/health`. `POST`:

| Route | Action |
| :--- | :--- |
| `/api/decode` | Decode token |
| `/api/verify`, `/api/validate` | Signature and claims check |
| `/api/audit`, `/api/inspect` | Lint report; decode + validate + audit |
| `/api/catalog`, `/api/crack`, `/api/mint` | Samples; dictionary check; sign token |
| `/api/entropy`, `/api/tamper` | Secret entropy; tamper helpers |
| `/api/jwks`, `/api/timing` | JWKS audit; timing benchmark |
| `/api/dpop/create`, `/api/dpop/verify` | DPoP proofs |
| `/api/diagnostics` | Platform diagnostics |

```bash
curl -s http://127.0.0.1:8124/health
curl -s -X POST http://127.0.0.1:8124/api/catalog -H 'Content-Type: application/json' -d '{}'
```

MCP stdio (`mcp_server.py`): `jwt_decode`, `jwt_verify`, `jwt_encode`, `jwt_audit_security`, `jwt_crack_secret`, `jwt_list_samples`, `jwt_diagnostics`, `jwt_audit_jwks`, `jwt_timing_defense_audit`, `jwt_create_dpop_proof`, `jwt_verify_dpop_proof`.

```json
{ "mcpServers": { "jwt-inspector-guard": { "command": "python3", "args": ["-m", "jwt_inspector_guard", "mcp"] } } }
```

## Tests

```bash
python3 -m pytest -q   # or: npm test
jwt-inspector-guard test
```

Server tests bind ephemeral ports. `scripts/verify_ui.py` checks a running server (`JWT_GUARD_URL`).

<details>
<summary>Repository tree</summary>

```
server.py                  # loopback Web + REST entry (127.0.0.1:8124)
pyproject.toml             # pip metadata, console scripts, pytest config
package.json               # npm start/serve/test, bin/jwt-guard.js
bin/jwt-guard.js           # node launcher
bin/jwt-inspector-guard    # shell wrapper
bin/jwt-inspector-guard-tui# status TUI
src/jwt_inspector_guard/   # cli.py mcp_server.py ui_server.py token_parser.py
                           # base64_url.py claims_validator.py crypto_engine.py
                           # security_linter.py dpop_guard.py jwks_manager.py
                           # timing_defense.py catalog.py models.py
public/index.html          # browser workstation
tests/                     # pytest suite (test_*.py)
scripts/verify_ui.py       # UI check harness
electron/main.cjs          # desktop shell
LICENSE                    # MIT
```

</details>

## License

MIT — see [LICENSE](LICENSE). Built by Neal Frazier Tech ([@1nc0gn30](https://github.com/1nc0gn30)) for the [NullAI Platform](https://nullai.tech).
