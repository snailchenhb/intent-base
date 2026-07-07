# Getting Started (English)

Step-by-step guide to run intent-base v1.0.0 on Windows.

See also: [ARCHITECTURE.md](./ARCHITECTURE.md) · [API.md](./API.md) · [INSTALL.md](./INSTALL.md) (end users)

---

## Architecture overview

```text
Desktop / SDK  ──HTTP──►  Profile Service (:17390)
       │                        │
       │ CDP                      │ spawn
       ▼                        ▼
            Patched Chromium (persona → Blink)
```

---

## 1. Install toolchain (developers)

| Tool | Version |
|------|---------|
| Windows | 10/11 x64 |
| Rust | stable (`rustup`) |
| Node.js | 18+ |
| pnpm | 9.x |

```powershell
rustc --version
node --version
pnpm --version
```

End users can skip this section and use the [one-click installer](./INSTALL.md).

---

## 2. Clone and build

```powershell
git clone https://github.com/YOUR_ORG/intent-base.git
cd intent-base
pnpm install
cargo build -p profile-service --release
```

---

## 3. Install patched Chromium

Download `chromium-intentbase-v1.0.0-win64.zip` from [Releases](https://github.com/YOUR_ORG/intent-base/releases).

```powershell
New-Item -ItemType Directory -Force -Path runtime\bin\chromium
Expand-Archive -Path .\Downloads\chromium-intentbase-v1.0.0-win64.zip `
  -DestinationPath runtime\bin\chromium -Force
```

Or set `INTENT_BASE_CHROMIUM_PATH` to your `chrome.exe`.

---

## 4. Start Profile Service

```powershell
$env:INTENT_BASE_DATA_DIR = "$PWD\runtime"
$env:INTENT_BASE_CHROMIUM_PATH = "$PWD\runtime\bin\chromium\chrome.exe"
.\target\release\profile-service.exe
```

Health check:

```powershell
curl http://127.0.0.1:17390/api/v1/health
```

---

## 5. Create a Profile

**HTTP**

```powershell
curl -X POST http://127.0.0.1:17390/api/v1/profiles `
  -H "Content-Type: application/json" `
  -d '{"name":"Demo","tags":["demo"]}'
```

**From template**

```powershell
curl -X POST http://127.0.0.1:17390/api/v1/profiles/from-template `
  -H "Content-Type: application/json" `
  -d '{"templateId":"win-en-gb-desktop","name":"UK Demo"}'
```

**Desktop**: run `pnpm --filter @intent-base/desktop dev` and use the UI.

---

## 6. Launch browser & connect SDK

```powershell
curl -X POST http://127.0.0.1:17390/api/v1/profiles/profile_XXX/launch
```

```ts
import { launchProfile } from "@intent-base/sdk";

const { page, close } = await launchProfile("profile_XXX");
await page.goto("https://example.com");
await close();
```

---

## 7. Run detection

```powershell
pnpm --filter @intent-base/detection-runner build
node tools/detection-runner/dist/cli.js run `
  --profile-id profile_XXX `
  --suite p1-local
```

Reports appear under `runtime/profiles/<id>/reports/` and in the Desktop **Reports** tab.

---

## 8. Release build (optional)

```powershell
.\tools\release.ps1 -Version 1.0.0 -BuildInstaller -GenerateSbom
```

Artifacts land in `dist/release/v1.0.0/` including `sbom.spdx.json`.

---

## Troubleshooting

| Symptom | Fix |
|---------|-----|
| `CHROMIUM_NOT_FOUND` | Set `INTENT_BASE_CHROMIUM_PATH` |
| CDP port locked | Stop orphan `chrome.exe`; retry launch |
| Service offline in Desktop | Start `profile-service.exe` or use installer first-run |

More: [docs/CI.md](./CI.md) · [services/profile-service/docs/errors.md](../services/profile-service/docs/errors.md)
