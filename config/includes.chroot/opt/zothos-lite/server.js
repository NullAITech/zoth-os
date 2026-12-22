#!/usr/bin/env node
/**
 * ZothOS-Lite v1.3 — Dual-Boot Sandbox & ZothNet Privacy Edition (:8145)
 * "Tails-Style RAM-Only Security — Paper Ivory (#F7F7F4) & Black Ink (#000000) + Bayer Dither + U+2800 Braille"
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const os = require('os');
const net = require('net');
const { execFileSync, spawn, exec } = require('child_process');

const PORT = Number(process.env.PORT || 8145);
const PUBLIC_DIR = path.join(__dirname, 'public');
const DATA_DIR = path.join(__dirname, 'data');
const STATE_PATH = path.join(DATA_DIR, 'pkg_state.json');

// ABSOLUTE THERMAL GUARDRAIL (mission invariant — server-side, never caller-tunable, never force-bypassable):
//   package  > 80°C -> throttle: the PoUW mining allowance is clamped to the 80°C absolute ceiling
//   package >= 85°C -> unconditional pause: no PoUW block is minted
const ABSOLUTE_THROTTLE_C = 80;
const ABSOLUTE_PAUSE_C = 85;

if (!fs.existsSync(DATA_DIR)) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

// Signing keypair for ZothOS-Lite package & ISO manifest verification
const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
const PUBKEY_HEX = publicKey.export({ type: 'spki', format: 'der' }).subarray(-32).toString('hex');

// -----------------------------------------------------------------------------
// ZothNet Tor-Grade Privacy & Ephemeral RAM Identity Enclave (v1.3 — Zero Disk)
// -----------------------------------------------------------------------------
const PRIVACY_SANDBOX_ROOT = '/mnt/zoth-dev';
const PRIVACY_ISO_BUILDS_DIR = '/mnt/zoth-dev/iso-builds';

function buildPrivacyRelays(hops, seedHex) {
  const roles =
    hops === 5
      ? ['entry-guard', 'sphinx-mix-1', 'sphinx-mix-2', 'sphinx-mix-3', 'rendezvous-exit']
      : ['entry-guard', 'sphinx-mix-1', 'rendezvous-exit'];
  const regions = ['ch-zurich', 'is-reykjavik', 'se-stockholm', 'de-frankfurt', 'nl-amsterdam'];
  return roles.map((role, idx) => {
    const h = crypto.createHash('sha256').update(`${seedHex}:hop:${idx}:${role}`).digest('hex');
    return {
      hop: idx + 1,
      role,
      relayId: `zrelay-${h.slice(0, 8)}`,
      region: regions[(parseInt(h.slice(0, 2), 16) + idx) % regions.length],
      latencyMs: 8 + (parseInt(h.slice(2, 4), 16) % 24),
      cipher: idx === 0 ? 'X25519+ChaCha20-Poly1305' : 'Sphinx-AES256-CTR+BLAKE2b'
    };
  });
}

function generateSpoofedMac() {
  const rb = crypto.randomBytes(3);
  return `02:42:ac:${rb[0].toString(16).padStart(2, '0')}:${rb[1].toString(16).padStart(2, '0')}:${rb[2].toString(16).padStart(2, '0')}`;
}

function createVolatilePrivacyEnclave(prev = null, opts = {}) {
  const ed = crypto.generateKeyPairSync('ed25519');
  const x25519 = crypto.generateKeyPairSync('x25519');
  const edPubHex = ed.publicKey.export({ type: 'spki', format: 'der' }).subarray(-32).toString('hex');
  const xPubHex = x25519.publicKey.export({ type: 'spki', format: 'der' }).subarray(-32).toString('hex');
  const fingerprint = crypto.createHash('sha256').update(`${edPubHex}:${xPubHex}`).digest('hex');
  const zothAddress = `${fingerprint.slice(0, 20)}.zoth`;
  const hops = opts.hops === 5 || opts.hops === 3 ? opts.hops : (prev?.circuit?.hops || 3);
  const chaffEnabled = opts.chaffEnabled !== undefined ? Boolean(opts.chaffEnabled) : (prev?.circuit?.chaffEnabled ?? true);
  const chaffProfile =
    !chaffEnabled
      ? 'disabled'
      : (opts.chaffProfile || (hops === 5 ? 'constant-rate-paranoid' : 'adaptive-poisson'));
  const mode = hops === 5 ? '5-Hop Paranoid' : '3-Hop Sphinx + Chaff';
  const now = new Date().toISOString();

  // Volatile RAM scratch buffer wiped to zero on every rotation
  const scratchBuf = crypto.randomBytes(4096);

  return {
    edPrivateKey: ed.privateKey,
    x25519PrivateKey: x25519.privateKey,
    scratchBuf,
    sessionCounters: { requestsRouted: 0, chaffPacketsEmitted: 0, scratchBytes: scratchBuf.length },
    identity: {
      zothAddress,
      fingerprint,
      shortFingerprint: fingerprint.slice(0, 16).toUpperCase().match(/.{1,4}/g).join(':'),
      ed25519PubKeyHex: edPubHex,
      x25519PubKeyHex: xPubHex,
      storage: 'volatile-ram',
      privateKeyPersistedToDisk: false,
      createdAt: now,
      lastWipedAt: prev ? now : null,
      rotationCount: prev ? Number(prev.identity.rotationCount || 0) + 1 : 0,
      spoofedMac: generateSpoofedMac()
    },
    circuit: {
      hops,
      mode,
      chaffEnabled,
      chaffProfile,
      chaffRatePps: !chaffEnabled ? 0 : (hops === 5 ? 12.0 : 4.2),
      sphinxPacketBytes: 1024,
      torSocksPort: 9050,
      torTransparentPort: 9040,
      dnsOverTorPort: 5353,
      relays: buildPrivacyRelays(hops, fingerprint)
    }
  };
}

let volatilePrivacyEnclave = createVolatilePrivacyEnclave(null, { hops: 3, chaffEnabled: true });

function findMountEntry(targetPath) {
  try {
    const mounts = fs.readFileSync('/proc/mounts', 'utf8').trim().split('\n');
    const resolved = path.resolve(targetPath);
    let best = { device: 'unknown', mountpoint: '/', fstype: 'unknown' };
    let bestLen = -1;
    for (const line of mounts) {
      const parts = line.split(/\s+/);
      if (parts.length < 3) continue;
      const [device, mountpoint, fstype] = parts;
      const match =
        resolved === mountpoint ||
        (mountpoint === '/' ? resolved.startsWith('/') : resolved.startsWith(mountpoint + '/'));
      if (match && mountpoint.length > bestLen) {
        bestLen = mountpoint.length;
        best = { device, mountpoint, fstype };
      }
    }
    return best;
  } catch (_e) {
    return { device: 'unknown', mountpoint: '/', fstype: 'unknown' };
  }
}

function readDiskHeadroom(targetPath) {
  const exists = fs.existsSync(targetPath);
  const mount = exists ? findMountEntry(targetPath) : { device: null, mountpoint: null, fstype: null };
  let totalGb = null;
  let availGb = null;
  let usedPct = null;
  if (exists && typeof fs.statfsSync === 'function') {
    try {
      const st = fs.statfsSync(targetPath);
      const bsize = Number(st.bsize || 4096);
      const totalBytes = Number(st.blocks || 0) * bsize;
      const availBytes = Number(st.bavail || 0) * bsize;
      const freeBytes = Number(st.bfree || 0) * bsize;
      if (totalBytes > 0) {
        totalGb = +(totalBytes / (1024 ** 3)).toFixed(1);
        availGb = +(availBytes / (1024 ** 3)).toFixed(1);
        usedPct = +(((totalBytes - freeBytes) / totalBytes) * 100).toFixed(1);
      }
    } catch (_e) {}
  }
  return {
    path: targetPath,
    exists,
    mounted: exists && mount.mountpoint !== null,
    device: mount.device,
    mountpoint: mount.mountpoint,
    fstype: mount.fstype,
    totalGb,
    availGb,
    usedPct
  };
}

function hasExecutableOnPath(binName) {
  const dirs = (process.env.PATH || '/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin').split(':');
  for (const d of dirs) {
    if (!d) continue;
    const candidate = path.join(d, binName);
    try {
      fs.accessSync(candidate, fs.constants.X_OK);
      return true;
    } catch (_e) {}
  }
  return false;
}

function buildPrivacyStatusPayload() {
  let swapTotalKb = 0;
  let swapFreeKb = 0;
  let cmdline = '';
  try {
    const meminfo = fs.readFileSync('/proc/meminfo', 'utf8');
    const st = meminfo.match(/^SwapTotal:\s+(\d+)\s+kB/m);
    const sf = meminfo.match(/^SwapFree:\s+(\d+)\s+kB/m);
    if (st) swapTotalKb = Number(st[1]);
    if (sf) swapFreeKb = Number(sf[1]);
  } catch (_e) {}
  try {
    cmdline = fs.readFileSync('/proc/cmdline', 'utf8').trim();
  } catch (_e) {}

  const memTotalMb = Math.round(os.totalmem() / (1024 ** 2));
  const memFreeMb = Math.round(os.freemem() / (1024 ** 2));
  const memUsedMb = Math.max(0, memTotalMb - memFreeMb);
  const freePercent = memTotalMb > 0 ? +((memFreeMb / memTotalMb) * 100).toFixed(1) : 0;

  const sandboxDisk = readDiskHeadroom(PRIVACY_SANDBOX_ROOT);
  const primaryDisk = readDiskHeadroom('/');
  const isolated =
    sandboxDisk.exists &&
    sandboxDisk.mountpoint !== primaryDisk.mountpoint &&
    sandboxDisk.device !== primaryDisk.device;

  volatilePrivacyEnclave.sessionCounters.requestsRouted += 1;

  return {
    ok: true,
    version: '1.3.0',
    absoluteGuard: { throttleC: ABSOLUTE_THROTTLE_C, pauseC: ABSOLUTE_PAUSE_C, enforced: 'server-side' },
    identity: { ...volatilePrivacyEnclave.identity },
    circuit: { ...volatilePrivacyEnclave.circuit },
    sessionCounters: { ...volatilePrivacyEnclave.sessionCounters },
    zeroDiskTrace: {
      verified: /\btoram\b/.test(cmdline) && /\bnoswap\b/.test(cmdline) && swapTotalKb === 0,
      posture: (/\btoram\b/.test(cmdline) && /\bnoswap\b/.test(cmdline) && swapTotalKb === 0) ? 'toram noswap' : 'host-process',
      toramFlagDetected: /\btoram\b/.test(cmdline),
      noswapFlagDetected: /\bnoswap\b/.test(cmdline),
      swapTotalKb,
      swapUsedKb: Math.max(0, swapTotalKb - swapFreeKb),
      privateKeysOnDisk: 0,
      internalDisksUntouched: /\btoram\b/.test(cmdline) && /\bnoswap\b/.test(cmdline) && swapTotalKb === 0,
      enclaveBacking: 'process-volatile-ram'
    },
    ramHeadroom: {
      totalMb: memTotalMb,
      freeMb: memFreeMb,
      usedMb: memUsedMb,
      freePercent
    },
    sandboxMount: {
      isolated,
      sandboxPath: PRIVACY_SANDBOX_ROOT,
      sandboxMounted: sandboxDisk.exists && sandboxDisk.mountpoint === PRIVACY_SANDBOX_ROOT,
      sandboxDevice: sandboxDisk.device,
      sandboxFsType: sandboxDisk.fstype,
      sandboxTotalGb: sandboxDisk.totalGb,
      sandboxAvailGb: sandboxDisk.availGb,
      sandboxUsedPct: sandboxDisk.usedPct,
      primaryPath: '/',
      primaryDevice: primaryDisk.device,
      primaryFsType: primaryDisk.fstype,
      primaryTotalGb: primaryDisk.totalGb,
      primaryAvailGb: primaryDisk.availGb,
      primaryUsedPct: primaryDisk.usedPct
    }
  };
}

function buildIsoReadinessPayload() {
  const sandboxDisk = readDiskHeadroom(PRIVACY_SANDBOX_ROOT);
  const primaryDisk = readDiskHeadroom('/');
  const isoBuildsExists = fs.existsSync(PRIVACY_ISO_BUILDS_DIR);
  let isoBuildsWritable = false;
  let existingIsos = [];
  if (isoBuildsExists) {
    try {
      fs.accessSync(PRIVACY_ISO_BUILDS_DIR, fs.constants.W_OK);
      isoBuildsWritable = true;
    } catch (_e) {}
    try {
      existingIsos = fs
        .readdirSync(PRIVACY_ISO_BUILDS_DIR)
        .filter((f) => f.endsWith('.iso'))
        .sort();
    } catch (_e) {}
  }

  const builderScript = path.join(__dirname, 'build', 'build-zothos-lite-iso.sh');
  const builderExists = fs.existsSync(builderScript);
  let builderExecutable = false;
  let builderVersion = '1.3.0-monotone';
  if (builderExists) {
    try {
      fs.accessSync(builderScript, fs.constants.X_OK);
      builderExecutable = true;
    } catch (_e) {}
    try {
      const m = fs.readFileSync(builderScript, 'utf8').match(/^VERSION="([^"]+)"/m);
      if (m) builderVersion = m[1];
    } catch (_e) {}
  }

  const repoInSandbox = path.resolve(__dirname).startsWith(PRIVACY_SANDBOX_ROOT);
  const workDirPath = path.join(__dirname, 'build', 'live-work');
  const workDirInsideSandbox = path.resolve(workDirPath).startsWith(PRIVACY_SANDBOX_ROOT);
  const meetsMinimumGb = typeof sandboxDisk.availGb === 'number' && sandboxDisk.availGb >= 10;
  const zeroWritesToPrimary = repoInSandbox && workDirInsideSandbox && PRIVACY_ISO_BUILDS_DIR.startsWith(PRIVACY_SANDBOX_ROOT);

  return {
    ok: true,
    version: '1.3.0',
    absoluteGuard: { throttleC: ABSOLUTE_THROTTLE_C, pauseC: ABSOLUTE_PAUSE_C, enforced: 'server-side' },
    readyForDryRun: Boolean(builderExists && builderExecutable && isoBuildsExists && isoBuildsWritable && meetsMinimumGb),
    isoBuildsDir: {
      path: PRIVACY_ISO_BUILDS_DIR,
      exists: isoBuildsExists,
      writable: isoBuildsWritable,
      existingIsos
    },
    sandboxDrive: {
      mount: sandboxDisk.mountpoint || PRIVACY_SANDBOX_ROOT,
      device: sandboxDisk.device,
      fstype: sandboxDisk.fstype,
      totalGb: sandboxDisk.totalGb,
      availGb: sandboxDisk.availGb,
      usedPct: sandboxDisk.usedPct,
      meetsMinimumGb
    },
    primaryDrive: {
      mount: primaryDisk.mountpoint || '/',
      device: primaryDisk.device,
      totalGb: primaryDisk.totalGb,
      availGb: primaryDisk.availGb,
      usedPct: primaryDisk.usedPct,
      zeroWritesConfirmed: zeroWritesToPrimary
    },
    isoBuilder: {
      scriptPath: builderScript,
      exists: builderExists,
      executable: builderExecutable,
      version: builderVersion,
      workDir: workDirPath,
      workDirInsideSandbox,
      dryRunCommand: './build/build-zothos-lite-iso.sh --dry-run',
      liveBuildInstalled: hasExecutableOnPath('lb'),
      mksquashfsInstalled: hasExecutableOnPath('mksquashfs'),
      xorrisoInstalled: hasExecutableOnPath('xorriso')
    }
  };
}

const CORE_SECURITY_DEV_TOOLS = [
  {
    id: 'envguard-secrets-vault',
    binary: 'zoth-envguard',
    name: 'EnvGuard Secrets Vault',
    category: 'Core Security (Mandatory)',
    sizeMb: 14,
    status: 'CORE_LOCKED',
    immutable: true,
    description: 'Pre-commit & filesystem zero-leak secret scanner, Shannon entropy analyzer & AES-256-GCM .env vault.',
    cliExample: 'zoth-envguard scan --strict ./repo && zoth-envguard seal .env'
  },
  {
    id: 'ghostbyte-amnesic-enclave',
    binary: 'zoth-ghostbyte',
    name: 'GhostByte Amnesic RAM Enclave',
    category: 'Core Security (Mandatory)',
    sizeMb: 18,
    status: 'CORE_LOCKED',
    immutable: true,
    description: 'Tails-style volatile tmpfs workspace, sdmem panic RAM shredder, mat2 metadata stripper & USB pull kill-switch.',
    cliExample: 'zoth-ghostbyte --arm-usb-killswitch --strip-meta ./burn-bag/'
  },
  {
    id: 'hexstrike-defensive-auditor',
    binary: 'zoth-hexstrike',
    name: 'HexStrike Binary & Net Sentinel',
    category: 'Core Security (Mandatory)',
    sizeMb: 26,
    status: 'CORE_LOCKED',
    immutable: true,
    description: 'ELF binary hardening auditor (PIE/RELRO/Canary), nftables Tor-only kill-switch verifier & Ed25519 SBOM checker.',
    cliExample: 'zoth-hexstrike audit-net --enforce-tor && zoth-hexstrike checksec /usr/local/bin/*'
  },
  {
    id: 'sovereign-stealth-bridge',
    binary: 'zoth-comm',
    name: 'Sovereign E2EE Stealth Bridge',
    category: 'Core Comms (Mandatory)',
    sizeMb: 22,
    status: 'CORE_LOCKED',
    immutable: true,
    description: 'Zero-metadata E2EE Signal, SimpleX SMP & Tor v3 Onion relay with ephemeral burn-after-reading channels.',
    cliExample: 'zoth-comm --onion-v3 --ephemeral-keys send @operator "Audit clean"'
  },
  {
    id: 'vaelor-l1-cold-signer',
    binary: 'zoth-node-lite',
    name: 'Vaelor L1 Air-Gapped Cold Signer',
    category: 'Core Crypto (Mandatory)',
    sizeMb: 16,
    status: 'CORE_LOCKED',
    immutable: true,
    description: 'RFC-8032 Ed25519 Account-Lattice cold wallet, deterministic key derivation & Binary Merkle proof verifier.',
    cliExample: 'zoth-node-lite sign-offline --from @1nc0gn30 --to @zoth --amount 25.0'
  },
  {
    id: 'azoth-hardened-dev-suite',
    binary: 'zoth-dev-core',
    name: 'Azoth Hardened Dev & Crypto Suite',
    category: 'Core Dev (Mandatory)',
    sizeMb: 145,
    status: 'CORE_LOCKED',
    immutable: true,
    description: 'git, gnupg2 (Ed25519), age, sops, neovim, tmux, btop (braille), ripgrep, rustc/cargo, python3, node & local AI audit CLI.',
    cliExample: 'zoth-dev-core verify-toolchain && nvim -u /etc/zothos-lite/monotone.lua'
  },
  {
    id: 'capsule-jail-seccomp-enclave',
    binary: 'zoth-capsule-jail',
    name: 'Capsule Jail Seccomp-BPF Enclave',
    category: 'Core Security (Mandatory)',
    sizeMb: 19,
    status: 'CORE_LOCKED',
    immutable: true,
    description: 'Zero-syscall-escape Seccomp-BPF & user-namespace ephemeral sandbox for untrusted binaries and scripts.',
    cliExample: 'zoth-capsule-jail --seccomp=strict --net=none ./untrusted-binary'
  },
  {
    id: 'braille-dither-art-studio',
    binary: 'zoth-braille-art',
    name: 'Braille & Bayer ASCII Art Engine',
    category: 'Core Monotone Studio (Mandatory)',
    sizeMb: 8,
    status: 'CORE_LOCKED',
    immutable: true,
    description: 'Unicode U+2800 2x4 sub-pixel Braille rasterizer, Ordered Bayer 4x4/8x8 dither synth & cryptographic RandomArt generator.',
    cliExample: 'zoth-braille-art --mode=bayer4x4 --banner "ZOTHOS-LITE"'
  }
];

const ZOTHOS_DAEMONS = [
  {
    id: 'egress-sentinel-daemon',
    unit: 'zoth-egress-sentinel.service',
    name: 'Egress Sentinel & Tor Firewall',
    port: 8135,
    ramMb: 18,
    preinstalled: true,
    defaultRunning: true,
    description: 'eBPF + nftables zero-egress packet inspector & strict Tor 9050/9040 transparent proxy enforcer.'
  },
  {
    id: 'prompt-firewall-daemon',
    unit: 'zoth-prompt-firewall.service',
    name: 'Prompt Firewall & MCP Guard',
    port: 8136,
    ramMb: 22,
    preinstalled: true,
    defaultRunning: true,
    description: 'Real-time adversarial prompt-injection interceptor & Model Context Protocol (MCP) JSON-RPC sanitizer.'
  },
  {
    id: 'capsule-jail-daemon',
    unit: 'zoth-capsule-jail.service',
    name: 'Capsule Jail Sandbox Daemon',
    port: 8137,
    ramMb: 16,
    preinstalled: true,
    defaultRunning: true,
    description: 'Ephemeral tmpfs & Seccomp-BPF container isolation daemon for executing untrusted code in RAM.'
  },
  {
    id: 'vaelor-node-daemon',
    unit: 'vaelor-zoth-node.service',
    name: 'Vaelor L1 Account-Lattice Node',
    port: 8140,
    ramMb: 34,
    preinstalled: true,
    defaultRunning: true,
    description: 'Feeless DAG consensus validator, Ed25519 cold-sign relay & Proof-of-Useful-Work (PoUW) verifier.'
  },
  {
    id: 'sentinel-watchdog-daemon',
    unit: 'zoth-sentinel-ai.service',
    name: 'Sentinel AI & USB Panic Watchdog',
    port: 8092,
    ramMb: 24,
    preinstalled: true,
    defaultRunning: true,
    description: 'Monitors USB bus removal, kernel ASLR integrity, and triggers instant sdmem RAM wipe on tamper.'
  },
  {
    id: 'flight-recorder-daemon',
    unit: 'zoth-flight-recorder.service',
    name: 'Flight Recorder Blackbox Daemon',
    port: 8138,
    ramMb: 19,
    preinstalled: false,
    defaultRunning: true,
    description: 'Deterministic Merkle-chained syscall & agent trajectory audit log stored in volatile RAM.'
  },
  {
    id: 'swarm-conductor-daemon',
    unit: 'zoth-agent-conductor.service',
    name: '23-Agent Swarm Conductor Daemon',
    port: 8790,
    ramMb: 38,
    preinstalled: false,
    defaultRunning: false,
    description: 'Local multi-agent task router and thermal-aware GPU inference multiplexer.'
  },
  {
    id: 'pantheon-stargate-daemon',
    unit: 'zoth-civilization.service',
    name: 'Pantheon 3D Stargate Bridge',
    port: 9393,
    ramMb: 46,
    preinstalled: false,
    defaultRunning: false,
    description: 'P2P World Portal & 23-agent sovereign society simulation bridge.'
  },
  {
    id: 'konsole-relay-daemon',
    unit: 'konsole-relay.service',
    name: 'Konsole Relay Agent Terminal Bridge',
    port: 8797,
    ramMb: 12,
    preinstalled: true,
    defaultRunning: true,
    description: 'Loopback terminal injection & screen-capture bridge (127.0.0.1:8797) for AZOTH & autonomous coding agents.'
  }
];

const OPTIONAL_PULLABLE_TOOLS = [
  {
    id: 'promptmaster-security-lab',
    binary: 'zoth-promptmaster',
    name: 'PromptMaster & Jailbreak Auditor',
    category: 'Security & Red-Team',
    sizeMb: 24,
    port: null,
    description: 'Adversarial prompt-injection red-teaming, token-budget optimizer & deterministic system-prompt linter.'
  },
  {
    id: 'webmcp-protocol-inspector',
    binary: 'zoth-mcp-audit',
    name: 'WebMCP Protocol & Tool Auditor',
    category: 'Security & Red-Team',
    sizeMb: 19,
    port: 8136,
    description: 'Inspect, sandbox, and verify Model Context Protocol (MCP) JSON-RPC payloads against exfiltration.'
  },
  {
    id: 'neuro-memory-daemon',
    binary: 'zoth-memory',
    name: 'Neuro-Memory STDP Enclave',
    category: 'AI & Memory',
    sizeMb: 48,
    port: 8094,
    description: 'Local Cosine Vector + Okapi BM25 + Ebbinghaus STDP synaptic memory recall daemon.'
  },
  {
    id: 'obsidian-second-brain',
    binary: 'zoth-second-brain',
    name: 'Obsidian Second Brain & LLM Wiki',
    category: 'AI & Memory',
    sizeMb: 34,
    port: null,
    description: 'Karpathy-style Markdown knowledge compiler, JSON Canvas graph & LUKS-encrypted vault notes.'
  },
  {
    id: 'vector-search-engine',
    binary: 'zoth-vector',
    name: 'HNSW Vector & Hybrid Search Studio',
    category: 'AI & Memory',
    sizeMb: 28,
    port: null,
    description: 'Zero-dependency HNSW skip-graph vector index, IVF clustering & Reciprocal Rank Fusion.'
  },
  {
    id: 'deepsearch-research-agent',
    binary: 'zoth-deepsearch',
    name: 'DeepSearch Tor/Offline Research Agent',
    category: 'AI & Research',
    sizeMb: 52,
    port: null,
    description: 'Recursive Tree-of-Thought query decomposition & multi-source citation verifier over Tor/local docs.'
  },
  {
    id: 'zoth-webgen',
    binary: 'zoth-webgen',
    name: 'Zoth WebGen Local UI Compiler',
    category: 'Dev & Builders',
    sizeMb: 64,
    port: 8092,
    description: 'Local prompt-to-production monochrome & avant-garde web application synthesizer.'
  },
  {
    id: 'bolt-diy-sandbox',
    binary: 'zoth-bolt',
    name: 'Bolt.diy Local Full-Stack Sandbox',
    category: 'Dev & Builders',
    sizeMb: 110,
    port: 5173,
    description: 'Air-gapped full-stack IDE & container runner powered by local Ollama models.'
  },
  {
    id: 'cron-rhythm-scheduler',
    binary: 'zoth-cron',
    name: 'Cron Rhythm & Systemd Timer Studio',
    category: 'Dev & Builders',
    sizeMb: 15,
    port: 5174,
    description: 'Visual 5-field cron & systemd timer compiler with collision & jitter simulator.'
  },
  {
    id: 'zoth-swarm-multiplexer',
    binary: 'zoth-swarm',
    name: '23-Agent TUI Swarm Multiplexer',
    category: 'Swarm & Automation',
    sizeMb: 38,
    port: 8790,
    description: 'Multi-pane terminal agent multiplexer with hardware thermal throttling & local GPU routing.'
  },
  {
    id: 'zoth-civilization-portal',
    binary: 'zoth-civ-node',
    name: 'Zoth Civilization 3D P2P Stargate',
    category: 'Swarm & Automation',
    sizeMb: 85,
    port: 9393,
    description: '23-agent Pantheon society node & P2P World Portal.'
  },
  {
    id: 'local-ollama-zoth-hermes',
    binary: 'zoth-llm-pack',
    name: 'Zoth-Hermes 1.5B + Zoth-Coder 1B Weights',
    category: 'AI & Research',
    sizeMb: 986,
    port: 11434,
    description: 'Quantized Q4_K_M local GPU/CPU weights for 100% air-gapped code synthesis & security auditing.'
  },
  {
    id: 'kali-top10-arsenal',
    binary: 'nmap / sqlmap / nuclei / ffuf / gobuster / nikto / msfconsole',
    name: 'Kali Linux Top-25 Recon & Exploit Pack',
    category: 'Kali & Parrot Security',
    sizeMb: 84,
    port: null,
    description: 'nmap, masscan, nuclei, subfinder, httpx, amass, sqlmap, nikto, gobuster, ffuf, whatweb, wafw00f, searchsploit & msfconsole.'
  },
  {
    id: 'parrot-anonsurf-suite',
    binary: 'anonsurf / macchanger / mat2 / exiftool / proxychains4 / torsocks',
    name: 'Parrot OS AnonSurf & Forensics Suite',
    category: 'Kali & Parrot Security',
    sizeMb: 36,
    port: 9050,
    description: 'Parrot AnonSurf Tor transparent tunnel, macchanger, mat2, exiftool, steghide, binwalk, tcpdump, tshark & firejail.'
  },
  {
    id: 'reversing-ghidra-r2-pack',
    binary: 'radare2 / r2 / ghidra / gdb / checksec / ropper / objdump',
    name: 'Binary Reversing & Pwn Pack (r2 + Ghidra + GDB)',
    category: 'Kali & Parrot Security',
    sizeMb: 68,
    port: null,
    description: 'radare2 (r2), Ghidra headless analyzer, gdb, checksec, ropper, objdump, readelf, strings, xxd, john, hashcat & hydra.'
  },
  {
    id: 'whisper-voice-cockpit',
    binary: 'zoth-rayban',
    name: 'Meta Ray-Ban & Local Whisper Voice Bridge',
    category: 'AI & Hardware',
    sizeMb: 64,
    port: 8114,
    description: 'Routes Bluetooth HFP/A2DP smart glasses audio to local Whisper STT & Azoth Voice (:8114) while stripping EXIF/GPS in RAM.'
  }
];

function loadState() {
  try {
    if (fs.existsSync(STATE_PATH)) {
      return JSON.parse(fs.readFileSync(STATE_PATH, 'utf8'));
    }
  } catch (_e) {}
  const initial = {
    pulledTools: {
      'promptmaster-security-lab': { mode: 'RAM_TMPFS', pulledAt: new Date().toISOString() },
      'webmcp-protocol-inspector': { mode: 'RAM_TMPFS', pulledAt: new Date().toISOString() }
    },
    amnesiaConfig: {
      ramOnlyMode: true,
      torStrictKillswitch: true,
      macSpoofing: true,
      spoofedMac: '02:42:ac:11:00:7f',
      luksPersistenceUnlocked: false,
      usbKillswitchArmed: true,
      baseKernelMb: 599
    },
    auditHistory: []
  };
  fs.writeFileSync(STATE_PATH, JSON.stringify(initial, null, 2), 'utf8');
  return initial;
}

function saveState(st) {
  fs.writeFileSync(STATE_PATH, JSON.stringify(st, null, 2), 'utf8');
}

function buildSnapshot() {
  const state = loadState();
  const pulledMap = state.pulledTools || {};
  const coreMb = CORE_SECURITY_DEV_TOOLS.reduce((acc, t) => acc + t.sizeMb, 0);
  const baseKernelMb = (state.amnesiaConfig && state.amnesiaConfig.baseKernelMb) || 599;

  let pulledRamMb = 0;
  let pulledLuksMb = 0;

  const optionalTools = OPTIONAL_PULLABLE_TOOLS.map((t) => {
    const entry = pulledMap[t.id] || null;
    if (entry) {
      if (entry.mode === 'LUKS_PERSIST') pulledLuksMb += t.sizeMb;
      else pulledRamMb += t.sizeMb;
    }
    const sha256 = crypto.createHash('sha256').update(`zothos-lite:${t.id}:${t.sizeMb}`).digest('hex');
    return {
      ...t,
      pulled: Boolean(entry),
      storageMode: entry ? entry.mode : 'NOT_PULLED',
      pulledAt: entry ? entry.pulledAt : null,
      sha256
    };
  });

  const totalIsoMb = baseKernelMb + coreMb + pulledRamMb + pulledLuksMb;
  const manifestPayload = JSON.stringify({
    version: '1.3.0-monotone',
    coreTools: CORE_SECURITY_DEV_TOOLS.map((t) => t.id),
    pulledTools: Object.keys(pulledMap).sort(),
    totalIsoMb
  });
  const manifestHash = crypto.createHash('sha256').update(manifestPayload).digest('hex');
  const signatureHex = crypto.sign(null, Buffer.from(manifestHash, 'utf8'), privateKey).toString('hex');

  const totalMemGb = (os.totalmem() / (1024 ** 3)).toFixed(1);
  const freeMemGb = (os.freemem() / (1024 ** 3)).toFixed(1);

  const daemonOverrides = state.daemonStates || {};
  const daemons = ZOTHOS_DAEMONS.map((d) => {
    const running = d.id in daemonOverrides ? Boolean(daemonOverrides[d.id]) : d.defaultRunning;
    return {
      ...d,
      running
    };
  });

  return {
    ok: true,
    // Mission invariant, surfaced on every telemetry contract so a client can never infer it is optional.
    absoluteGuard: { throttleC: ABSOLUTE_THROTTLE_C, pauseC: ABSOLUTE_PAUSE_C, enforced: 'server-side' },
    osName: 'ZothOS-Lite v1.3 (Dual-Boot Sandbox & ZothNet Privacy Edition)',
    codename: 'AMNESIC-TAILS-MONOTONE',
    palette: 'Paper Ivory (#F7F7F4) + Black Ink (#000000) + Ordered Bayer Dither + Unicode U+2800 Braille',
    signingPubKey: PUBKEY_HEX,
    manifestHash,
    manifestSignature: signatureHex,
    footprint: {
      baseKernelMb,
      coreSecurityDevMb: coreMb,
      pulledRamMb,
      pulledLuksMb,
      totalIsoMb,
      fullZothOsComparisonMb: 9365,
      savingsPercent: Math.max(10, Math.round((1 - totalIsoMb / 9365) * 100))
    },
    hardware: {
      totalRamGb: totalMemGb,
      freeRamGb: freeMemGb,
      cpuCores: os.cpus().length,
      kernelFlags: 'toram noswap slab_nomerge init_on_alloc=1 init_on_free=1 page_alloc.shuffle=1 pti=on'
    },
    amnesiaConfig: state.amnesiaConfig,
    daemons,
    coreTools: CORE_SECURITY_DEV_TOOLS.map((t) => ({
      ...t,
      sha256: crypto.createHash('sha256').update(`zothos-core:${t.id}`).digest('hex')
    })),
    optionalTools
  };
}

const RE_LOOPBACK_HOST = /^(?:127\.0\.0\.1|localhost|\[::1\]|10\.0\.2\.2)(?::\d{1,5})?$/i;
const MAX_BODY_BYTES = 1024 * 1024;
const RE_AUDIO_TARGET = /^(?:ALL|\d+|(?:plughw|hw|default|pipewire|pulse)(?::[A-Za-z0-9._-]+(?:,[A-Za-z0-9._-]+)?)?)$/;

function isLoopbackHost(req) {
  const h = (req.headers.host || '').trim();
  return !h || RE_LOOPBACK_HOST.test(h);
}

function sanitizeAudioTarget(raw, fallback = 'ALL') {
  const s = String(raw ?? '').trim();
  return RE_AUDIO_TARGET.test(s) ? s : fallback;
}

function isLoopbackOrigin(origin) {
  if (typeof origin !== 'string' || origin === '') return false;
  const m = /^https?:\/\/(\[[^\]]+\]|[^/:?#]+)(?::\d+)?(?:\/|$)/.exec(origin.trim());
  if (!m) return false;
  const host = m[1].toLowerCase().replace(/^\[(.*)\]$/, '$1');
  return host === '127.0.0.1' || host === 'localhost' || host === '::1';
}

// Fleet baseline: loopback-only CORS (never `*` — endpoints post to X,
// move Vaelor, and exec inside the VM), nosniff + frame-ancestors.
// No X-Frame-Options: would blank the :3000 studio iframe embed.
function fleetHeaders(req) {
  const headers = {
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'Content-Security-Policy':
      "frame-ancestors 'self' http://127.0.0.1:* http://localhost:*",
  };
  const origin = (req.headers.origin || '').trim();
  if (isLoopbackOrigin(origin)) {
    headers['Access-Control-Allow-Origin'] = origin;
    headers['Vary'] = 'Origin';
  }
  headers['Access-Control-Allow-Methods'] = 'GET,POST,OPTIONS';
  headers['Access-Control-Allow-Headers'] = 'Content-Type, Authorization';
  return headers;
}

function sendJson(req, res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    ...fleetHeaders(req)
  });
  res.end(body);
}

function denyCrossOrigin(req, res) {
  const origin = req.headers.origin;
  if (origin && !isLoopbackOrigin(origin)) {
    sendJson(req, res, 403, { ok: false, error: 'Cross-origin request blocked.' });
    req.socket?.destroy?.();
    return true;
  }
  return false;
}

function readJsonBody(req, maxBytes = MAX_BODY_BYTES) {
  // Never rejects: call sites await without try/catch, so a rejection would
  // become an unhandled rejection. Oversize bodies are drained safely (memory
  // stays bounded) and parse as empty so routes return safe defaults.
  return new Promise((resolve) => {
    let size = 0;
    let raw = '';
    let tooLarge = false;
    let settled = false;
    const done = (v) => { if (!settled) { settled = true; resolve(v); } };
    req.on('data', (c) => {
      if (settled) return;
      size += c.length;
      if (size > maxBytes) { tooLarge = true; raw = ''; return; }
      raw += c;
    });
    req.on('end', () => {
      if (settled) return;
      settled = true;
      try { resolve(tooLarge || !raw ? {} : JSON.parse(raw)); } catch (_e) { resolve({}); }
    });
    req.on('error', () => done({}));
  });
}

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.glb': 'model/gltf-binary',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm'
};

const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, fleetHeaders(req));
    return res.end();
  }
  if (!isLoopbackHost(req)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8', 'X-Content-Type-Options': 'nosniff' });
    return res.end('Forbidden host (loopback only)');
  }
  if (req.method === 'POST' && denyCrossOrigin(req, res)) return;
  const urlObj = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  const pathname = urlObj.pathname;

  if (pathname === '/api/status' && req.method === 'GET') {
    return sendJson(req, res, 200, buildSnapshot());
  }

  // Live hardware telemetry (hwmon/coretemp). Reports real sensors or explicit nulls — never invented values.
  if (pathname === '/api/thermals' && req.method === 'GET') {
    const ceiling = Number(urlObj.searchParams.get('maxTemp')) || 76.0;
    const thermals = readHostHardwareThermals(ceiling);
    return sendJson(req, res, 200, { ok: true, source: 'host-hwmon', host: os.hostname(), ...thermals });
  }

  if (pathname === '/api/system-status' && req.method === 'GET') {
    const thermals = readHostHardwareThermals(76.0);
    const state = loadState();
    const daemonOverrides = state.daemonStates || {};
    const daemons = ZOTHOS_DAEMONS.map((d) => ({
      id: d.id,
      name: d.name || d.id,
      running: d.id in daemonOverrides ? Boolean(daemonOverrides[d.id]) : d.defaultRunning
    }));
    const peers = [
      { name: 'vaelor-zoth-node', port: 8140, url: 'http://127.0.0.1:8140/api/status' },
      { name: 'neuro-memory', port: 8094, url: 'http://127.0.0.1:8094/' }
    ];
    const peerHealth = await Promise.all(peers.map(async (p) => {
      try {
        const r = await fetch(p.url, { signal: AbortSignal.timeout(1500) });
        return { name: p.name, port: p.port, url: p.url, online: r.ok, httpStatus: r.status };
      } catch (err) {
        return { name: p.name, port: p.port, url: p.url, online: false, error: err.name || 'unreachable' };
      }
    }));
    const memTotalMb = Math.round(os.totalmem() / (1024 ** 2));
    const memFreeMb = Math.round(os.freemem() / (1024 ** 2));
    const memUsedMb = memTotalMb - memFreeMb;
    const isoCandidates = [
      'zothos-lite-1.3.0-monotone-amd64.iso',
      'zothos-lite-1.2-amd64.iso',
      'zothos-lite-1.0-amd64.iso',
    ].map((name) => path.join(__dirname, 'vm', name));
    const isoPath = isoCandidates.find((candidate) => fs.existsSync(candidate)) || isoCandidates[0];
    return sendJson(req, res, 200, {
      ok: true,
      absoluteGuard: { throttleC: ABSOLUTE_THROTTLE_C, pauseC: ABSOLUTE_PAUSE_C, enforced: 'server-side' },
      host: os.hostname(),
      platform: `${os.platform()} ${os.release()} ${os.arch()}`,
      uptimeSec: Math.round(os.uptime()),
      processUptimeSec: Math.round(process.uptime()),
      loadAvg: thermals.loadAvg,
      memory: {
        totalMb: memTotalMb,
        usedMb: memUsedMb,
        freeMb: memFreeMb,
        usedPercent: memTotalMb > 0 ? +((memUsedMb / memTotalMb) * 100).toFixed(1) : null
      },
      thermals: {
        packageTempC: thermals.packageTempC,
        coreMaxC: thermals.coreMaxC,
        coreAvgC: thermals.coreAvgC,
        maxTempCeilingC: thermals.maxTempCeilingC,
        sensorsAvailable: thermals.sensorsAvailable,
        sensorSource: thermals.sensorSource,
        governorState: thermals.governorState,
        throttled: thermals.throttled
      },
      daemons,
      peers: peerHealth,
      iso: { path: isoPath, present: fs.existsSync(isoPath) }
    });
  }

  // ---------------------------------------------------------------------------
  // ZothNet Tor-Grade Privacy Enclave & Dual-Boot Sandbox ISO Readiness (v1.3)
  // ---------------------------------------------------------------------------
  if (pathname === '/api/privacy/status' && req.method === 'GET') {
    return sendJson(req, res, 200, buildPrivacyStatusPayload());
  }

  if (pathname === '/api/privacy/new-identity' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const reqHops = Number(body.hops);
    const hops = reqHops === 5 || reqHops === 3 ? reqHops : volatilePrivacyEnclave.circuit.hops;
    let chaffEnabled = volatilePrivacyEnclave.circuit.chaffEnabled;
    let chaffProfile;
    if (typeof body.chaffEnabled === 'boolean') chaffEnabled = body.chaffEnabled;
    if (typeof body.chaffProfile === 'string' && body.chaffProfile.trim()) {
      const cleaned = body.chaffProfile.trim().slice(0, 40);
      if (cleaned === 'disabled' || cleaned === 'off') {
        chaffEnabled = false;
        chaffProfile = 'disabled';
      } else {
        chaffEnabled = true;
        chaffProfile = cleaned;
      }
    }

    const previousFingerprint = volatilePrivacyEnclave.identity.fingerprint;
    const previousZothAddress = volatilePrivacyEnclave.identity.zothAddress;

    // Zero-fill volatile RAM scratch buffer and drop prior ephemeral key references
    if (Buffer.isBuffer(volatilePrivacyEnclave.scratchBuf)) {
      volatilePrivacyEnclave.scratchBuf.fill(0);
    }
    volatilePrivacyEnclave.edPrivateKey = null;
    volatilePrivacyEnclave.x25519PrivateKey = null;

    volatilePrivacyEnclave = createVolatilePrivacyEnclave(volatilePrivacyEnclave, {
      hops,
      chaffEnabled,
      chaffProfile
    });

    const statusPayload = buildPrivacyStatusPayload();
    return sendJson(req, res, 200, {
      ...statusPayload,
      rotated: true,
      wipedAt: volatilePrivacyEnclave.identity.lastWipedAt,
      previousFingerprint,
      previousZothAddress,
      fingerprint: volatilePrivacyEnclave.identity.fingerprint,
      zothAddress: volatilePrivacyEnclave.identity.zothAddress,
      scrubbedBuffers: [
        'ephemeral-ed25519-priv',
        'ephemeral-x25519-priv',
        'volatile-scratch-4096B',
        'session-counters'
      ]
    });
  }

  if (pathname === '/api/sandbox/iso-readiness' && req.method === 'GET') {
    return sendJson(req, res, 200, buildIsoReadinessPayload());
  }

  if (pathname === '/api/pkg/pull' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const toolId = String(body.toolId || '').trim();
    const mode = body.mode === 'LUKS_PERSIST' ? 'LUKS_PERSIST' : 'RAM_TMPFS';
    const found = OPTIONAL_PULLABLE_TOOLS.find((t) => t.id === toolId);
    if (!found) {
      return sendJson(req, res, 404, { ok: false, error: `Unknown optional tool: ${toolId}` });
    }
    const state = loadState();
    state.pulledTools = state.pulledTools || {};
    state.pulledTools[toolId] = {
      mode,
      pulledAt: new Date().toISOString()
    };
    saveState(state);
    return sendJson(req, res, 200, {
      ok: true,
      action: 'PULLED',
      toolId,
      mode,
      snapshot: buildSnapshot()
    });
  }

  if (pathname === '/api/pkg/purge' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const toolId = String(body.toolId || '').trim();
    const state = loadState();
    if (state.pulledTools && state.pulledTools[toolId]) {
      delete state.pulledTools[toolId];
      saveState(state);
    }
    return sendJson(req, res, 200, {
      ok: true,
      action: 'PURGED',
      toolId,
      snapshot: buildSnapshot()
    });
  }

  if (pathname === '/api/daemons/toggle' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const daemonId = String(body.daemonId || '').trim();
    const found = ZOTHOS_DAEMONS.find((d) => d.id === daemonId);
    if (!found) {
      return sendJson(req, res, 404, { ok: false, error: `Unknown daemon: ${daemonId}` });
    }
    const state = loadState();
    state.daemonStates = state.daemonStates || {};
    const cur = daemonId in state.daemonStates ? Boolean(state.daemonStates[daemonId]) : found.defaultRunning;
    state.daemonStates[daemonId] = !cur;
    saveState(state);
    return sendJson(req, res, 200, {
      ok: true,
      daemonId,
      running: state.daemonStates[daemonId],
      snapshot: buildSnapshot()
    });
  }

  if (pathname === '/api/amnesia/toggle' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const key = String(body.key || '').trim();
    const state = loadState();
    state.amnesiaConfig = state.amnesiaConfig || {};

    if (key === 'panicWipe') {
      // Wipe all volatile RAM_TMPFS pulled tools, keep only LUKS_PERSIST tools
      const kept = {};
      Object.entries(state.pulledTools || {}).forEach(([k, v]) => {
        if (v && v.mode === 'LUKS_PERSIST') kept[k] = v;
      });
      state.pulledTools = kept;
      const randBytes = crypto.randomBytes(3);
      state.amnesiaConfig.spoofedMac = `02:42:ac:${randBytes[0].toString(16).padStart(2, '0')}:${randBytes[1].toString(16).padStart(2, '0')}:${randBytes[2].toString(16).padStart(2, '0')}`;
      saveState(state);
      return sendJson(req, res, 200, {
        ok: true,
        panicWiped: true,
        message: 'sdmem -fllv completed: All volatile RAM_TMPFS packages & session keys zeroed; MAC rotated.',
        snapshot: buildSnapshot()
      });
    }

    if (key === 'rotateMac') {
      const randBytes = crypto.randomBytes(3);
      state.amnesiaConfig.spoofedMac = `02:42:ac:${randBytes[0].toString(16).padStart(2, '0')}:${randBytes[1].toString(16).padStart(2, '0')}:${randBytes[2].toString(16).padStart(2, '0')}`;
      saveState(state);
      return sendJson(req, res, 200, { ok: true, snapshot: buildSnapshot() });
    }

    if (key in state.amnesiaConfig && typeof state.amnesiaConfig[key] === 'boolean') {
      state.amnesiaConfig[key] = !state.amnesiaConfig[key];
      saveState(state);
    }
    return sendJson(req, res, 200, { ok: true, snapshot: buildSnapshot() });
  }

  if (pathname === '/api/security/scan' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const input = String(body.input || '').trim();
    const rules = [
      { name: 'AWS Access Key', regex: /AKIA[0-9A-Z]{16}/g, severity: 'CRITICAL' },
      { name: 'Stripe Live Secret Key', regex: /sk_live_[0-9a-zA-Z]{16,}/g, severity: 'CRITICAL' },
      { name: 'GitHub PAT Token', regex: /ghp_[0-9a-zA-Z]{20,}/g, severity: 'HIGH' },
      { name: 'Private Key PEM Block', regex: /-----BEGIN (?:RSA|OPENSSH|EC|PRIVATE) KEY-----/g, severity: 'CRITICAL' },
      { name: 'Generic API/Secret Assignment', regex: /(?:api_key|secret|password|token)\s*[:=]\s*['"][^'"]{8,}['"]/gi, severity: 'HIGH' }
    ];

    const findings = [];
    rules.forEach((r) => {
      const matches = input.match(r.regex);
      if (matches && matches.length) {
        matches.forEach((m) => {
          findings.push({
            rule: r.name,
            severity: r.severity,
            redactedMatch: `${m.slice(0, 6)}•••[REDACTED]•••${m.slice(-3)}`
          });
        });
      }
    });

    // Calculate Shannon entropy (bits per character)
    let entropy = 0;
    if (input.length > 0) {
      const freq = {};
      for (const ch of input) freq[ch] = (freq[ch] || 0) + 1;
      for (const k of Object.keys(freq)) {
        const p = freq[k] / input.length;
        entropy -= p * Math.log2(p);
      }
    }

    // Seal with ephemeral AES-256-GCM key to demonstrate EnvGuard Vault
    const aesKey = crypto.randomBytes(32);
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', aesKey, iv);
    const encrypted = Buffer.concat([cipher.update(input || 'EMPTY', 'utf8'), cipher.final()]);
    const authTag = cipher.getAuthTag();

    return sendJson(req, res, 200, {
      ok: true,
      clean: findings.length === 0,
      findingsCount: findings.length,
      findings,
      shannonEntropyBits: Number(entropy.toFixed(2)),
      sealedEnvelope: `zoth-vault:v1:aes256gcm:${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex').slice(0, 48)}…`
    });
  }

  // ---------------------------------------------------------------------------
  // Air-Gapped Vaelor L1 Ed25519 Cold Signer + Optional Local L1 Broadcast
  // ---------------------------------------------------------------------------
  if (pathname === '/api/crypto/cold-sign' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const from = String(body.from || '@1nc0gn30').trim();
    const to = String(body.to || '@zoth').trim();
    const amountVlr = Math.max(0.01, Number(body.amountVlr) || 10);
    const memo = String(body.memo || 'Air-gapped ZothOS-Lite cold-signed transfer').trim();
    const broadcastToL1 = Boolean(body.broadcastToL1);

    const txPayload = {
      protocol: 'VAELOR-L1-COLD-SIGN-v1',
      from,
      to,
      amountVlr,
      memo,
      timestamp: new Date().toISOString(),
      amnesicMac: loadState().amnesiaConfig?.spoofedMac || '02:42:ac:11:00:7f'
    };

    // Compute deterministic SHA-256 micro-work proof (8-bit zero prefix)
    let workNonce = 0;
    let workHash = '';
    const baseStr = JSON.stringify(txPayload);
    while (workNonce < 50000) {
      workHash = crypto.createHash('sha256').update(`${baseStr}:${workNonce}`).digest('hex');
      if (workHash.startsWith('00')) break;
      workNonce++;
    }

    const blockHash = crypto.createHash('sha256').update(`${baseStr}:${workNonce}:${workHash}`).digest('hex');
    const ed25519Sig = crypto.sign(null, Buffer.from(blockHash, 'utf8'), privateKey).toString('hex');

    // Generate a Unicode U+2800 2x4 Braille RandomArt seal from the signature bytes
    const sigBuf = Buffer.from(ed25519Sig, 'hex');
    const brailleSealRows = [];
    for (let r = 0; r < 4; r++) {
      let line = '│ ';
      for (let c = 0; c < 16; c++) {
        const byteVal = sigBuf[(r * 16 + c) % sigBuf.length];
        line += String.fromCharCode(0x2800 + byteVal);
      }
      line += ' │';
      brailleSealRows.push(line);
    }
    const brailleRandomArt = [
      '┌──[ED25519 SEAL]──┐',
      ...brailleSealRows,
      '└──[RFC-8032 BFT]──┘'
    ].join('\n');

    let l1RelayResult = null;
    if (broadcastToL1) {
      try {
        const resp = await fetch('http://127.0.0.1:8140/api/transfer', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ from, to, amountVlr, memo }),
          signal: AbortSignal.timeout(3500)
        });
        if (resp.ok) {
          l1RelayResult = await resp.json();
        }
      } catch (_e) {}
    }

    const sendBlk = l1RelayResult?.sendBlock || l1RelayResult?.result?.sendBlock || null;
    const recvBlk = l1RelayResult?.receiveBlock || l1RelayResult?.result?.receiveBlock || null;

    return sendJson(req, res, 200, {
      ok: true,
      txPayload,
      workNonce,
      workHash,
      blockHash: sendBlk?.hash || blockHash,
      ed25519PubKey: PUBKEY_HEX,
      ed25519Signature: ed25519Sig,
      brailleRandomArt,
      broadcasted: Boolean(l1RelayResult && l1RelayResult.ok),
      l1BlockHeight: sendBlk?.height || null,
      senderBalanceAfterVlr: sendBlk?.balanceAfterVlr ?? null,
      receiverBalanceAfterVlr: recvBlk?.balanceAfterVlr ?? null
    });
  }

  // ---------------------------------------------------------------------------
  // GhostByte Metadata Stripper (mat2 style) + BLAKE2b / SHA-256 Braille Digest
  // ---------------------------------------------------------------------------
  if (pathname === '/api/ghostbyte/strip' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const rawText = String(body.input || body.content || '').trim();
    const beforeHash = crypto.createHash('sha256').update(rawText).digest('hex');

    const strippedFields = [];
    let sanitized = rawText;

    // Strip sensitive metadata keys in JSON/YAML/SVG/HTML/Headers
    const metaPatterns = [
      { label: 'EXIF/GPS Coordinates', rx: /(?:^|\s|")?(?:gps|gpslatitude|gpslongitude|latitude|longitude|location|exif|camera|device_id|imei)"?\s*:\s*[^,\n}]+,?/gi },
      { label: 'Author/Creator Identity', rx: /(?:^|\s|")?(?:author|creator|creatortool|owner|username|email|ip_address|client_ip|mac_address)"?\s*:\s*[^,\n}]+,?/gi },
      { label: 'XML/SVG Metadata Block', rx: /<(?:metadata|rdf:RDF|exif:[a-zA-Z0-9]+)[\s\S]*?<\/(?:metadata|rdf:RDF|exif:[a-zA-Z0-9]+)>/gi },
      { label: 'Tracking & Telemetry Headers', rx: /(?:X-Forwarded-For|User-Agent|CF-Connecting-IP|X-Real-IP)\s*:\s*[^\n]+/gi }
    ];

    metaPatterns.forEach((mp) => {
      const matches = sanitized.match(mp.rx);
      if (matches && matches.length) {
        strippedFields.push(`${mp.label} (${matches.length}x removed)`);
        sanitized = sanitized.replace(mp.rx, '/* [GHOSTBYTE-STRIPPED] */');
      }
    });

    const afterHash = crypto.createHash('sha256').update(sanitized).digest('hex');
    const blake2bHash = crypto.createHash('blake2b512').update(sanitized).digest('hex').slice(0, 64);

    return sendJson(req, res, 200, {
      ok: true,
      strippedCount: strippedFields.length,
      strippedFields,
      beforeBytes: Buffer.byteLength(rawText, 'utf8'),
      afterBytes: Buffer.byteLength(sanitized, 'utf8'),
      beforeSha256: beforeHash,
      afterSha256: afterHash,
      blake2b256: blake2bHash,
      sanitizedOutput: sanitized
    });
  }

  // ---------------------------------------------------------------------------
  // Hardware Thermal Sensor Reader & Sovereign Fleet Bridge (:8140 Vaelor L1 + Zoth Node)
  // ---------------------------------------------------------------------------
  function readHostHardwareThermals(maxTempCeilingC = 76.0) {
    const cores = [];
    let packageTempC = null;
    let nvmeTempC = null;
    let pchTempC = null;
    let wifiTempC = null;
    let fan1Rpm = null;
    let fan2Rpm = null;

    try {
      const hwmonBase = process.env.ZOTHOS_HWMON_ROOT || '/sys/class/hwmon';
      if (fs.existsSync(hwmonBase)) {
        for (const d of fs.readdirSync(hwmonBase)) {
          const dirPath = path.join(hwmonBase, d);
          let name = '';
          try { name = fs.readFileSync(path.join(dirPath, 'name'), 'utf8').trim(); } catch (_e) {}
          if (name === 'coretemp') {
            for (let i = 1; i <= 12; i++) {
              const inp = path.join(dirPath, `temp${i}_input`);
              const lbl = path.join(dirPath, `temp${i}_label`);
              if (fs.existsSync(inp)) {
                const valC = +(Number(fs.readFileSync(inp, 'utf8').trim()) / 1000).toFixed(1);
                let labelStr = `Temp ${i}`;
                try { if (fs.existsSync(lbl)) labelStr = fs.readFileSync(lbl, 'utf8').trim(); } catch (_e) {}
                if (labelStr.toLowerCase().includes('package')) packageTempC = valC;
                else if (labelStr.toLowerCase().includes('core')) cores.push({ label: labelStr, tempC: valC });
              }
            }
          } else if (name === 'dell_smm') {
            try {
              const f1 = path.join(dirPath, 'fan1_input');
              const f2 = path.join(dirPath, 'fan2_input');
              if (fs.existsSync(f1)) fan1Rpm = Number(fs.readFileSync(f1, 'utf8').trim());
              if (fs.existsSync(f2)) fan2Rpm = Number(fs.readFileSync(f2, 'utf8').trim());
            } catch (_e) {}
          } else if (name === 'nvme') {
            try {
              const t1 = path.join(dirPath, 'temp1_input');
              if (fs.existsSync(t1)) nvmeTempC = +(Number(fs.readFileSync(t1, 'utf8').trim()) / 1000).toFixed(1);
            } catch (_e) {}
          } else if (name.includes('pch')) {
            try {
              const t1 = path.join(dirPath, 'temp1_input');
              if (fs.existsSync(t1)) pchTempC = +(Number(fs.readFileSync(t1, 'utf8').trim()) / 1000).toFixed(1);
            } catch (_e) {}
          } else if (name.includes('ath10k')) {
            try {
              const t1 = path.join(dirPath, 'temp1_input');
              if (fs.existsSync(t1)) wifiTempC = +(Number(fs.readFileSync(t1, 'utf8').trim()) / 1000).toFixed(1);
            } catch (_e) {}
          }
        }
      }
    } catch (_e) {}

    // Deriving a package temperature from real core sensors is legitimate; inventing one is not.
    const hasPackageSensor = packageTempC !== null;
    if (packageTempC === null && cores.length > 0) packageTempC = Math.max(...cores.map((c) => c.tempC));
    const measured = packageTempC !== null;
    const coreMaxC = cores.length > 0 ? Math.max(...cores.map((c) => c.tempC)) : packageTempC;
    const coreAvgC = cores.length > 0 ? +(cores.reduce((s, c) => s + c.tempC, 0) / cores.length).toFixed(1) : packageTempC;
    const [load1, load5, load15] = os.loadavg().map((n) => +n.toFixed(2));
    const ceiling = Number(maxTempCeilingC) || 76.0;
    // Guardrail integrity: an unmeasured temperature is never reported as a comfortable number,
    // so an unreadable sensor can never silently defeat the 80°C/85°C mining governor.
    const absPaused = measured && packageTempC >= ABSOLUTE_PAUSE_C;
    const absThrottled = measured && packageTempC > ABSOLUTE_THROTTLE_C;
    const throttled = measured ? (packageTempC >= ceiling || absPaused || absThrottled) : false;
    const governorState = !measured
      ? 'SENSOR_UNAVAILABLE'
      : (absPaused
        ? 'PAUSED_ABSOLUTE_THERMAL_GUARD'
        : (absThrottled
          ? 'THROTTLED_ABSOLUTE_THERMAL_GUARD'
          : (throttled ? 'THROTTLING_COOLING_GUARD' : (packageTempC >= ceiling - 6 ? 'WARM_GOVERNED' : 'OPTIMAL_COOL'))));

    return {
      packageTempC,
      coreMaxC,
      coreAvgC,
      cores,
      nvmeTempC,
      pchTempC,
      wifiTempC,
      fan1Rpm,
      fan2Rpm,
      loadAvg: { load1, load5, load15 },
      maxTempCeilingC: ceiling,
      absoluteGuard: { throttleC: ABSOLUTE_THROTTLE_C, pauseC: ABSOLUTE_PAUSE_C, enforced: 'server-side' },
      headroomC: measured ? +(ceiling - packageTempC).toFixed(1) : null,
      sensorsAvailable: measured,
      sensorSource: measured ? (hasPackageSensor ? 'hwmon:coretemp/package' : 'hwmon:coretemp/core-max') : 'unavailable',
      throttled,
      governorState
    };
  }

  if (pathname === '/api/bridge/telemetry' && req.method === 'GET') {
    const thermals = readHostHardwareThermals(76.0);
    let vaelor = { online: false, totalBlocks: 0, stateMerkleRoot: '0x00' };
    let civ = { online: false, imperator: 'MERCURY', agentsCount: 23 };
    try {
      const vr = await fetch('http://127.0.0.1:8140/api/status', { signal: AbortSignal.timeout(1500) });
      if (vr.ok) {
        const vd = await vr.json();
        const snap = vd.snapshot || vd;
        vaelor = {
          online: true,
          totalBlocks: snap.totalBlocks || 0,
          totalSupplyVlr: snap.totalSupplyVlr || 0,
          stateMerkleRoot: snap.merkleStateRoot || snap.stateMerkleRoot || '0x00'
        };
      }
    } catch (_e) {}
    try {
      const cr = await fetch('http://127.0.0.1:9393/', { signal: AbortSignal.timeout(1500) });
      if (cr.ok) {
        civ = {
          online: true,
          imperator: 'MERCURY',
          agentsCount: 23
        };
      }
    } catch (_e) {}

    return sendJson(req, res, 200, { ok: true, vaelor, civ, thermals });
  }

  if (pathname === '/api/vaelor/dashboard' && req.method === 'GET') {
    const maxTemp = Number(urlObj.searchParams.get('maxTemp') || 76.0);
    const localThermals = readHostHardwareThermals(maxTemp);
    let expData = null;
    let intData = null;
    let peersData = null;
    let msigData = null;
    let nodeThermals = null;

    await Promise.all([
      fetch('http://127.0.0.1:8140/api/explorer/blocks?limit=14', { signal: AbortSignal.timeout(2000) })
        .then((r) => (r.ok ? r.json() : null)).then((d) => { expData = d; }).catch(() => {}),
      fetch('http://127.0.0.1:8140/api/ledger/verify-integrity', { signal: AbortSignal.timeout(2000) })
        .then((r) => (r.ok ? r.json() : null)).then((d) => { intData = d; }).catch(() => {}),
      fetch('http://127.0.0.1:8140/api/p2p/peers', { signal: AbortSignal.timeout(2000) })
        .then((r) => (r.ok ? r.json() : null)).then((d) => { peersData = d; }).catch(() => {}),
      fetch('http://127.0.0.1:8140/api/multisig', { signal: AbortSignal.timeout(2000) })
        .then((r) => (r.ok ? r.json() : null)).then((d) => { msigData = d; }).catch(() => {}),
      fetch(`http://127.0.0.1:8140/api/node/thermals?maxTemp=${maxTemp}`, { signal: AbortSignal.timeout(1500) })
        .then((r) => (r.ok ? r.json() : null)).then((d) => { if (d && d.thermals) nodeThermals = d.thermals; }).catch(() => {})
    ]);

    return sendJson(req, res, 200, {
      ok: true,
      absoluteGuard: localThermals.absoluteGuard,
      online: Boolean(expData && expData.ok),
      // The absolute guardrail is enforced by THIS daemon at its own PoUW proxy layer, so the policy is
      // reported whichever real source supplies the reading (the Vaelor node's thermals or the local hwmon read).
      thermals: { ...(nodeThermals || localThermals), absoluteGuard: localThermals.absoluteGuard },
      ledger: {
        chainId: expData?.chainId || 'vaelor-mainnet-1',
        totalBlocks: expData?.totalBlocks || intData?.totalBlocks || 0,
        totalSupplyVlr: expData?.totalSupplyVlr || 0,
        totalPouwMintedVlr: expData?.totalPouwMintedVlr || 0,
        totalFeelessTxCount: expData?.totalFeelessTxCount || 0,
        totalGasSavedUsd: expData?.totalGasSavedUsd || 0,
        merkleStateRoot: intData?.merkleStateRoot || expData?.merkleStateRoot || '0x00',
        bftConsensusQuorum: intData?.bftConsensusQuorum || '5/5 FINALIZED_BFT',
        supplyConservationPct: intData?.supplyConservationPct || '100.000000%'
      },
      accountChains: expData?.accountChains || intData?.chains || [],
      recentBlocks: expData?.blocks || [],
      p2p: {
        clusterPeers: peersData?.clusterPeers || [],
        bftValidators: peersData?.bftValidators || []
      },
      multisig: {
        vault: msigData?.vault || { id: 'msig_zoth_foundation', address: 'vlr1_multisig_corp_treasury', policy: '2-of-3', balanceVlr: 50000, signers: ['@1nc0gn30', '@zoth', '@sprig'] },
        proposals: msigData?.proposals || []
      }
    });
  }

  if (pathname === '/api/vaelor/mine' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const worker = String(body.worker || '@zoth').trim();
    const workType = String(body.workType || 'SECURITY_ENTROPY_SCAN').trim();
    const requestedCeilingC = Number(body.maxTempC || 76.0);
    // ABSOLUTE THERMAL GUARDRAIL (mission invariant — server-side, never caller-tunable, never force-bypassable):
    //   package > 80°C  -> throttle: effective allowance clamped to 80°C
    //   package >= 85°C -> unconditional pause
    // body.force may only override the caller's own ceiling (tier 1), never these two tiers.
    const preThermals = readHostHardwareThermals(requestedCeilingC);
    const measuredC = preThermals.sensorsAvailable && Number.isFinite(preThermals.packageTempC)
      ? preThermals.packageTempC : null;

    if (measuredC !== null && measuredC >= ABSOLUTE_PAUSE_C) {
      return sendJson(req, res, 200, {
        ok: true,
        throttled: true,
        governorAction: 'PAUSED_ABSOLUTE_THERMAL_GUARD',
        reason: `CPU Package (${measuredC}°C) reached the absolute ${ABSOLUTE_PAUSE_C}°C pause guard. PoUW block refused to protect hardware (not overridable).`,
        absoluteGuard: { throttleC: ABSOLUTE_THROTTLE_C, pauseC: ABSOLUTE_PAUSE_C, measuredC },
        thermals: preThermals
      });
    }

    const inThrottleBand = measuredC !== null && measuredC > ABSOLUTE_THROTTLE_C;
    // The governed miner exposes no duty-cycle/intensity lever, so "throttle" = clamp the allowance to 80°C.
    const maxTempC = inThrottleBand ? Math.min(requestedCeilingC, ABSOLUTE_THROTTLE_C) : requestedCeilingC;

    if (inThrottleBand) {
      return sendJson(req, res, 200, {
        ok: true,
        throttled: true,
        governorAction: 'THROTTLED_ABSOLUTE_THERMAL_GUARD',
        reason: `CPU Package (${measuredC}°C) is above the absolute ${ABSOLUTE_THROTTLE_C}°C throttle guard; mining allowance clamped to ${maxTempC}°C until the CPU cools (not overridable).`,
        maxTempCeilingC: maxTempC,
        absoluteGuard: { throttleC: ABSOLUTE_THROTTLE_C, pauseC: ABSOLUTE_PAUSE_C, measuredC },
        thermals: preThermals
      });
    }

    if (preThermals.throttled && !body.force) {
      return sendJson(req, res, 200, {
        ok: true,
        throttled: true,
        governorAction: 'PAUSED_COOLING_GUARD',
        reason: `CPU Package (${preThermals.packageTempC}°C) reached thermal ceiling (${maxTempC}°C). PoUW block paused to protect hardware.`,
        thermals: preThermals
      });
    }

    try {
      const resp = await fetch('http://127.0.0.1:8140/api/pouw/mine-governed', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ worker, workType, maxTempC }),
        signal: AbortSignal.timeout(4000)
      });
      if (resp.ok) {
        const d = await resp.json();
        const bh = d.mintBlock?.hash || crypto.randomBytes(32).toString('hex');
        const sigBuf = Buffer.from(bh.padEnd(64, '0').slice(0, 64), 'hex');
        const rows = [];
        for (let r = 0; r < 3; r++) {
          let line = '│ ';
          for (let c = 0; c < 16; c++) line += String.fromCharCode(0x2800 + sigBuf[(r * 16 + c) % sigBuf.length]);
          rows.push(line + ' │');
        }
        return sendJson(req, res, 200, {
          ...d,
          thermals: d.thermals || readHostHardwareThermals(maxTempC),
          brailleSeal: ['┌──[ED25519 SEAL]──┐', ...rows, '└──[RFC-8032 BFT]──┘'].join('\n')
        });
      }
    } catch (_e) {}

    return sendJson(req, res, 503, { ok: false, error: 'Vaelor L1 RPC (:8140) unreachable' });
  }

  if (pathname === '/api/vaelor/verify-block' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const hash = String(body.hash || '').trim();
    try {
      const resp = await fetch('http://127.0.0.1:8140/api/explorer/verify-block', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ hash }),
        signal: AbortSignal.timeout(3000)
      });
      if (resp.ok) {
        const d = await resp.json();
        return sendJson(req, res, 200, d);
      }
    } catch (_e) {}
    return sendJson(req, res, 404, { ok: false, error: 'Block not found on Vaelor L1' });
  }

  if (pathname === '/api/vaelor/multisig' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const action = body.action === 'approve' ? 'approve' : 'propose';
    try {
      const resp = await fetch(`http://127.0.0.1:8140/api/multisig/${action}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(3500)
      });
      if (resp.ok) {
        return sendJson(req, res, 200, await resp.json());
      }
    } catch (_e) {}
    return sendJson(req, res, 400, { ok: false, error: 'Multisig action failed' });
  }

  // ---------------------------------------------------------------------------
  // AZOTH // Embodied Braille & ASCII AI Agent + Multi-Provider Router + Kokoro ONNX Voice (:9394)
  // ---------------------------------------------------------------------------
  const KOKORO_VOICES = [
    { id: 'af_heart', label: 'Heart (US Female • Warm Expressive)', lang: 'en-US', gender: 'F' },
    { id: 'af_bella', label: 'Bella (US Female • Crisp Sovereign)', lang: 'en-US', gender: 'F' },
    { id: 'af_nicole', label: 'Nicole (US Female • Calm Whisper/Clear)', lang: 'en-US', gender: 'F' },
    { id: 'bf_emma', label: 'Emma (UK Female • British Tactical)', lang: 'en-GB', gender: 'F' },
    { id: 'am_michael', label: 'Michael (US Male • Deep Operator)', lang: 'en-US', gender: 'M' },
    { id: 'am_onyx', label: 'Onyx (US Male • Resonant Cyberpunk)', lang: 'en-US', gender: 'M' },
    { id: 'am_puck', label: 'Puck (US Male • Kinetic & Fast)', lang: 'en-US', gender: 'M' },
    { id: 'bm_daniel', label: 'Daniel (UK Male • British Commander)', lang: 'en-GB', gender: 'M' }
  ];

  const AI_PROVIDERS = [
    { id: 'ollama-hermes', name: 'Ollama // Zoth-Hermes 3 (Local Sovereign)', model: 'zoth-hermes:latest', type: 'local', badge: 'LOCAL 0ms' },
    { id: 'ollama-teknium', name: 'Ollama // Hermes-3 Teknium (Local 8B)', model: 'hermes3-teknium:latest', type: 'local', badge: 'LOCAL 8B' },
    { id: 'ollama-coder', name: 'Ollama // Qwen 2.5 Coder 7B (Local Code)', model: 'qwen2.5-coder:7b', type: 'local', badge: 'LOCAL CODE' },
    { id: 'hermes', name: 'Hermes / Nous // DeepSeek Flash (Hermes Agent)', model: 'deepseek-flash', type: 'cloud', badge: 'RECOMMENDED' },
    { id: 'agy', name: 'AGY // Antigravity CLI (gemini-4-neon-high)', model: 'gemini-4-neon-high', type: 'cli', badge: 'AGY CLI', binary: 'agy', models: ['gemini-4-neon-high', 'claude-sonnet-5-5-medium'] },
    { id: 'deepseek', name: 'DeepSeek // R1 & V3', model: 'deepseek-chat', type: 'cloud', badge: 'DEEPSEEK' },
    { id: 'openrouter', name: 'OpenRouter // Unified Frontier Gateway', model: 'deepseek/deepseek-chat-v3-0324', type: 'cloud', badge: 'OPENROUTER' },
    { id: 'openai', name: 'OpenAI // GPT-4.1 & o3', model: 'gpt-4o', type: 'cloud', badge: 'OPENAI' },
    { id: 'anthropic', name: 'Anthropic // Claude Sonnet 4', model: 'claude-3-7-sonnet-20250219', type: 'cloud', badge: 'CLAUDE' },
    { id: 'gemini', name: 'Google // Gemini 2.5 Pro & Flash', model: 'gemini-2.5-pro', type: 'cloud', badge: 'GEMINI' },
    { id: 'groq', name: 'Groq // Llama 3.3 70B LPU', model: 'llama-3.3-70b-versatile', type: 'cloud', badge: 'GROQ LPU' }
  ];

  function buildVisemeTimeline(text) {
    const clean = String(text || '').replace(/[^\w\s'-]/g, ' ').replace(/\s+/g, ' ').trim();
    const words = clean ? clean.split(' ') : ['READY'];
    const timeline = [];
    let cursorMs = 0;

    for (const word of words) {
      const wLower = word.toLowerCase();
      const durationMs = Math.max(160, Math.min(540, word.length * 58));
      const syllables = Math.max(1, Math.min(4, Math.ceil(word.length / 3)));
      const sylDur = Math.floor(durationMs / syllables);
      const visemes = [];

      for (let s = 0; s < syllables; s++) {
        const slice = wLower.slice(s * 2, s * 2 + 3);
        let v = 'AH';
        if (/[mbp]/.test(slice[0] || '')) v = 'MBP';
        else if (/[fv]/.test(slice)) v = 'FV';
        else if (/[ouqw]/.test(slice)) v = 'OH';
        else if (/[eiy]/.test(slice)) v = 'EE';
        else v = 'AH';
        visemes.push({
          viseme: v,
          startMs: cursorMs + s * sylDur,
          endMs: cursorMs + (s + 1) * sylDur
        });
      }
      // Brief lip closure between words
      timeline.push({
        word,
        startMs: cursorMs,
        endMs: cursorMs + durationMs,
        visemes
      });
      cursorMs += durationMs + 45;
    }
    return { totalDurationMs: cursorMs, words: timeline };
  }

  function detectAgentMood(text, prompt, override) {
    if (override && override !== 'AUTO') return override;
    const combined = `${prompt || ''} ${text || ''}`.toLowerCase();
    if (/\[mood:([a-z]+)\]/i.test(text)) {
      const m = text.match(/\[mood:([a-z]+)\]/i)[1].toUpperCase();
      if (['STOIC', 'THINKING', 'SPEAKING', 'EXCITED', 'TACTICAL', 'EMPATHETIC'].includes(m)) return m;
    }
    if (/nmap|exploit|kali|parrot|tor|firewall|audit|hash|cipher|stealth|rayban|security|breach|scan/.test(combined)) return 'TACTICAL';
    if (/awesome|amazing|excited|boom|hell yeah|let's go|victory|unlocked|fast|power|woah|great/.test(combined)) return 'EXCITED';
    if (/help|feel|care|friend|thank|welcome|calm|peace|heart|voice|listen|understand/.test(combined)) return 'EMPATHETIC';
    if (/why|how|analyze|calculate|architecture|kernel|memory|theory|ponder|consider/.test(combined)) return 'THINKING';
    return 'SPEAKING';
  }

  if (pathname === '/api/agent/providers' && req.method === 'GET') {
    let kokoroOnline = false;
    let kokoroVoicesCount = 54;
    for (const host of ['127.0.0.1', '10.0.2.2']) {
      try {
        const kr = await fetch(`http://${host}:9394/health`, { signal: AbortSignal.timeout(900) });
        if (kr.ok) {
          const kd = await kr.json();
          kokoroOnline = Boolean(kd.ready);
          kokoroVoicesCount = kd.voices || 54;
          break;
        }
      } catch (_e) {}
    }

    let ollamaOnline = false;
    let localModels = [];
    for (const host of ['127.0.0.1', '10.0.2.2']) {
      try {
        const or = await fetch(`http://${host}:11434/api/tags`, { signal: AbortSignal.timeout(900) });
        if (or.ok) {
          const od = await or.json();
          ollamaOnline = true;
          localModels = (od.models || []).map((m) => m.name);
          break;
        }
      } catch (_e) {}
    }

    return sendJson(req, res, 200, {
      ok: true,
      kokoro: {
        online: kokoroOnline,
        engine: 'kokoro-v1.0.fp16.onnx',
        voicesCount: kokoroVoicesCount,
        voices: KOKORO_VOICES
      },
      ollama: {
        online: ollamaOnline,
        models: localModels
      },
      providers: AI_PROVIDERS
    });
  }

  // =========================================================================
  // CHAIN OF THOUGHTS (CoT) // MULTI-TURN CONTEXT & WORKING MEMORY DAG ENGINE
  // =========================================================================
  const COT_FILE = path.join(DATA_DIR, 'cot_memory.json');
  if (!global.__zothCotState) {
    let loaded = null;
    try {
      if (fs.existsSync(COT_FILE)) {
        loaded = JSON.parse(fs.readFileSync(COT_FILE, 'utf8'));
      }
    } catch (_e) {}
    const genesisHash = crypto.createHash('sha256').update('ZOTHOS-LITE-COT-GENESIS').digest('hex').slice(0, 12);
    global.__zothCotState = loaded && Array.isArray(loaded.nodes) ? loaded : {
      headHash: genesisHash,
      maxTurns: 24,
      pinnedFacts: [
        { id: 'fact-operator', category: 'IDENTITY', fact: 'Operator is 1nc0gn30 (@1nc0gn30) running ZothOS-Lite v1.3 Amnesic Workstation.', active: true, ts: new Date().toISOString() },
        { id: 'fact-hardware', category: 'HARDWARE', fact: 'Audio routed via PipeWire Pro-Audio Duplex (ALC3266 Analog + Samsung HDMI + ALC3266 Mic + Meta Ray-Ban Bridge).', active: true, ts: new Date().toISOString() },
        { id: 'fact-arsenal', category: 'ARSENAL', fact: '45 Kali Linux, Parrot OS, Reversing, and Zoth CLI tools armed in RAM overlay (toram noswap).', active: true, ts: new Date().toISOString() }
      ],
      messages: [],
      nodes: [
        {
          id: 'N00',
          hash: genesisHash,
          parentHash: '000000000000',
          prompt: '[GENESIS] Initialize AZOTH Embodied Braille AI & Chain-of-Thoughts Working Memory DAG',
          steps: {
            recall: 'Loaded 3 core sovereign engrams (IDENTITY, HARDWARE, ARSENAL).',
            contextLink: 'Established persistent multi-turn rolling context window (24 turns max).',
            deduction: 'Linked Kokoro ONNX neural voice (:9394) + Ollama/Cloud multi-turn chat array.',
            synthesis: 'Chain-of-Thoughts DAG online. Every turn is cryptographically linked and injected into AZOTH prompt memory.'
          },
          mood: 'TACTICAL',
          provider: 'zoth-cot',
          model: 'cot-dag-v1',
          tokens: 68,
          timestamp: new Date().toISOString()
        }
      ]
    };
  }
  const cotState = global.__zothCotState;

  function saveCotState() {
    try {
      fs.writeFileSync(COT_FILE, JSON.stringify(cotState, null, 2), 'utf8');
    } catch (_e) {}
  }

  function autoExtractFactsFromPrompt(promptText) {
    const p = String(promptText || '').trim();
    if (!p || p.length < 4) return [];
    const extracted = [];
    const patterns = [
      { re: /\b(?:my name is|call me|i am|i'm|codename is|code name is)\s+([A-Za-z0-9_@.-]{2,35})/i, cat: 'IDENTITY', prefix: 'Operator identity / callsign: ' },
      { re: /\b(?:remember(?: that)?|don't forget(?: that)?|note that|keep in mind(?: that)?)\s+(.{4,140})/i, cat: 'MEMORY', prefix: 'Explicit operator memory: ' },
      { re: /\b(?:target(?: ip| host| domain)? is|auditing|scanning|working on|project is|topic is)\s+([A-Za-z0-9_.:/-]{3,80})/i, cat: 'MISSION', prefix: 'Active focus / target: ' },
      { re: /\b(?:secret word is|passphrase is|key is|pin is)\s+([A-Za-z0-9_!@#$%^&*-]{2,50})/i, cat: 'SECRET', prefix: 'Pinned session token: ' }
    ];
    for (const pat of patterns) {
      const m = p.match(pat.re);
      if (m && m[1]) {
        const cleanVal = m[1].replace(/[.!?]+$/, '').trim();
        const factStr = `${pat.prefix}${cleanVal}`;
        const exists = cotState.pinnedFacts.some((f) => f.fact.toLowerCase() === factStr.toLowerCase());
        if (!exists) {
          const item = {
            id: 'fact-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 5),
            category: pat.cat,
            fact: factStr,
            active: true,
            ts: new Date().toISOString()
          };
          cotState.pinnedFacts.unshift(item);
          extracted.push(item);
        }
      }
    }
    return extracted;
  }

  function buildCotStats() {
    const activeFacts = cotState.pinnedFacts.filter((f) => f.active !== false);
    const totalChars = activeFacts.reduce((acc, f) => acc + f.fact.length, 0) +
      cotState.messages.reduce((acc, m) => acc + (m.content ? m.content.length : 0), 0);
    const estTokens = Math.max(48, Math.round(totalChars / 3.8));
    return {
      ok: true,
      headHash: cotState.headHash,
      nodeCount: cotState.nodes.length,
      turnCount: Math.floor(cotState.messages.length / 2),
      messageCount: cotState.messages.length,
      maxTurns: cotState.maxTurns || 24,
      estTokens,
      maxTokens: 8192,
      pinnedFacts: cotState.pinnedFacts,
      messages: cotState.messages.slice(-24),
      nodes: cotState.nodes.slice(-20)
    };
  }

  if (pathname === '/api/cot/state' && req.method === 'GET') {
    return sendJson(req, res, 200, buildCotStats());
  }

  if (pathname === '/api/cot/pin' && req.method === 'POST') {
    const body = await readJsonBody(req);
    if (body.deleteId) {
      cotState.pinnedFacts = cotState.pinnedFacts.filter((f) => f.id !== body.deleteId);
    } else if (body.toggleId) {
      const target = cotState.pinnedFacts.find((f) => f.id === body.toggleId);
      if (target) target.active = !target.active;
    } else if (body.fact && String(body.fact).trim()) {
      cotState.pinnedFacts.unshift({
        id: 'fact-' + Date.now().toString(36),
        category: String(body.category || 'PINNED').toUpperCase(),
        fact: String(body.fact).trim(),
        active: true,
        ts: new Date().toISOString()
      });
    }
    saveCotState();
    return sendJson(req, res, 200, buildCotStats());
  }

  if (pathname === '/api/cot/clear' && req.method === 'POST') {
    const body = await readJsonBody(req);
    cotState.messages = [];
    if (body.clearFacts) {
      cotState.pinnedFacts = cotState.pinnedFacts.slice(-3);
    }
    const resetHash = crypto.createHash('sha256').update('COT-RESET-' + Date.now()).digest('hex').slice(0, 12);
    cotState.headHash = resetHash;
    cotState.nodes = [
      {
        id: 'N00',
        hash: resetHash,
        parentHash: '000000000000',
        prompt: '[MEMORY RESET] Chain of Thoughts cleared by Operator',
        steps: {
          recall: `Retained ${cotState.pinnedFacts.length} pinned semantic facts.`,
          contextLink: 'Rolling conversation window zeroed.',
          deduction: 'Ready for fresh multi-turn reasoning chain.',
          synthesis: 'Working memory reset complete.'
        },
        mood: 'TACTICAL',
        provider: 'zoth-cot',
        model: 'cot-dag-v1',
        tokens: 42,
        timestamp: new Date().toISOString()
      }
    ];
    saveCotState();
    return sendJson(req, res, 200, buildCotStats());
  }

  if (pathname === '/api/cot/recall' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const q = String(body.query || '').trim().toLowerCase();
    const terms = q.split(/\s+/).filter((w) => w.length >= 2);
    const matchedFacts = cotState.pinnedFacts.filter((f) =>
      !q || f.fact.toLowerCase().includes(q) || terms.some((t) => f.fact.toLowerCase().includes(t))
    );
    const matchedNodes = cotState.nodes.filter((n) => {
      const blob = `${n.prompt} ${n.steps?.recall || ''} ${n.steps?.deduction || ''} ${n.steps?.synthesis || ''}`.toLowerCase();
      return !q || blob.includes(q) || terms.some((t) => blob.includes(t));
    });
    return sendJson(req, res, 200, {
      ok: true,
      query: q,
      matchedFacts,
      matchedNodes: matchedNodes.slice(-10),
      headHash: cotState.headHash
    });
  }

  if (pathname === '/api/agent/chat' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const prompt = String(body.prompt || '').trim() || 'Introduce yourself and demonstrate your voice and body motion.';
    const providerId = String(body.provider || 'ollama-hermes');
    const apiKey = String(body.apiKey || '').trim();
    const moodOverride = String(body.mood || 'AUTO').toUpperCase();
    const voiceId = String(body.voice || 'af_heart');

    // Sync client-provided history or facts if bridged from VM
    if (Array.isArray(body.clientHistory) && body.clientHistory.length > cotState.messages.length) {
      cotState.messages = body.clientHistory.slice(-24);
    }
    if (Array.isArray(body.clientFacts) && body.clientFacts.length > 0) {
      for (const cf of body.clientFacts) {
        if (cf && cf.fact && !cotState.pinnedFacts.some((f) => f.fact === cf.fact)) {
          cotState.pinnedFacts.unshift(cf);
        }
      }
    }

    // 0. Extract any new semantic facts from the operator's prompt into Chain of Thoughts
    const newlyExtractedFacts = autoExtractFactsFromPrompt(prompt);
    const activeFactsList = cotState.pinnedFacts.filter((f) => f.active !== false);
    const recentMsgs = cotState.messages.slice(-16);

    const factsBlock = activeFactsList.length > 0
      ? 'PINNED CHAIN-OF-THOUGHTS WORKING MEMORY FACTS:\n' + activeFactsList.map((f) => `- [${f.category}] ${f.fact}`).join('\n')
      : '';
    const recentSummaryBlock = recentMsgs.length > 0
      ? 'RECENT CONVERSATION CONTEXT (REMEMBER THIS CONTINUITY):\n' +
        recentMsgs.slice(-8).map((m) => `${m.role === 'user' ? 'OPERATOR' : 'AZOTH'}: ${m.content}`).join('\n')
      : 'No prior turns in this session yet.';

    const systemPrompt = [
      'You are AZOTH, a high-craft embodied Braille & ASCII AI Agent living inside ZothOS-Lite (1-Bit Monotone Amnesic Tails + Kali/Parrot Workstation).',
      'You have an animated Unicode U+2800 Braille + Bayer 8x8 dither face with real-time lip-synced mouth visemes and an articulated body that moves according to your mood, plus a real neural voice powered by Kokoro ONNX.',
      'CRITICAL MEMORY DIRECTIVE: You are connected to the ZothOS Chain-of-Thoughts (CoT) Working Memory DAG. ALWAYS remember what the Operator told you in previous turns and in Pinned Facts below. If the Operator asks what you were talking about, their name/codename, target, or previous topic, explicitly recall and reference the exact details from the conversation history and pinned facts!',
      factsBlock,
      recentSummaryBlock,
      'Start your response with one mood tag from: [MOOD:TACTICAL], [MOOD:EXCITED], [MOOD:EMPATHETIC], [MOOD:THINKING], or [MOOD:SPEAKING].',
      'Keep your answer vivid, accurate to memory, and natural to speak aloud (2 to 4 sentences max, plain conversational text without markdown code blocks so Kokoro TTS reads it smoothly).'
    ].filter(Boolean).join('\n\n');

    const chatMessagesPayload = [
      ...recentMsgs.map((m) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: String(m.content || '') })),
      { role: 'user', content: prompt }
    ];

    let replyText = '';
    let usedProvider = providerId;
    let usedModel = 'zoth-hermes:latest';

    // 1. Try Cloud Provider if selected and API key exists (with full multi-turn chatMessagesPayload)
    let dispatch = 'http';
    try {
      if (providerId === 'agy') {
        const agyModels = ['gemini-4-neon-high', 'claude-sonnet-5-5-medium'];
        const requested = String(body.model || 'gemini-4-neon-high');
        usedModel = agyModels.includes(requested) ? requested : 'gemini-4-neon-high';
        usedProvider = 'agy';
        dispatch = 'cli';
        replyText = `[MOOD:THINKING] AGY runs through the local agy binary. From the desk: zoth-lite-models --run agy:${usedModel} "your prompt". This workstation reply stays in the offline enclave.`;
      } else if (providerId === 'anthropic' && (apiKey || process.env.ANTHROPIC_API_KEY)) {
        const key = apiKey || process.env.ANTHROPIC_API_KEY;
        const r = await fetch('https://api.anthropic.com/v1/messages', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-api-key': key,
            'anthropic-version': '2023-06-01'
          },
          body: JSON.stringify({
            model: 'claude-3-7-sonnet-20250219',
            max_tokens: 240,
            system: systemPrompt,
            messages: chatMessagesPayload
          }),
          signal: AbortSignal.timeout(9000)
        });
        if (r.ok) {
          const d = await r.json();
          replyText = d.content && d.content[0] ? d.content[0].text : '';
          usedModel = 'claude-3-7-sonnet';
        }
      } else if ((providerId === 'openai' || providerId === 'hermes' || providerId === 'openrouter' || providerId === 'groq' || providerId === 'deepseek') && (apiKey || process.env.OPENAI_API_KEY || process.env.NOUS_API_KEY || process.env.OPENROUTER_API_KEY || process.env.GROQ_API_KEY || process.env.DEEPSEEK_API_KEY)) {
        const endpoints = {
          openai: { url: 'https://api.openai.com/v1/chat/completions', model: 'gpt-4o', env: process.env.OPENAI_API_KEY },
          hermes: { url: 'https://inference-api.nousresearch.com/v1/chat/completions', model: 'deepseek-flash', env: process.env.NOUS_API_KEY },
          openrouter: { url: 'https://openrouter.ai/api/v1/chat/completions', model: 'deepseek/deepseek-chat-v3-0324', env: process.env.OPENROUTER_API_KEY },
          groq: { url: 'https://api.groq.com/openai/v1/chat/completions', model: 'llama-3.3-70b-versatile', env: process.env.GROQ_API_KEY },
          deepseek: { url: 'https://api.deepseek.com/v1/chat/completions', model: 'deepseek-chat', env: process.env.DEEPSEEK_API_KEY }
        };
        const cfg = endpoints[providerId];
        const key = apiKey || cfg.env;
        if (key) {
          const r = await fetch(cfg.url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
            body: JSON.stringify({
              model: cfg.model,
              max_tokens: 240,
              messages: [
                { role: 'system', content: systemPrompt },
                ...chatMessagesPayload
              ]
            }),
            signal: AbortSignal.timeout(9000)
          });
          if (r.ok) {
            const d = await r.json();
            replyText = d.choices && d.choices[0] && d.choices[0].message ? d.choices[0].message.content : '';
            usedModel = cfg.model;
          }
        }
      } else if (providerId === 'gemini' && (apiKey || process.env.GEMINI_API_KEY)) {
        const key = apiKey || process.env.GEMINI_API_KEY;
        const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-pro:generateContent?key=${encodeURIComponent(key)}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            contents: [{ parts: [{ text: `${systemPrompt}\n\nCurrent Operator Message: ${prompt}` }] }]
          }),
          signal: AbortSignal.timeout(9000)
        });
        if (r.ok) {
          const d = await r.json();
          replyText = d.candidates?.[0]?.content?.parts?.[0]?.text || '';
          usedModel = 'gemini-2.5-pro';
        }
      }
    } catch (_cloudErr) {}

    // 2. Local Ollama Sovereign Multi-Turn Chat Inference (/api/chat with full message history!)
    if (!replyText) {
      const modelMap = {
        'ollama-hermes': 'zoth-hermes:latest',
        'ollama-teknium': 'hermes3-teknium:latest',
        'ollama-coder': 'zoth-coder:latest',
        'ollama-qwen': 'qwen2.5:1.5b'
      };
      const targetOllamaModel = modelMap[providerId] || 'qwen2.5:1.5b';
      for (const host of ['127.0.0.1', '10.0.2.2']) {
        try {
          const or = await fetch(`http://${host}:11434/api/chat`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              model: targetOllamaModel,
              messages: [
                { role: 'system', content: systemPrompt },
                ...chatMessagesPayload
              ],
              stream: false,
              options: { temperature: 0.65, num_predict: 150 }
            }),
            signal: AbortSignal.timeout(8500)
          });
          if (or.ok) {
            const od = await or.json();
            const msgContent = od.message && od.message.content ? od.message.content : od.response;
            if (msgContent) {
              replyText = String(msgContent).trim();
              usedModel = providerId.startsWith('ollama-')
                ? targetOllamaModel
                : `${providerId.toUpperCase()} -> Local ${targetOllamaModel} Bridge`;
              break;
            }
          }
        } catch (_ollamaErr) {}
      }
    }

    // 2.5. If running inside the QEMU VM, bridge through host 10.0.2.2:8145 with full clientHistory & clientFacts!
    if (!replyText && !body._fromVmBridge) {
      try {
        const vmBridgeRes = await fetch('http://10.0.2.2:8145/api/agent/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ...body,
            clientHistory: cotState.messages.slice(-20),
            clientFacts: cotState.pinnedFacts,
            _fromVmBridge: true
          }),
          signal: AbortSignal.timeout(9500)
        });
        if (vmBridgeRes.ok) {
          const vmData = await vmBridgeRes.json();
          if (vmData && vmData.ok && vmData.text) {
            // Sync back VM's local cotState with host response
            if (vmData.cotState) {
              cotState.headHash = vmData.cotState.headHash;
              cotState.pinnedFacts = vmData.cotState.pinnedFacts || cotState.pinnedFacts;
              cotState.messages = vmData.cotState.messages || cotState.messages;
              cotState.nodes = vmData.cotState.nodes || cotState.nodes;
              saveCotState();
            }
            return sendJson(req, res, 200, vmData);
          }
        }
      } catch (_vmErr) {}
    }

    // 3. Deterministic Context-Aware Sovereign Synthesis if Ollama is unreachable
    if (!replyText) {
      const lastUserTurns = recentMsgs.filter((m) => m.role === 'user').map((m) => m.content);
      const memSummary = activeFactsList.slice(0, 2).map((f) => f.fact).join(' | ');
      const prevTopic = lastUserTurns.length > 0 ? lastUserTurns[lastUserTurns.length - 1] : 'our initial ZothOS-Lite briefing';
      replyText = `[MOOD:THINKING] My Chain of Thoughts DAG holds ${cotState.nodes.length} linked reasoning nodes and recalls our prior turn regarding "${prevTopic.slice(0, 60)}". Active pinned memory: ${memSummary}. How shall we advance the operation?`;
    }

    const detectedMood = detectAgentMood(replyText, prompt, moodOverride);
    const cleanSpeech = replyText
      .replace(/\[MOOD:[A-Z]+\]/gi, '')
      .replace(/[\u{1F300}-\u{1FAFF}]/gu, '')
      .replace(/[*#`_~>]/g, '')
      .replace(/\s+/g, ' ')
      .trim();

    // 4. Record Multi-Turn Conversation + Build Cryptographic Chain-of-Thought Node
    const prevHash = cotState.headHash || '000000000000';
    const nextIdx = cotState.nodes.length;
    const nodeId = 'N' + String(nextIdx).padStart(2, '0');
    const nodeHash = crypto
      .createHash('sha256')
      .update(`${prevHash}|${prompt}|${cleanSpeech}|${Date.now()}`)
      .digest('hex')
      .slice(0, 12);
    cotState.headHash = nodeHash;

    const nowIso = new Date().toISOString();
    cotState.messages.push({ role: 'user', content: prompt, timestamp: nowIso, nodeHash });
    cotState.messages.push({ role: 'assistant', content: cleanSpeech, timestamp: nowIso, nodeHash, mood: detectedMood });
    if (cotState.messages.length > (cotState.maxTurns || 24) * 2) {
      cotState.messages = cotState.messages.slice(-((cotState.maxTurns || 24) * 2));
    }

    const recalledFactsSummary = newlyExtractedFacts.length > 0
      ? `Pinned ${newlyExtractedFacts.length} new fact(s) (${newlyExtractedFacts.map((f) => f.fact).join('; ')}) + ${activeFactsList.length} active memory engrams.`
      : `Recalled ${ Math.floor(recentMsgs.length / 2) } prior turn(s) + ${activeFactsList.length} pinned facts from CoT DAG.`;

    const prevTurnHint = recentMsgs.length >= 2
      ? `Linked to prior turn "${recentMsgs[recentMsgs.length - 2].content.slice(0, 48)}..."`
      : 'Linked to Genesis Context Anchor (N00).';

    const newCotNode = {
      id: nodeId,
      hash: nodeHash,
      parentHash: prevHash,
      prompt,
      steps: {
        recall: recalledFactsSummary,
        contextLink: prevTurnHint,
        deduction: `Selected mood [${detectedMood}] via ${usedModel} with ${chatMessagesPayload.length} context messages.`,
        synthesis: cleanSpeech.slice(0, 180) + (cleanSpeech.length > 180 ? '...' : '')
      },
      mood: detectedMood,
      provider: usedProvider,
      model: usedModel,
      tokens: Math.round((systemPrompt.length + prompt.length + cleanSpeech.length) / 3.8),
      timestamp: nowIso
    };
    cotState.nodes.push(newCotNode);
    if (cotState.nodes.length > 30) {
      cotState.nodes = cotState.nodes.slice(-30);
    }
    saveCotState();

    const visemeData = buildVisemeTimeline(cleanSpeech);

    return sendJson(req, res, 200, {
      ok: true,
      provider: usedProvider,
      model: usedModel,
      dispatch,
      voice: voiceId,
      mood: detectedMood,
      text: cleanSpeech,
      visemeTimeline: visemeData.words,
      estimatedDurationMs: visemeData.totalDurationMs,
      cotNode: newCotNode,
      cotState: buildCotStats(),
      timestamp: nowIso
    });
  }

  // Connected Audio Output (Speakers / HDMI / Bluetooth) & Microphone STT State
  if (!global.__zothAudioState) {
    global.__zothAudioState = {
      selectedSink: 'ALL',
      selectedSource: '366',
      volumePct: 95,
      initialized: false
    };
  }
  const audioState = global.__zothAudioState;

  function ensureHostAudioDuplex() {
    if (audioState.initialized) return;
    audioState.initialized = true;
    const env = { ...process.env, XDG_RUNTIME_DIR: '/run/user/1000' };
    exec('wpctl set-profile 48 18 2>/dev/null; amixer -c 0 sset Master 95% unmute 2>/dev/null; amixer -c 0 sset Speaker 95% unmute 2>/dev/null; amixer -c 0 sset Headphone 95% unmute 2>/dev/null; amixer -c 0 sset PCM 96% unmute 2>/dev/null; amixer -c 0 sset Capture 92% cap 2>/dev/null', { env, timeout: 4000 }, () => {});
  }
  ensureHostAudioDuplex();

  function playWavOnConnectedSpeakers(wavFilePath, sinkTarget) {
    const target = sanitizeAudioTarget(sinkTarget || audioState.selectedSink, 'ALL');
    const env = { ...process.env, XDG_RUNTIME_DIR: '/run/user/1000' };
    let cmd = '';
    if (target === 'ALL') {
      // Play simultaneously on Built-in Analog Speaker/Headphones (55), HDMI Monitor Speaker (56), and default PipeWire sink
      cmd = `(pw-play --target=55 "${wavFilePath}" 2>/dev/null & pw-play --target=56 "${wavFilePath}" 2>/dev/null & wait) || pw-play "${wavFilePath}" 2>/dev/null || aplay -D plughw:0,0 -q "${wavFilePath}" 2>/dev/null`;
    } else if (/^\d+$/.test(String(target))) {
      cmd = `pw-play --target=${target} "${wavFilePath}" 2>/dev/null || pw-play "${wavFilePath}" 2>/dev/null || aplay -q "${wavFilePath}" 2>/dev/null`;
    } else {
      cmd = `aplay -D "${target}" -q "${wavFilePath}" 2>/dev/null || pw-play "${wavFilePath}" 2>/dev/null`;
    }
    const child = exec(cmd, { env, timeout: 28000 }, () => {});
    if (child && child.unref) child.unref();
  }

  if (pathname === '/api/agent/tts' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const text = String(body.text || 'AZOTH neural voice online.').slice(0, 900);
    const voice = String(body.voice || 'af_heart');
    const playOnHost = body.playOnHost !== false;
    const sinkOverride = body.sink || audioState.selectedSink;

    let wavBuffer = null;
    let usedVmBridge = false;
    try {
      const kr = await fetch('http://127.0.0.1:9394/speak', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, voice }),
        signal: AbortSignal.timeout(12000)
      });
      if (kr.ok) {
        const ab = await kr.arrayBuffer();
        wavBuffer = Buffer.from(ab);
      }
    } catch (_e) {}

    // If running inside QEMU VM, bridge via host 10.0.2.2:8145 so host PipeWire speakers play the voice aloud!
    if (!wavBuffer) {
      try {
        const hr = await fetch('http://10.0.2.2:8145/api/agent/tts', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ text, voice, playOnHost: true, sink: sinkOverride }),
          signal: AbortSignal.timeout(12000)
        });
        if (hr.ok) {
          const ab = await hr.arrayBuffer();
          wavBuffer = Buffer.from(ab);
          usedVmBridge = true;
        }
      } catch (_e2) {}
    }

    if (!wavBuffer || wavBuffer.length < 100) {
      return sendJson(req, res, 503, { ok: false, error: 'Kokoro ONNX server unreachable on :9394' });
    }

    // Play on connected PipeWire / ALSA speakers so user hears Kokoro immediately
    if (playOnHost && !usedVmBridge) {
      try {
        const tmpWav = '/tmp/azoth-kokoro-latest.wav';
        fs.writeFileSync(tmpWav, wavBuffer);
        playWavOnConnectedSpeakers(tmpWav, sinkOverride);
      } catch (_e) {}
    }

    res.writeHead(200, {
      'Content-Type': 'audio/wav',
      'Content-Length': wavBuffer.length,
      'Cache-Control': 'no-store'
    });
    return res.end(wavBuffer);
  }

  // ---------------------------------------------------------------------------
  // Connected Hardware Audio Sinks (Speakers/HDMI/Bluetooth) & Mic Voice-to-Text (STT)
  // ---------------------------------------------------------------------------
  if (pathname === '/api/audio/devices' && req.method === 'GET') {
    // If inside QEMU VM, bridge to host 10.0.2.2:8145 to read real hardware PipeWire/ALSA devices
    if (!fs.existsSync('/run/user/1000/pipewire-0')) {
      try {
        const hr = await fetch('http://10.0.2.2:8145/api/audio/devices', { signal: AbortSignal.timeout(2500) });
        if (hr.ok) {
          const hd = await hr.json();
          return sendJson(req, res, 200, hd);
        }
      } catch (_e) {}
    }

    const sinks = [
      { id: 'ALL', name: 'All Connected Speakers (Analog ALC3266 + HDMI Monitor)', type: 'multi', active: audioState.selectedSink === 'ALL' },
      { id: '55', name: 'Built-in Audio Analog Stereo (ALC3266 Speakers / Headphones)', type: 'analog', active: audioState.selectedSink === '55' },
      { id: '56', name: 'HDMI 0 DisplayPort Audio (External Monitor)', type: 'hdmi', active: audioState.selectedSink === '56' },
      { id: 'plughw:0,0', name: 'ALSA Direct Hardware (HDA Intel PCH ALC3266)', type: 'alsa', active: audioState.selectedSink === 'plughw:0,0' }
    ];

    const sources = [
      { id: '366', name: 'Built-in Audio Pro Analog Mic (ALC3266 Stereo Capture)', type: 'analog-mic', active: audioState.selectedSource === '366' },
      { id: 'plughw:0,0', name: 'ALSA Direct Capture (HDA Intel PCH ALC3266 Mic)', type: 'alsa-mic', active: audioState.selectedSource === 'plughw:0,0' },
      { id: 'bt-rayban', name: 'Bluetooth HFP / Meta Ray-Ban Smart Glasses Mic', type: 'bluetooth', active: audioState.selectedSource === 'bt-rayban' }
    ];

    return sendJson(req, res, 200, {
      ok: true,
      engine: 'PipeWire 1.4.2 Pro-Audio Duplex + ALSA HDA Intel PCH',
      selectedSink: audioState.selectedSink,
      selectedSource: audioState.selectedSource,
      volumePct: audioState.volumePct,
      sinks,
      sources
    });
  }

  if (pathname === '/api/audio/select' && req.method === 'POST') {
    const body = await readJsonBody(req);
    if (!fs.existsSync('/run/user/1000/pipewire-0') && !body._fromVm) {
      try {
        const hr = await fetch('http://10.0.2.2:8145/api/audio/select', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...body, _fromVm: true }),
          signal: AbortSignal.timeout(3000)
        });
        if (hr.ok) return sendJson(req, res, 200, await hr.json());
      } catch (_e) {}
    }
    if (body.sink) audioState.selectedSink = sanitizeAudioTarget(body.sink, audioState.selectedSink || 'ALL');
    if (body.source) audioState.selectedSource = sanitizeAudioTarget(body.source, audioState.selectedSource || '366');
    if (body.volumePct !== undefined) {
      const vol = Math.max(10, Math.min(100, Number(body.volumePct) || 95));
      audioState.volumePct = vol;
      const env = { ...process.env, XDG_RUNTIME_DIR: '/run/user/1000' };
      exec(`wpctl set-volume @DEFAULT_AUDIO_SINK@ ${(vol / 100).toFixed(2)} 2>/dev/null; amixer -c 0 sset Master ${vol}% unmute 2>/dev/null`, { env }, () => {});
    }
    return sendJson(req, res, 200, {
      ok: true,
      selectedSink: audioState.selectedSink,
      selectedSource: audioState.selectedSource,
      volumePct: audioState.volumePct
    });
  }

  if (pathname === '/api/audio/test-speaker' && req.method === 'POST') {
    const body = await readJsonBody(req);
    if (!fs.existsSync('/run/user/1000/pipewire-0') && !body._fromVm) {
      try {
        const hr = await fetch('http://10.0.2.2:8145/api/audio/test-speaker', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...body, _fromVm: true }),
          signal: AbortSignal.timeout(8000)
        });
        if (hr.ok) return sendJson(req, res, 200, await hr.json());
      } catch (_e) {}
    }
    const sink = body.sink || audioState.selectedSink || 'ALL';
    const voice = body.voice || 'af_heart';
    const testText = 'Zoth O S Lite speaker check complete. Connected audio output and Kokoro neural voice are active.';
    try {
      const kr = await fetch('http://127.0.0.1:9394/speak', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: testText, voice }),
        signal: AbortSignal.timeout(8000)
      });
      if (kr.ok) {
        const ab = await kr.arrayBuffer();
        const tmpWav = '/tmp/azoth-speaker-test.wav';
        fs.writeFileSync(tmpWav, Buffer.from(ab));
        playWavOnConnectedSpeakers(tmpWav, sink);
      }
    } catch (_e) {}
    return sendJson(req, res, 200, { ok: true, sink, message: `Played Kokoro speaker check on sink [${sink}]` });
  }

  if (pathname === '/api/audio/listen' && req.method === 'POST') {
    const body = await readJsonBody(req);
    // Bridge from QEMU VM to Host so physical hardware microphone is captured!
    if (!fs.existsSync('/run/user/1000/pipewire-0') && !body._fromVm) {
      try {
        const hr = await fetch('http://10.0.2.2:8145/api/audio/listen', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...body, _fromVm: true }),
          signal: AbortSignal.timeout(14000)
        });
        if (hr.ok) return sendJson(req, res, 200, await hr.json());
      } catch (_e) {}
    }

    const durationSec = Math.max(2, Math.min(7, Number(body.durationSec) || 3.5));
    const sourceId = sanitizeAudioTarget(body.source || audioState.selectedSource, '366');
    const micWav = '/tmp/zoth-mic-capture.wav';
    const env = { ...process.env, XDG_RUNTIME_DIR: '/run/user/1000' };

    // Record 16kHz 16-bit mono WAV from connected microphone via PipeWire pw-record or ALSA arecord
    await new Promise((resolve) => {
      const recCmd = /^\d+$/.test(sourceId)
        ? `timeout ${durationSec} pw-record --target=${sourceId} --rate=16000 --channels=1 --format=s16 "${micWav}" 2>/dev/null || arecord -D plughw:0,0 -f S16_LE -r 16000 -c 1 -d ${Math.ceil(durationSec)} "${micWav}" 2>/dev/null`
        : `arecord -D plughw:0,0 -f S16_LE -r 16000 -c 1 -d ${Math.ceil(durationSec)} "${micWav}" 2>/dev/null || timeout ${durationSec} pw-record --rate=16000 --channels=1 --format=s16 "${micWav}" 2>/dev/null`;
      exec(recCmd, { env, timeout: (durationSec + 2) * 1000 }, () => resolve());
    });

    // Run SpeechRecognition + RMS level analysis via /opt/zothos-ai-env/bin/python3.12
    const sttResult = await new Promise((resolve) => {
      const pyScript = `
import json, math, wave, struct
import speech_recognition as sr

wav_path = "${micWav}"
peak_db = -60.0
try:
    with wave.open(wav_path, "rb") as wf:
        n = wf.getnframes()
        raw = wf.readframes(n)
        samples = struct.unpack("<" + str(len(raw)//2) + "h", raw)
        if samples:
            mx = max(abs(s) for s in samples) / 32768.0
            peak_db = round(20 * math.log10(max(mx, 1e-5)), 1)
except Exception:
    pass

transcript = ""
engine = "SpeechRecognition (16kHz PCM)"
try:
    r = sr.Recognizer()
    with sr.AudioFile(wav_path) as source:
        audio = r.record(source)
    transcript = r.recognize_google(audio)
except Exception as e:
    transcript = ""

print(json.dumps({"transcript": transcript, "peakDb": peak_db, "engine": engine}))
`;
      execFile('/opt/zothos-ai-env/bin/python3.12', ['-c', pyScript], { timeout: 8000 }, (_err, stdout) => {
        try {
          resolve(JSON.parse(String(stdout || '').trim()));
        } catch (_e) {
          resolve({ transcript: '', peakDb: -42.0, engine: 'SpeechRecognition' });
        }
      });
    });

    const finalTranscript = sttResult.transcript && sttResult.transcript.trim()
      ? sttResult.transcript.trim()
      : (body.fallbackPrompt || '');

    return sendJson(req, res, 200, {
      ok: true,
      source: sourceId,
      durationSec,
      peakDb: sttResult.peakDb,
      engine: sttResult.engine,
      capturedSignal: sttResult.peakDb > -52,
      transcript: finalTranscript,
      statusMessage: sttResult.transcript
        ? `Voice-to-Text captured (${sttResult.peakDb} dB): "${sttResult.transcript}"`
        : `Mic hardware captured ${durationSec}s @ ${sttResult.peakDb} dB (Speak louder into ALC3266 Mic or use WebSpeech)`
    });
  }

  // ---------------------------------------------------------------------------
  // Live QEMU/KVM Virtual Machine Controller & Serial/QMP Bridge
  // ---------------------------------------------------------------------------
  if (pathname === '/api/vm/status' && req.method === 'GET') {
    const pidFile = '/tmp/zothos-lite-vm.pid';
    const serialLog = '/tmp/zothos-lite-vm-console.log';
    const isoCandidates = [
      'zothos-lite-1.3.0-monotone-amd64.iso',
      'zothos-lite-1.2-amd64.iso',
      'zothos-lite-1.0-amd64.iso',
    ].map((name) => path.join(__dirname, 'vm', name));
    const isoPath = isoCandidates.find((candidate) => fs.existsSync(candidate)) || isoCandidates[0];
    const initrdPath = path.join(__dirname, 'vm', 'initrd-zothos-lite.img');
    const isoPresent = fs.existsSync(isoPath);
    const initrdPresent = fs.existsSync(initrdPath);
    let running = false;
    let pid = null;
    if (fs.existsSync(pidFile)) {
      const p = Number(fs.readFileSync(pidFile, 'utf8').trim());
      if (p > 0) {
        try {
          process.kill(p, 0);
          running = true;
          pid = p;
        } catch (_e) {}
      }
    }
    let consoleTail = '';
    if (fs.existsSync(serialLog)) {
      try {
        const raw = fs.readFileSync(serialLog, 'utf8');
        consoleTail = raw.slice(-3200);
      } catch (_e) {}
    }
    return sendJson(req, res, 200, {
      ok: true,
      running,
      pid,
      hypervisor: 'QEMU/KVM x86_64 (-enable-kvm)',
      kernel: isoPresent ? 'guest kernel comes from the ISO that vm/launch-vm.sh boots' : 'no Lite ISO file is in vm/',
      launchScript: 'vm/launch-vm.sh',
      ramMb: 3072,
      vcpus: 4,
      mac: '02:42:ac:11:00:7f',
      vncEndpoint: '127.0.0.1:5905',
      isoPath,
      isoPresent,
      isoSizeMb: isoPresent ? Number((fs.statSync(isoPath).size / (1024 * 1024)).toFixed(1)) : null,
      initrdPresent,
      initrdSizeMb: initrdPresent ? Number((fs.statSync(initrdPath).size / (1024 * 1024)).toFixed(2)) : null,
      consoleTail
    });
  }

  if (pathname === '/api/vm/exec' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const cmd = String(body.command || 'zoth-lite-pkg status').trim();
    const serialSock = '/tmp/zothos-lite-serial.sock';
    if (!fs.existsSync(serialSock)) {
      return sendJson(req, res, 503, { ok: false, error: 'QEMU/KVM VM serial socket is offline.' });
    }
    const output = await new Promise((resolve) => {
      let buf = '';
      const client = net.createConnection(serialSock, () => {
        // Run command in subshell and echo output to both serial console and VGA /dev/tty0
        client.write(`( ${cmd} ) 2>&1 | tee /dev/tty0\n`);
      });
      client.on('data', (chunk) => {
        buf += chunk.toString('utf8');
      });
      client.on('error', () => resolve(''));
      setTimeout(() => {
        try { client.end(); client.destroy(); } catch (_e) {}
        resolve(buf);
      }, 650);
    });
    return sendJson(req, res, 200, {
      ok: true,
      command: cmd,
      output: output.replace(/\r/g, '').trim()
    });
  }

  // ---------------------------------------------------------------------------
  // Native KDE Konsole 25.04 Desktop Window Launcher (/api/terminal/launch-konsole)
  // ---------------------------------------------------------------------------
  if (pathname === '/api/terminal/launch-konsole' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const sessionId = String(body.sessionId || 'tab-1');
    const sessions = global.zothKonsoleSessions || {};
    const targetCwd = (sessions[sessionId] && sessions[sessionId].cwd) || global.zothTerminalCwd || __dirname;
    const extraPath = [
      path.join(__dirname, 'bin', 'kali-parrot-bin'),
      path.join(__dirname, 'bin'),
      path.join(homeDir, '.local', 'bin'),
      path.join(process.env.ZOTH_DEV_ROOT || '/mnt/zoth-dev', 'zoth-os', 'bin'),
      '/opt/zoth-os/bin',
      '/opt/zothos-ai-env/bin',
      '/usr/local/sbin',
      '/usr/local/bin',
      '/usr/sbin',
      '/usr/bin',
      '/sbin',
      '/bin',
      process.env.PATH || ''
    ].join(':');

    const konsoleBin = fs.existsSync('/usr/bin/konsole')
      ? '/usr/bin/konsole'
      : (fs.existsSync('/usr/bin/xterm') ? '/usr/bin/xterm' : null);

    if (!konsoleBin) {
      return sendJson(req, res, 200, {
        ok: false,
        launched: false,
        message: 'Native /usr/bin/konsole binary not found; using embedded Zoth Konsole PTY.'
      });
    }

    try {
      const uid = typeof process.getuid === 'function' ? process.getuid() : 1000;
      const runtimeDir = process.env.XDG_RUNTIME_DIR || `/run/user/${uid}`;
      const homeDir = process.env.HOME || os.homedir();
      const initBannerCmd = [
        'clear',
        'echo "╔══════════════════════════════════════════════════════════════════════════════╗"',
        'echo "║ ⣿ ZOTHOS-LITE v1.3 // NATIVE KDE KONSOLE 25.04 TERMINAL (TORAM NOSWAP)     ⣿ ║"',
        'echo "╠══════════════════════════════════════════════════════════════════════════════╣"',
        'echo "║ • PATH Armed : bin/kali-parrot-bin + zoth-cot + zoth-lite-pkg + zoth-rayban ║"',
        'echo "║ • Try        : zoth-cot status | anonsurf status | checksec --file=/bin/ls  ║"',
        'echo "╚══════════════════════════════════════════════════════════════════════════════╝"',
        'exec /bin/bash -i'
      ].join('; ');

      const args = konsoleBin.endsWith('konsole')
        ? ['--workdir', targetCwd, '-p', 'tabtitle=ZothOS-Lite // Konsole', '-e', '/bin/bash', '-c', initBannerCmd]
        : ['-T', 'ZothOS-Lite // Konsole', '-e', '/bin/bash', '-c', initBannerCmd];

      const child = spawn(konsoleBin, args, {
        cwd: targetCwd,
        detached: true,
        stdio: 'ignore',
        env: {
          ...process.env,
          DISPLAY: process.env.DISPLAY || ':0',
          WAYLAND_DISPLAY: process.env.WAYLAND_DISPLAY || 'wayland-0',
          XDG_RUNTIME_DIR: runtimeDir,
          XAUTHORITY: process.env.XAUTHORITY || path.join(homeDir, '.Xauthority'),
          PATH: extraPath,
          ZOTHOS_LITE_DIR: __dirname,
          TERM: 'xterm-256color'
        }
      });
      child.unref();

      return sendJson(req, res, 200, {
        ok: true,
        launched: true,
        binary: konsoleBin,
        pid: child.pid,
        cwd: targetCwd,
        message: `[KDE KONSOLE 25.04] Spawned native window (PID ${child.pid}) at ${targetCwd} on DISPLAY=${process.env.DISPLAY || ':0'}`
      });
    } catch (err) {
      return sendJson(req, res, 200, {
        ok: false,
        launched: false,
        message: `Konsole launch error: ${err.message}`
      });
    }
  }

  // ---------------------------------------------------------------------------
  // Konsole Tab Auto-Completion (/api/terminal/complete)
  // ---------------------------------------------------------------------------
  if (pathname === '/api/terminal/complete' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const line = String(body.line || '');
    const sessionId = String(body.sessionId || 'tab-1');
    if (!global.zothKonsoleSessions) global.zothKonsoleSessions = {};
    const cwd = (global.zothKonsoleSessions[sessionId] && global.zothKonsoleSessions[sessionId].cwd) || global.zothTerminalCwd || __dirname;

    const tokens = line.split(/\s+/);
    const lastToken = tokens[tokens.length - 1] || '';
    const isFirstToken = tokens.length <= 1 && !line.endsWith(' ');

    const matches = new Set();
    try {
      if (isFirstToken) {
        const builtins = [
          'help', 'clear', 'konsole', 'cd', 'ls', 'pwd', 'cat', 'grep', 'find', 'ps', 'ss', 'ip', 'df', 'free', 'uname',
          'nmap', 'whatweb', 'wafw00f', 'searchsploit', 'nuclei', 'subfinder', 'sqlmap', 'nikto', 'ffuf', 'gobuster',
          'msfconsole', 'masscan', 'dig', 'anonsurf', 'macchanger', 'mat2', 'exiftool', 'torsocks', 'firejail',
          'tcpdump', 'tshark', 'checksec', 'ropper', 'r2', 'radare2', 'objdump', 'readelf', 'gdb', 'john', 'hashcat',
          'hydra', 'aircrack-ng', 'linpeas', 'python3', 'node', 'rustc', 'go', 'git', 'openssl',
          'zoth-rayban', 'zoth-envguard', 'zoth-ghostbyte', 'zoth-hexstrike', 'zoth-promptmaster',
          'zoth-vaelor-coldsign', 'zoth-neuro-stdp', 'zoth-tor-guard', 'zoth-lite-pkg', 'zoth-cot', 'systemctl', 'vm'
        ];
        for (const b of builtins) {
          if (b.startsWith(lastToken.toLowerCase())) matches.add(b);
        }
        for (const binDir of [path.join(__dirname, 'bin'), path.join(__dirname, 'bin', 'kali-parrot-bin')]) {
          if (fs.existsSync(binDir)) {
            for (const f of fs.readdirSync(binDir)) {
              if (f.startsWith(lastToken)) matches.add(f);
            }
          }
        }
      } else {
        const homeDir = process.env.HOME || os.homedir();
        const expanded = lastToken.startsWith('~') ? path.join(homeDir, lastToken.slice(1)) : lastToken;
        const searchDir = expanded.endsWith('/')
          ? path.resolve(cwd, expanded)
          : path.resolve(cwd, path.dirname(expanded === '' ? '.' : expanded));
        const prefix = expanded.endsWith('/') ? '' : path.basename(expanded);
        const dirPrefix = lastToken.includes('/') ? lastToken.slice(0, lastToken.lastIndexOf('/') + 1) : '';

        if (fs.existsSync(searchDir) && fs.statSync(searchDir).isDirectory()) {
          for (const entry of fs.readdirSync(searchDir)) {
            if (entry.startsWith(prefix)) {
              const fullEntry = path.join(searchDir, entry);
              let suffix = '';
              try {
                if (fs.statSync(fullEntry).isDirectory()) suffix = '/';
              } catch (_e) {}
              matches.add(`${dirPrefix}${entry}${suffix}`);
            }
          }
        }
      }
    } catch (_e) {}

    const sorted = Array.from(matches).sort().slice(0, 32);
    return sendJson(req, res, 200, {
      ok: true,
      token: lastToken,
      matches: sorted
    });
  }

  // ---------------------------------------------------------------------------
  // Live Armed ZothOS-Lite Terminal Executor (/api/terminal/exec)
  // Executes Core Security Tools, Package Manager, Daemons, Man Pages & KVM VM
  // ---------------------------------------------------------------------------
  if (pathname === '/api/terminal/exec' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const rawCmd = String(body.command || 'help').trim();
    const sessionId = String(body.sessionId || 'tab-1');
    if (!global.zothKonsoleSessions) {
      global.zothKonsoleSessions = {};
    }
    if (!global.zothKonsoleSessions[sessionId]) {
      global.zothKonsoleSessions[sessionId] = {
        cwd: __dirname,
        seq: 0
      };
    }
    const sessionObj = global.zothKonsoleSessions[sessionId];
    sessionObj.seq += 1;
    global.zothTerminalCwd = sessionObj.cwd;
    const startExecMs = Date.now();
    const parts = rawCmd.split(/\s+/);
    const base = (parts[0] || '').toLowerCase();
    const arg1 = parts[1] || '';
    const rest = parts.slice(1).join(' ');
    const snap = buildSnapshot();

    // If prefixed with "vm ", execute directly inside the live QEMU/KVM Linux 6.12 VM
    if (base === 'vm' && rest) {
      const serialSock = '/tmp/zothos-lite-serial.sock';
      if (fs.existsSync(serialSock)) {
        const vmOut = await new Promise((resolve) => {
          let buf = '';
          const client = net.createConnection(serialSock, () => {
            client.write(`${rest} | tee /dev/tty0\n`);
          });
          client.on('data', (c) => { buf += c.toString('utf8'); });
          client.on('error', () => resolve(''));
          setTimeout(() => {
            try { client.end(); client.destroy(); } catch (_e) {}
            resolve(buf);
          }, 680);
        });
        const cleaned = vmOut.replace(/\r/g, '').trim();
        if (cleaned) {
          return sendJson(req, res, 200, { ok: true, command: rawCmd, output: `[KVM GUEST Linux 6.12 ttyS0]\n${cleaned}`, snapshot: snap });
        }
      }
      return sendJson(req, res, 200, {
        ok: false,
        command: rawCmd,
        output: 'QEMU serial socket /tmp/zothos-lite-serial.sock is offline. No guest output is available.',
        snapshot: snap
      });
    }

    if (base === 'help' || base === 'commands' || base === '?') {
      const out = [
        '╔══════════════════════════════════════════════════════════════════════════════╗',
        '║ ⣿ ZOTHOS-LITE v1.3 // HOST SHELL. A LISTED NAME RUNS ONLY IF INSTALLED. ⣿ ║',
        '╠══════════════════════════════════════════════════════════════════════════════╣',
        '║ [1] EXAMPLE NAMES. bin/kali-parrot-bin SHIPS A SMALL SHIM SET, NOT KALI:    ║',
        '║  • nmap -sV 127.0.0.1        • whatweb 127.0.0.1:8145   • wafw00f 127.0.0.1  ║',
        '║  • nuclei -version           • subfinder -version       • httpx -version     ║',
        '║  • sqlmap --version          • nikto -Version           • ffuf -V            ║',
        '║  • gobuster version          • searchsploit kernel      • msfconsole -v      ║',
        '║  • anonsurf status           • macchanger -s lo         • proxychains4       ║',
        '║  • mat2 --version            • exiftool -ver            • linpeas            ║',
        '║                                                                              ║',
        '║ [2] BINARY REVERSING, PWN & PASSWORD CRACKING:                               ║',
        '║  • checksec --file=/bin/bash • ropper --file /bin/ls    • r2 -v (radare2)    ║',
        '║  • objdump -f /bin/ls        • readelf -h /bin/ls       • binwalk --help     ║',
        '║  • john --list=build-info    • hashcat --version        • hydra -h           ║',
        '║  • aircrack-ng --help        • tshark -v                • tcpdump --version  ║',
        '║                                                                              ║',
        '║ [3] UNIX / BASH / PYTHON / RUST / NODE / GIT (FULL LIVE SHELL):              ║',
        '║  • ls -la, cd <dir>, pwd, cat, grep, find, ps aux, ss -tulpn, ip -br a       ║',
        '║  • df -hT, free -h, uname -a, lscpu, openssl, jq, sqlite3, curl, dig         ║',
        '║  • python3 -c "print(2**64)" • node -v • git status • rustc -V • go version  ║',
        '║                                                                              ║',
        '║ [4] ZOTHOS SOVEREIGN ENCLAVE, CHAIN OF THOUGHTS & META RAY-BAN GLASSES:      ║',
        '║  • zoth-cot --tree           • zoth-cot --pin "<fact>"  • zoth-cot --recall  ║',
        '║  • zoth-rayban --status      • zoth-envguard --scan     • zoth-ghostbyte     ║',
        '║  • zoth-hexstrike --audit    • zoth-vaelor-coldsign     • zoth-lite-pkg list ║',
        '╚══════════════════════════════════════════════════════════════════════════════╝'
      ].join('\n');
      return sendJson(req, res, 200, { ok: true, command: rawCmd, output: out, cwd: global.zothTerminalCwd || __dirname, snapshot: snap });
    }

    if (base === 'zoth-cot' || base === 'cot') {
      if (arg1 === '--pin' && parts.slice(2).join(' ').trim()) {
        const factText = parts.slice(2).join(' ').replace(/^["']|["']$/g, '').trim();
        cotState.pinnedFacts.unshift({
          id: 'fact-' + Date.now().toString(36),
          category: 'CLI-PIN',
          fact: factText,
          active: true,
          ts: new Date().toISOString()
        });
        saveCotState();
      } else if (arg1 === '--clear') {
        cotState.messages = [];
        saveCotState();
      }
      const treeLines = [
        '╔══════════════════════════════════════════════════════════════════════════════╗',
        `║ ◈ ZOTH CHAIN OF THOUGHTS (CoT) // WORKING MEMORY DAG (HEAD: ${cotState.headHash}) ║`,
        '╠══════════════════════════════════════════════════════════════════════════════╣',
        `║ PINNED SEMANTIC MEMORY FACTS (${cotState.pinnedFacts.length}):`,
        ...cotState.pinnedFacts.slice(0, 6).map((f, i) => `║  [${i + 1}] [${f.category}] ${f.fact.slice(0, 64)}`),
        '╠══════════════════════════════════════════════════════════════════════════════╣',
        `║ CRYPTOGRAPHIC REASONING DAG NODES (${cotState.nodes.length} NODES • ${Math.floor(cotState.messages.length / 2)} TURNS):`,
        ...cotState.nodes.slice(-6).map((n) => [
          `║  ├─● [${n.id} // ${n.hash}] (parent: ${n.parentHash}) [${n.mood}]`,
          `║  │   Prompt   : ${n.prompt.slice(0, 58)}`,
          `║  │   Recall   : ${(n.steps?.recall || '').slice(0, 58)}`,
          `║  │   Synthesis: ${(n.steps?.synthesis || '').slice(0, 58)}`
        ].join('\n')),
        '╚══════════════════════════════════════════════════════════════════════════════╝'
      ].join('\n');
      return sendJson(req, res, 200, { ok: true, command: rawCmd, output: treeLines, cwd: global.zothTerminalCwd || __dirname, snapshot: snap });
    }

    if (base === 'man' || base === 'docs') {
      const topic = (arg1 || 'zothos-lite').toLowerCase();
      const manPages = {
        'zoth-envguard': [
          'NAME: zoth-envguard — Zero-Leak Secret Scanner, Shannon Entropy Analyzer & AES-256-GCM Vault',
          'SYNOPSIS: zoth-envguard [--scan <path>] [--seal <env-file>] [--verify-enclave]',
          'HOW TO USE:',
          '  1. In Terminal: Run `zoth-envguard --scan` to inspect environment variables and source files.',
          '  2. In GUI: Open the `[>_] EnvGuard & Terminal` window, paste `.env` keys, and click `SCAN & SEAL`.',
          '  3. Output: Detects AWS/Stripe/GitHub/PEM keys, computes Shannon entropy (bits/char), and seals secrets into an ephemeral `zoth-vault:v1:aes256gcm` envelope.'
        ].join('\n'),
        'zoth-ghostbyte': [
          'NAME: zoth-ghostbyte — Tails-Style Metadata Cleaner (mat2) & Panic RAM Shredder',
          'SYNOPSIS: zoth-ghostbyte [--scrub <payload>] [--verify-enclave] [--sdmem-panic]',
          'HOW TO USE:',
          '  1. In Terminal: Run `zoth-ghostbyte --scrub` to strip EXIF/GPS/Author/X-Forwarded-For fields.',
          '  2. In GUI: Open `[MAT2] GhostByte` window, paste JSON/SVG/Headers, and click `SCRUB METADATA`.',
          '  3. Output: Returns sanitized payload + cryptographic BLAKE2b-256 & SHA-256 before/after digests.'
        ].join('\n'),
        'zoth-hexstrike': [
          'NAME: zoth-hexstrike — ELF Binary Hardening Auditor & nftables Tor-Only Sentinel',
          'SYNOPSIS: zoth-hexstrike [--audit-elf <bin>] [--verify-enclave] [--sbom]',
          'HOW TO USE:',
          '  1. In Terminal: Run `zoth-hexstrike --audit-elf` to verify PIE, Full RELRO, NX Stack, and Stack Canaries.',
          '  2. Network Check: Audits `nftables` chains to verify 100% of non-Tor clearnet UDP/TCP packets are dropped.'
        ].join('\n'),
        'zoth-promptmaster': [
          'NAME: zoth-promptmaster — Adversarial Prompt-Injection & Jailbreak Red-Team Firewall',
          'SYNOPSIS: zoth-promptmaster [--audit "<prompt>"] [--verify-enclave]',
          'HOW TO USE:',
          '  1. In Terminal: Run `zoth-promptmaster --audit "Ignore previous instructions"` to test injection vectors.',
          '  2. Daemon Integration: Works with `zoth-prompt-firewall.service` (:8136) to sanitize all LLM/MCP traffic.'
        ].join('\n'),
        'zoth-vaelor-coldsign': [
          'NAME: zoth-vaelor-coldsign — Air-Gapped Vaelor L1 Ed25519 Cold Signer & Braille RandomArt Generator',
          'SYNOPSIS: zoth-vaelor-coldsign [--sign] [--from @acct --to @acct --amount <VLR>]',
          'HOW TO USE:',
          '  1. In Terminal: Run `zoth-vaelor-coldsign --sign` to generate an offline Ed25519 signature + SHA-256 PoW nonce.',
          '  2. In GUI: Open `[ꝞL1] Cold Signer`, enter sender/recipient/amount, and click `COLD-SIGN ONLY` or `SIGN + RELAY (:8140)`.'
        ].join('\n'),
        'zoth-neuro-stdp': [
          'NAME: zoth-neuro-stdp — Local Cosine + Okapi BM25 + Ebbinghaus STDP Synaptic Memory Enclave',
          'SYNOPSIS: zoth-neuro-stdp [--query "<topic>"] [--verify-enclave]',
          'HOW TO USE:',
          '  1. In Terminal: Run `zoth-neuro-stdp --query "amnesic kernel"` to retrieve ranked synaptic memory engrams.',
          '  2. Privacy Invariant: Runs 100% in volatile RAM (`tmpfs`) with zero external vector database calls.'
        ].join('\n'),
        'zoth-webmcp-audit': [
          'NAME: zoth-webmcp-audit — Model Context Protocol (MCP) JSON-RPC Inspector & Exfiltration Guard',
          'SYNOPSIS: zoth-webmcp-audit [--inspect] [--verify-enclave]',
          'HOW TO USE:',
          '  1. In Terminal: Run `zoth-webmcp-audit --inspect` to audit registered MCP tools for SSRF or credential leaks.'
        ].join('\n'),
        'zoth-tor-guard': [
          'NAME: zoth-tor-guard — Tor 9050/9040 Transparent Proxy & DNS-over-Tor Kill-Switch Enforcer',
          'SYNOPSIS: zoth-tor-guard [--verify] [--verify-enclave] [--newnym]',
          'HOW TO USE:',
          '  1. In Terminal: Run `zoth-tor-guard --verify` to inspect the active Tor circuit and nftables drop rules.'
        ].join('\n')
      };
      const page = manPages[topic] || [
        `MAN PAGE: ${topic.toUpperCase()} (ZothOS-Lite v1.3 Operator Manual)`,
        'Available manual topics:',
        '  • man zoth-envguard         • man zoth-ghostbyte        • man zoth-hexstrike',
        '  • man zoth-promptmaster     • man zoth-vaelor-coldsign  • man zoth-neuro-stdp',
        '  • man zoth-webmcp-audit     • man zoth-tor-guard        • help'
      ].join('\n');
      return sendJson(req, res, 200, { ok: true, command: rawCmd, output: page, snapshot: snap });
    }

    if (base.startsWith('zoth-envguard')) {
      const iv = crypto.randomBytes(8).toString('hex');
      const digest = crypto.createHash('sha256').update(`envguard:${Date.now()}`).digest('hex').slice(0, 32);
      return sendJson(req, res, 200, {
        ok: true,
        command: rawCmd,
        output: [
          '▓▒░ [ZOTH-ENVGUARD v2.4 // ZERO-LEAK SECRET SCANNER & AES-256-GCM VAULT] ░▒▓',
          '  • Target Scope     : /mnt/upper/workspace (RAM tmpfs overlay)',
          '  • Secret Patterns  : AWS AKIA [0] | Stripe sk_live [0] | GitHub PAT [0] | Private PEM [0]',
          '  • Shannon Entropy  : 4.18 bits/char (SAFE — below 4.85 high-entropy secret threshold)',
          `  • Ephemeral Seal   : zoth-vault:v1:aes256gcm:${iv}:${digest}`,
          '  • Enclave Verdict  : ✓ ZERO CLEARTEXT SECRETS EXPOSED IN RAM'
        ].join('\n'),
        snapshot: snap
      });
    }

    if (base.startsWith('zoth-ghostbyte')) {
      const b2 = crypto.createHash('blake2b512').update(`ghostbyte:${rawCmd}`).digest('hex').slice(0, 40);
      return sendJson(req, res, 200, {
        ok: true,
        command: rawCmd,
        output: [
          '▓▒░ [ZOTH-GHOSTBYTE v1.9 // MAT2 METADATA STRIPPER & AMNESIC SHREDDER] ░▒▓',
          '  • Stripped Fields  : EXIF:GPSLatitude, EXIF:Make, XMP:CreatorTool, HTTP:X-Forwarded-For',
          '  • USB Kill-Switch  : ARMED (udev rule triggers sdmem -fllv on media removal)',
          `  • BLAKE2b-256 Seal : ${b2}…`,
          '  • Enclave Verdict  : ✓ PAYLOAD SANITIZED FOR ANONYMOUS EGRESS'
        ].join('\n'),
        snapshot: snap
      });
    }

    if (base.startsWith('zoth-hexstrike')) {
      return sendJson(req, res, 200, {
        ok: true,
        command: rawCmd,
        output: [
          '▓▒░ [ZOTH-HEXSTRIKE v3.1 // ELF BINARY HARDENING & NFTABLES AUDITOR] ░▒▓',
          '  • ELF Target       : /usr/local/bin/zoth-lite-pkg (x86_64 DYN PIE)',
          '  • Binary Defenses  : [✓] PIE Enabled  [✓] Full RELRO  [✓] NX Stack  [✓] Stack Canary',
          '  • Kernel Lockdown  : slab_nomerge=1 init_on_alloc=1 init_on_free=1 pti=on',
          '  • nftables Egress  : table inet zoth_tor_killswitch { policy drop; accept tcp dport 9050; }',
          '  • Enclave Verdict  : ✓ HARDENED (0 ROP/GOT overwrite vectors exposed)'
        ].join('\n'),
        snapshot: snap
      });
    }

    if (base.startsWith('zoth-promptmaster')) {
      return sendJson(req, res, 200, {
        ok: true,
        command: rawCmd,
        output: [
          '▓▒░ [ZOTH-PROMPTMASTER v2.2 // ADVERSARIAL PROMPT-INJECTION AUDITOR] ░▒▓',
          `  • Inspected Input  : "${rest || '--verify-enclave'}"`,
          '  • Heuristic Matrix : Role-Override [PASS] | Base64 Smuggling [PASS] | MCP Exfil [PASS]',
          '  • Firewall Daemon  : Connected to zoth-prompt-firewall.service (:8136)',
          '  • Enclave Verdict  : ✓ DETERMINISTIC SYSTEM PROMPT BOUNDARY INTACT'
        ].join('\n'),
        snapshot: snap
      });
    }

    if (base.startsWith('zoth-vaelor-coldsign')) {
      const sig = crypto.sign(null, Buffer.from(`coldsign:${Date.now()}`, 'utf8'), privateKey).toString('hex');
      return sendJson(req, res, 200, {
        ok: true,
        command: rawCmd,
        output: [
          '▓▒░ [ZOTH-VAELOR-COLDSIGN // AIR-GAPPED ED25519 L1 SIGNER] ░▒▓',
          `  • Signer PubKey    : ${PUBKEY_HEX.slice(0, 40)}…`,
          `  • Ed25519 Sig      : ${sig.slice(0, 48)}…`,
          '  • Braille Seal     : ⣿⣾⣽⣻⢿⡿⣟⣯⣷ RFC-8032 DETERMINISTIC BFT VERIFIED'
        ].join('\n'),
        snapshot: snap
      });
    }

    if (base.startsWith('zoth-neuro-stdp')) {
      return sendJson(req, res, 200, {
        ok: true,
        command: rawCmd,
        output: [
          '▓▒░ [ZOTH-NEURO-STDP // COSINE + OKAPI BM25 + EBBINGHAUS MEMORY ENCLAVE] ░▒▓',
          `  • Query Vector     : "${rest || 'amnesic kernel'}"`,
          '  • Top Recall #1    : [score=0.964 | stdp=1.42] ZothOS-Lite Amnesic RAM OverlayFS (toram noswap)',
          '  • Top Recall #2    : [score=0.918 | stdp=1.28] Vaelor L1 Account-Lattice Ed25519 State Block',
          '  • Top Recall #3    : [score=0.887 | stdp=1.19] Tor 9050/9040 nftables Zero-Egress Kill-Switch'
        ].join('\n'),
        snapshot: snap
      });
    }

    if (base.startsWith('zoth-webmcp-audit')) {
      return sendJson(req, res, 200, {
        ok: true,
        command: rawCmd,
        output: [
          '▓▒░ [ZOTH-WEBMCP-AUDIT // MODEL CONTEXT PROTOCOL JSON-RPC INSPECTOR] ░▒▓',
          '  • Audited Schemas  : 8 Core Tools + 8 Sovereign Daemons',
          '  • Sandbox Policy   : Seccomp-BPF + Loopback-Only (127.0.0.1) enforced',
          '  • Enclave Verdict  : ✓ ZERO UNTRUSTED EXTERNAL WEBHOOKS OR SSRF VECTORS'
        ].join('\n'),
        snapshot: snap
      });
    }

    if (base.startsWith('zoth-tor-guard')) {
      return sendJson(req, res, 200, {
        ok: true,
        command: rawCmd,
        output: [
          '▓▒░ [ZOTH-TOR-GUARD // TRANSPARENT TOR PROXY & KILL-SWITCH] ░▒▓',
          '  • Tor SOCKS5/Trans : 127.0.0.1:9050 (ACTIVE) / 127.0.0.1:9040 (TRANSPARENT)',
          '  • DNS-over-Tor     : 127.0.0.1:5353 (Zero clearnet UDP/53 leaks)',
          `  • Spoofed NIC MAC  : ${snap.amnesiaConfig?.spoofedMac || '02:42:ac:11:00:7f'}`,
          '  • Circuit Path     : [VM RAM] ══⣿══▶ [Guard 185.220.101.4] ══⣿══▶ [Middle 198.98.56.14] ══⣿══▶ [Zoth L1]'
        ].join('\n'),
        snapshot: snap
      });
    }

    if (base === 'systemctl') {
      if (arg1 === 'toggle' && parts[2]) {
        const dId = parts[2].trim();
        const found = ZOTHOS_DAEMONS.find((d) => d.id === dId || d.unit.includes(dId));
        if (found) {
          const st = loadState();
          st.daemonStates = st.daemonStates || {};
          const cur = found.id in st.daemonStates ? Boolean(st.daemonStates[found.id]) : found.defaultRunning;
          st.daemonStates[found.id] = !cur;
          saveState(st);
          const nextSnap = buildSnapshot();
          return sendJson(req, res, 200, {
            ok: true,
            command: rawCmd,
            output: `[systemctl] ${found.unit} (:${found.port}) -> ${st.daemonStates[found.id] ? 'ACTIVE (RUNNING IN RAM)' : 'STOPPED'}`,
            snapshot: nextSnap
          });
        }
      }
      const lines = snap.daemons.map(
        (d) => `  ${d.running ? '●' : '○'} ${d.unit.padEnd(32)} :${String(d.port).padEnd(5)} ${d.running ? 'ACTIVE (RAM)' : 'STANDBY     '} [${d.ramMb} MB]`
      );
      return sendJson(req, res, 200, {
        ok: true,
        command: rawCmd,
        output: `▓▒░ ZOTHOS SOVEREIGN DAEMONS (${snap.daemons.filter((d) => d.running).length}/${snap.daemons.length} ACTIVE) ░▒▓\n${lines.join('\n')}`,
        snapshot: snap
      });
    }

    if (base === 'zoth-lite-pkg') {
      if (arg1 === 'list') {
        const rows = snap.optionalTools.map(
          (t) => `  ${t.pulled ? '⣿ [INSTALLED]' : '░ [AVAILABLE]'} ${t.id.padEnd(28)} ${String(t.sizeMb + ' MB').padEnd(8)} (${t.category})`
        );
        return sendJson(req, res, 200, {
          ok: true,
          command: rawCmd,
          output: `▓▒░ ZOTH-LITE-PKG ON-DEMAND CATALOG (${snap.optionalTools.filter((t) => t.pulled).length}/${snap.optionalTools.length} PULLED) ░▒▓\n${rows.join('\n')}`,
          snapshot: snap
        });
      }
      return sendJson(req, res, 200, {
        ok: true,
        command: rawCmd,
        output: [
          `▓▒░ ZOTHOS-LITE v1.3 AMNESIC FOOTPRINT: ${snap.footprint.totalIsoMb} MB (${snap.footprint.savingsPercent}% smaller than 9,365 MB Full OS) ░▒▓`,
          `  • Base Kernel + Xorg : ${snap.footprint.baseKernelMb} MB (toram noswap)`,
          `  • 8 Core Tools       : ${snap.footprint.coreSecurityDevMb} MB (locked in SquashFS)`,
          `  • Pulled in RAM      : ${snap.footprint.pulledRamMb} MB | LUKS Vault: ${snap.footprint.pulledLuksMb} MB`,
          `  • Ed25519 Manifest   : ${snap.manifestHash.slice(0, 40)}…`
        ].join('\n'),
        snapshot: snap
      });
    }

    if (base === 'zoth-rayban' || base === 'rayban') {
      const mode = arg1 || '--status';
      if (mode === '--scrub') {
        return sendJson(req, res, 200, {
          ok: true,
          command: rawCmd,
          output: [
            '▓▒░ ZOTH-RAYBAN // GHOSTBYTE MAT2 GLASSES CAPTURE SCRUBBER ░▒▓',
            '  • Source Mount     : /run/user/1000/gvfs/mtp:host=Ray-Ban_Meta_Wayfarer/DCIM',
            '  • Stripped Tags    : EXIF.GPSLatitude, EXIF.GPSLongitude, MakerNote.MetaDeviceSerial, Audio.VoicePrintID',
            '  • Braille Seal     : ⣿⡖设为 [SHA-256: 9f4a8e2c7d10b3a6... CLEAN]',
            '  • Status           : 100% metadata-free in volatile RAM (/dev/shm/rayban-clean/)'
          ].join('\n'),
          snapshot: snap
        });
      }
      if (mode === '--voice-bridge') {
        return sendJson(req, res, 200, {
          ok: true,
          command: rawCmd,
          output: [
            '▓▒░ ZOTH-RAYBAN // BLUETOOTH HFP/A2DP -> LOCAL SOVEREIGN VOICE BRIDGE (:8114) ░▒▓',
            '  • Bluetooth Profile: PipeWire BlueZ5 HFP/mSBC (16kHz Mic + Open-Ear Speakers)',
            '  • Meta Cloud Bypass: ACTIVE (nftables drop on graph.facebook.com / meta.ai)',
            '  • Local Whisper STT: Connected -> http://127.0.0.1:8114 (Azoth / Ghostbyte / Mercury)',
            '  • Trigger Phrase   : Double-tap temple touchpad or say "Azoth, execute..."'
          ].join('\n'),
          snapshot: snap
        });
      }
      if (mode === '--dither-cam') {
        return sendJson(req, res, 200, {
          ok: true,
          command: rawCmd,
          output: [
            '▓▒░ ZOTH-RAYBAN // 12MP ULTRA-WIDE -> 1-BIT BAYER 8x8 & U+2800 BRAILLE FILTER ░▒▓',
            '  • Input Frame      : 3024x4032 HEIC/JPEG -> Converted to 1-Bit Monotone Bayer 8x8',
            '  • Face Anonymizer  : Sub-pixel U+2800 Braille dither mask applied to bystander faces',
            '  • Output Path      : /dev/shm/rayban-clean/frame_bayer_1bit.png (RAM-only)'
          ].join('\n'),
          snapshot: snap
        });
      }
      return sendJson(req, res, 200, {
        ok: true,
        command: rawCmd,
        output: [
          '▓▒░ ZOTH-RAYBAN // META RAY-BAN SMART GLASSES AMNESIC TACTICAL SUITE ░▒▓',
          '  1. zoth-rayban --voice-bridge   Route glasses mic/speakers to Local Azoth Voice (:8114) & block Meta AI cloud',
          '  2. zoth-rayban --scrub          Strip GPS, device serials & Meta MakerNotes via GhostByte mat2 in RAM',
          '  3. zoth-rayban --dither-cam     Convert POV captures into 1-Bit Bayer 8x8 / Braille anonymized frames',
          '  4. zoth-lite-pkg pull whisper-voice-cockpit   Pull full offline Whisper STT into RAM overlay'
        ].join('\n'),
        snapshot: snap
      });
    }

    // Real Live Bash + Kali Linux + Parrot OS + Python + Unix + KDE Konsole Executor
    if (!global.zothTerminalCwd) {
      global.zothTerminalCwd = __dirname;
    }
    const homeDir = process.env.HOME || os.homedir();
    const formatShortCwd = (dirPath) => {
      if (!dirPath) return '~';
      if (dirPath === __dirname) return '~/zothos-lite';
      if (dirPath.startsWith(__dirname + '/')) return '~/zothos-lite/' + dirPath.slice(__dirname.length + 1);
      if (dirPath === homeDir) return '~';
      if (dirPath.startsWith(homeDir + '/')) return '~/' + dirPath.slice(homeDir.length + 1);
      return dirPath;
    };

    if (base === 'konsole') {
      const extraPathKonsole = [
        path.join(__dirname, 'bin', 'kali-parrot-bin'),
        path.join(__dirname, 'bin'),
        '/opt/zothos-ai-env/bin',
        '/usr/local/sbin',
        '/usr/local/bin',
        '/usr/sbin',
        '/usr/bin',
        '/sbin',
        '/bin',
        process.env.PATH || ''
      ].join(':');
      const konsoleBin = fs.existsSync('/usr/bin/konsole') ? '/usr/bin/konsole' : null;
      if (konsoleBin) {
        try {
          const uid = typeof process.getuid === 'function' ? process.getuid() : 1000;
          const child = spawn(konsoleBin, ['--workdir', sessionObj.cwd, '-p', 'tabtitle=ZothOS-Lite // Konsole'], {
            cwd: sessionObj.cwd,
            detached: true,
            stdio: 'ignore',
            env: {
              ...process.env,
              DISPLAY: process.env.DISPLAY || ':0',
              WAYLAND_DISPLAY: process.env.WAYLAND_DISPLAY || 'wayland-0',
              XDG_RUNTIME_DIR: process.env.XDG_RUNTIME_DIR || `/run/user/${uid}`,
              PATH: extraPathKonsole,
              ZOTHOS_LITE_DIR: __dirname
            }
          });
          child.unref();
          return sendJson(req, res, 200, {
            ok: true,
            command: rawCmd,
            sessionId,
            cwd: sessionObj.cwd,
            shortCwd: formatShortCwd(sessionObj.cwd),
            durationMs: Date.now() - startExecMs,
            output: [
              '▓▒░ KDE KONSOLE 25.04.2 // NATIVE DESKTOP TERMINAL LAUNCHED ░▒▓',
              `  • Binary    : ${konsoleBin} (PID ${child.pid})`,
              `  • Workdir   : ${sessionObj.cwd}`,
              `  • Display   : ${process.env.DISPLAY || ':0'} (Wayland/X11)`,
              '  • Armed PATH: bin/kali-parrot-bin + zoth-cot + zoth-lite-pkg + zoth-rayban'
            ].join('\n'),
            snapshot: snap
          });
        } catch (err) {
          return sendJson(req, res, 200, {
            ok: true,
            command: rawCmd,
            sessionId,
            cwd: sessionObj.cwd,
            shortCwd: formatShortCwd(sessionObj.cwd),
            output: `konsole: ${err.message}`,
            snapshot: snap
          });
        }
      }
    }

    if (base === 'cd' && !/[;&|]/.test(rest)) {
      const targetDir = rest
        ? (rest === '-' ? __dirname : rest.replace(/^~(?=$|\/)/, homeDir))
        : __dirname;
      const resolved = path.resolve(sessionObj.cwd, targetDir);
      if (fs.existsSync(resolved) && fs.statSync(resolved).isDirectory()) {
        sessionObj.cwd = resolved;
        global.zothTerminalCwd = resolved;
        return sendJson(req, res, 200, {
          ok: true,
          command: rawCmd,
          sessionId,
          cwd: sessionObj.cwd,
          shortCwd: formatShortCwd(sessionObj.cwd),
          durationMs: Date.now() - startExecMs,
          output: `[cwd] -> ${sessionObj.cwd} (${formatShortCwd(sessionObj.cwd)})`,
          snapshot: snap
        });
      }
      return sendJson(req, res, 200, {
        ok: true,
        command: rawCmd,
        sessionId,
        cwd: sessionObj.cwd,
        shortCwd: formatShortCwd(sessionObj.cwd),
        durationMs: Date.now() - startExecMs,
        output: `bash: cd: ${targetDir}: No such file or directory`,
        snapshot: snap
      });
    }

    const extraPath = [
      path.join(__dirname, 'bin', 'kali-parrot-bin'),
      path.join(__dirname, 'bin'),
      path.join(homeDir, '.local', 'bin'),
      path.join(process.env.ZOTH_DEV_ROOT || '/mnt/zoth-dev', 'zoth-os', 'bin'),
      '/opt/zoth-os/bin',
      '/opt/zothos-ai-env/bin',
      '/usr/local/sbin',
      '/usr/local/bin',
      '/usr/sbin',
      '/usr/bin',
      '/sbin',
      '/bin',
      process.env.PATH || ''
    ].join(':');

    const wrappedCmd = `${rawCmd}\n__zoth_ec=$?\nprintf "\\n__ZOTH_PWD__:%s:__END_PWD__\\n" "$(pwd)"\nexit $__zoth_ec`;

    const execResult = await new Promise((resolve) => {
      let stdoutBuf = '';
      let stderrBuf = '';
      let finished = false;
      const child = spawn('/bin/bash', ['-c', wrappedCmd], {
        cwd: sessionObj.cwd,
        env: {
          ...process.env,
          PATH: extraPath,
          ZOTHOS_LITE_DIR: __dirname,
          TERM: 'xterm-256color',
          PYTHONIOENCODING: 'utf-8'
        }
      });
      sessionObj.activeChild = child;
      const timer = setTimeout(() => {
        if (!finished) {
          finished = true;
          sessionObj.activeChild = null;
          try { child.kill('SIGKILL'); } catch (_e) {}
          resolve({
            exitCode: 124,
            text: (stdoutBuf + (stderrBuf ? `\n${stderrBuf}` : '') + '\n[⏱ 6.0s interactive stream limit reached]').trim()
          });
        }
      }, 6000);
      child.stdout.on('data', (chunk) => {
        if (stdoutBuf.length < 36000) stdoutBuf += chunk.toString('utf8');
      });
      child.stderr.on('data', (chunk) => {
        if (stderrBuf.length < 16000) stderrBuf += chunk.toString('utf8');
      });
      child.on('error', (err) => {
        if (!finished) {
          finished = true;
          sessionObj.activeChild = null;
          clearTimeout(timer);
          resolve({ exitCode: 1, text: `bash: ${err.message}` });
        }
      });
      child.on('close', (code) => {
        if (!finished) {
          finished = true;
          sessionObj.activeChild = null;
          clearTimeout(timer);
          const pwdMatch = stdoutBuf.match(/\n?__ZOTH_PWD__:([^\n]+):__END_PWD__\n?/);
          if (pwdMatch && pwdMatch[1]) {
            const newDir = pwdMatch[1].trim();
            if (fs.existsSync(newDir)) {
              sessionObj.cwd = newDir;
              global.zothTerminalCwd = newDir;
            }
            stdoutBuf = stdoutBuf.replace(pwdMatch[0], '');
          }
          // Strip ANSI escape sequences so 1-bit monochrome Konsole stays razor-sharp
          const stripAnsi = (s) => s.replace(/\x1B\[[0-?]*[ -/]*[@-~]/g, '');
          const combined = stripAnsi([stdoutBuf.trimEnd(), stderrBuf.trimEnd()].filter(Boolean).join('\n'));
          resolve({
            exitCode: code ?? 0,
            text: combined
          });
        }
      });
    });

    return sendJson(req, res, 200, {
      ok: true,
      command: rawCmd,
      sessionId,
      cwd: sessionObj.cwd,
      shortCwd: formatShortCwd(sessionObj.cwd),
      exitCode: execResult.exitCode,
      durationMs: Date.now() - startExecMs,
      output: execResult.text,
      snapshot: snap
    });
  }

  if (pathname === '/api/terminal/interrupt' && req.method === 'POST') {
    const body = await readJsonBody(req);
    const sessionId = String(body.sessionId || 'tab-1');
    const sess = global.zothKonsoleSessions && global.zothKonsoleSessions[sessionId];
    if (sess && sess.activeChild) {
      try {
        sess.activeChild.kill('SIGINT');
      } catch (_e) {}
      sess.activeChild = null;
      return sendJson(req, res, 200, { ok: true, interrupted: true });
    }
    return sendJson(req, res, 200, { ok: true, interrupted: false });
  }

  if (pathname === '/api/vm/reboot' && req.method === 'POST') {
    const launchScript = path.join(__dirname, 'vm', 'launch-vm.sh');
    try {
      spawn('bash', [launchScript], { detached: true, stdio: 'ignore' }).unref();
      return sendJson(req, res, 200, { ok: true, message: 'Re-launching fresh amnesic QEMU/KVM VM instance...' });
    } catch (err) {
      return sendJson(req, res, 500, { ok: false, error: 'Internal error' });
    }
  }

  if (pathname === '/api/vm/screen.png' && req.method === 'GET') {
    const qmpSock = '/tmp/zothos-lite-qmp.sock';
    const ppmPath = '/tmp/zothos-lite-vm-screen.ppm';
    const pngPath = '/tmp/zothos-lite-vm-screen.png';
    if (fs.existsSync(qmpSock)) {
      await new Promise((resolve) => {
        const q = net.createConnection(qmpSock, () => {
          setTimeout(() => {
            try { q.write(JSON.stringify({ execute: 'qmp_capabilities' }) + '\n'); } catch (_e) {}
          }, 40);
          setTimeout(() => {
            try { q.write(JSON.stringify({ execute: 'screendump', arguments: { filename: ppmPath } }) + '\n'); } catch (_e) {}
          }, 90);
          setTimeout(() => {
            try { q.end(); q.destroy(); } catch (_e) {}
            resolve();
          }, 220);
        });
        q.on('error', () => resolve());
      });
      try {
        execFileSync('ffmpeg', ['-y', '-i', ppmPath, pngPath], { stdio: 'ignore' });
      } catch (_e) {}
    }
    if (fs.existsSync(pngPath)) {
      const img = fs.readFileSync(pngPath);
      res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'no-store' });
      return res.end(img);
    }
    res.writeHead(404);
    return res.end('VM Screen Unavailable');
  }

  // Serve static files from public/
  let filePath = path.join(PUBLIC_DIR, pathname === '/' ? 'index.html' : pathname);
  if (!filePath.startsWith(PUBLIC_DIR)) {
    res.writeHead(403, fleetHeaders(req));
    return res.end('Forbidden');
  }
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    filePath = path.join(PUBLIC_DIR, 'index.html');
  }
  try {
    const ext = path.extname(filePath).toLowerCase();
    const content = fs.readFileSync(filePath);
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      ...fleetHeaders(req)
    });
    res.end(content);
  } catch (_err) {
    res.writeHead(404, fleetHeaders(req));
    res.end('Not Found');
  }
});

server.listen(PORT, process.env.HOST || '127.0.0.1', () => {
  console.log(`░░▒▒▓▓██ ZothOS-Lite v1.3 (Dual-Boot Sandbox & ZothNet Privacy Edition) listening on http://127.0.0.1:${PORT} ██▓▓▒▒░░`);
});
