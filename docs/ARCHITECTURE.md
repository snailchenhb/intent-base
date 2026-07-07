# Architecture

intent-base separates **identity definition** (Persona), **session isolation** (Profile), **orchestration** (Profile Service), and **execution** (patched Chromium).

## Component diagram

```mermaid
flowchart TB
  subgraph clients [Clients]
    Desktop[Desktop App]
    SDK[Node / Python SDK]
    CLI[detection-runner CLI]
  end

  subgraph service [Profile Service :17390]
    API[REST API]
    DB[(SQLite)]
    FS[Profile filesystem]
    PM[Browser process manager]
  end

  subgraph browser [Patched Chromium]
    CDP[CDP / DevTools]
    Mojo[Mojo Persona channel]
    Blink[Blink renderer]
  end

  Desktop --> API
  SDK --> API
  CLI --> API
  API --> DB
  API --> FS
  API --> PM
  PM -->|spawn + persona.json| browser
  SDK -->|connect| CDP
  Mojo --> Blink
```

## Data model

| Entity | Storage | Purpose |
|--------|---------|---------|
| **Persona** | `profiles/<id>/persona.json` | Fingerprint contract (UA, locale, screen, noise seeds, WebGL, WebRTC) |
| **Profile** | SQLite + `user_data/` | Named session: metadata, runtime state, isolated browser data |
| **Template** | `runtime/templates/*.json` + built-ins | Reusable persona (+ optional proxy) without user_data |
| **Bundle** | JSON export/import | Multi-profile portable snapshot |
| **Report** | `profiles/<id>/reports/<run>/` | Detection `summary.json`, `report.json`, screenshots |

## Persona pipeline

1. User or template provides a **seed**.
2. `PersonaGenerator` derives a deterministic `PersonaV1` (see `persona/distributions.rs`).
3. Service writes `persona.json` and stores a hash snapshot in SQLite.
4. On launch, Chromium reads `--intent-base-persona-path` and applies overrides via Mojo.

Same seed → same persona bytes. Proxy geo hints can steer timezone/language at generation time.

## Profile lifecycle

```text
create → stopped → starting → running → stopping → stopped
                      ↓ fail
                    failed
```

- **Create**: FS dirs + persona + DB record + runtime row
- **Launch**: spawn Chromium, wait for DevToolsActivePort, expose CDP URL
- **Stop**: CDP graceful close or process kill
- **Delete**: blocked while running; removes FS + DB

## Security boundaries

| Layer | Notes |
|-------|-------|
| Local-only API | Default bind `127.0.0.1:17390` |
| Secrets | Proxy passwords via Windows DPAPI |
| Export | Passwords and user_data excluded by default |
| SBOM | CycloneDX (Node/Rust) + SPDX aggregate on Release |

## Related docs

- [API.md](API.md) — REST endpoints
- [GETTING_STARTED.en.md](GETTING_STARTED.en.md) — setup
- [persona.schema.v1.json](../schemas/persona.schema.v1.json)
