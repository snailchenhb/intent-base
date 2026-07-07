# intent-base

**Local browser identity platform · v1.0.0**

intent-base is a **local browser identity runtime** for AI agents and web automation. It combines reproducible **Personas** (fingerprint profiles), isolated **Profiles** (session identities), and a patched **Chromium** kernel so Playwright / Puppeteer scripts behave more consistently on real websites.

> This repository ships **platform code** (Profile Service, Desktop, SDK, detection tools). Patched Chromium **source is not included** — use [GitHub Releases](https://github.com/YOUR_ORG/intent-base/releases) for prebuilt `chrome.exe` ([docs/CHROMIUM.md](docs/CHROMIUM.md)).

---

## Core capabilities

| Capability | Description |
|------------|-------------|
| **Persona (single source of truth)** | Seed-derived UA, locale, timezone, screen, CPU/RAM, Canvas/Audio/Fonts noise, WebRTC policy — injected via Mojo into Blink |
| **Profile isolation** | Separate user-data, cookies, SQLite metadata, file locks, Windows DPAPI secrets |
| **Patched Chromium** | Kernel-level fingerprinting; distributed as Release binaries |
| **Profile Service** | Rust daemon: Profile CRUD, Chromium launch/stop, CDP, proxy checks |
| **SDK** | Node (Playwright / Puppeteer) and Python (Playwright) over HTTP + CDP |
| **Detection runner** | Local probes + external sites + plain vs intent-base reports |
| **Desktop app** | Tauri + React: profiles, proxy, logs, reports, templates, import/export |

---

## Quick start (developers)

### Requirements

- Windows 10/11 x64
- Rust stable, Node 18+, pnpm 9
- Patched Chromium from Releases (or build from your fork)

### Install & run

```powershell
git clone https://github.com/YOUR_ORG/intent-base.git
cd intent-base
pnpm install
cargo build -p profile-service --release

# Terminal 1 — Profile Service
.\target\release\profile-service.exe

# Terminal 2 — Desktop (optional)
pnpm --filter @intent-base/desktop dev
```

### SDK example

```bash
npm install @intent-base/sdk playwright
```

```ts
import { launchProfile } from "@intent-base/sdk";

const { page, close } = await launchProfile("profile_abc");
await page.goto("https://example.com");
await close();
```

See [docs/GETTING_STARTED.en.md](docs/GETTING_STARTED.en.md) and [sdks/node/README.md](sdks/node/README.md).

---

## End-user install

Download `intent-base-setup-v1.0.0-win64.exe` from Releases, or see [docs/INSTALL.md](docs/INSTALL.md).

---

## Repository layout

```text
intent-base/
  apps/desktop/              Tauri + React desktop app
  services/profile-service/  Rust Profile Service (axum + SQLite)
  crates/intent-base-types/  Shared API types
  sdks/node/                 Node SDK
  sdks/python/               Python SDK
  tools/detection-runner/    Detection CLI
  tools/installer/           Unified Windows installer (NSIS)
  schemas/                   JSON schemas (persona, bundle, template)
  docs/                      Documentation
```

---

## Documentation

| Doc | Audience |
|-----|----------|
| [GETTING_STARTED.en.md](docs/GETTING_STARTED.en.md) | Developers (English) |
| [GETTING_STARTED.md](docs/GETTING_STARTED.md) | Developers (中文) |
| [API.md](docs/API.md) | Profile Service REST reference |
| [openapi.yaml](docs/openapi.yaml) | OpenAPI 3.1 spec |
| [ARCHITECTURE.md](docs/ARCHITECTURE.md) | System design |
| [INSTALL.md](docs/INSTALL.md) | End-user install |
| [RELEASE.md](docs/RELEASE.md) | Release build & SBOM |

---

## v1.0.0 highlights

- **One-click installer** — Service + Desktop + Chromium
- **Profile import/export** — JSON bundle format
- **Report dashboard** — trends, compare, index API
- **Profile templates** — built-in + save-as-template
- **SBOM** — `sbom.spdx.json` on Release

---

## License

MIT — see LICENSE.
