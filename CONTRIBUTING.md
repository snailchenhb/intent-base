# Contributing to intent-base

Thank you for your interest in contributing!

## Development setup

1. Clone the repository and follow [docs/GETTING_STARTED.md](docs/GETTING_STARTED.md).
2. Download patched Chromium from [GitHub Releases](https://github.com/YOUR_ORG/intent-base/releases) and extract to `runtime/bin/chromium/`.
3. Run Profile Service + desktop or SDK examples before opening a PR.

## Project layout

| Area | Path | Stack |
|------|------|-------|
| Profile Service | `services/profile-service/` | Rust, axum, sqlx |
| Desktop | `apps/desktop/` | Tauri 2, React, TypeScript |
| SDKs | `sdks/node/`, `sdks/python/` | TypeScript, Python |
| Detection | `tools/detection-runner/` | TypeScript |
| Examples | `examples/` | Playwright / Puppeteer migration scripts |

**Not in this public repo:** Chromium kernel patches; internal `validation/` (acceptance harness, bug-fix notes, artifacts) — monorepo only.

## Making changes

### Rust (Profile Service)

```powershell
cargo fmt -p profile-service
cargo clippy -p profile-service -- -D warnings
cargo test -p profile-service
```

### TypeScript (SDK / tools)

```powershell
pnpm install
pnpm --filter @intent-base/sdk build
pnpm --filter @intent-base/sdk test
pnpm --filter @intent-base/detection-runner build
```

### Validation (optional, monorepo checkout)

If you have the full monorepo with `validation/`, run detection or example scripts and attach sanitized summaries in the PR. **Do not commit** `validation/artifacts/`, `runtime/profiles/`, cookies, or real-site artifacts.

Maintainers: L2 fingerprint regression must pass before merging kernel or detection-runner changes — see [docs/CI.md](docs/CI.md).

## Pull request guidelines

1. One logical change per PR; keep diffs focused.
2. Update README / docs if behavior or defaults change.
3. Match existing code style and naming.
4. Describe **why** in the PR body; link issues when applicable.
5. **L1 CI must pass** (`pnpm ci` locally or GitHub Actions). Detection-runner / kernel changes additionally require **L2 regression** on self-hosted runner.

## Security

- Never commit `.env`, credentials, real cookies, kernel source, `validation/`, or production URLs.
- Report security issues privately to maintainers (add contact when published).

## License

By contributing, you agree that your contributions will be licensed under the MIT License.
