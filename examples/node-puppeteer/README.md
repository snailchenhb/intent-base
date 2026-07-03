# Node / Puppeteer migration example

Shows how an existing `puppeteer.launch()` script migrates to the intent-base
Puppeteer adapter (`@intent-base/sdk/puppeteer`). The adapter never launches
Chromium: it asks the local Profile Service to start the Profile's patched
Chromium and `puppeteer.connect()`s over CDP.

## Files

```text
before_plain_puppeteer.ts    migration baseline (plain Puppeteer)
after_intent_base.ts         migrated script (intent-base adapter)
login_state_check.ts         Cookie / localStorage cross-session check
package.json                 workspace package + scripts
tsconfig.json                NodeNext ESM build
```

## Setup

```powershell
# from the repo root (workspace install links @intent-base/sdk)
pnpm install
pnpm --filter @intent-base/sdk build
$env:INTENT_BASE_PROFILE_ID = "profile_123"
```

## Run

```powershell
# baseline (plain Puppeteer, no Profile)
pnpm --filter @intent-base/example-node-puppeteer run before

# migrated (requires Profile Service running + INTENT_BASE_PROFILE_ID)
pnpm --filter @intent-base/example-node-puppeteer run after

# login-state persistence check (two SDK sessions)
$env:LOGIN_CHECK_URL = "https://example.com/dashboard"
pnpm --filter @intent-base/example-node-puppeteer run login
```

The plan also references `npm --prefix examples/node-puppeteer run after`; the
pnpm filter form above is equivalent and uses the vendored toolchain.

## Migration diff

```text
puppeteer.launch(...)   -> launchProfileWithPuppeteer(profileId)
browser.newPage()       -> result.page (or result.context.newPage())
userDataDir             -> managed by the Profile Service
proxy args              -> managed by the Profile proxy config
browser.close()         -> close() (disconnects; Profile keeps running)
```

## Output

- `after_intent_base.ts` -> `../artifacts/node-puppeteer.png`
- `login_state_check.ts` -> `../../reports/login_state_node.json`

## Notes

- Profile Service must be running and the Profile id must exist.
- Never commit credentials, tokens, cookies, or the Profile `user-data-dir`.
