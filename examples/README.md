# intent-base examples

Reference scripts that migrate ordinary automation onto intent-base Profiles.
Each example has a `before` (plain Playwright/Puppeteer) and an `after`
(intent-base SDK) plus a login-state persistence check.

```text
python-playwright/   Python Playwright -> Python SDK
node-puppeteer/      Node Puppeteer    -> Puppeteer adapter
```

## Choosing a Profile

1. Create a Profile in the desktop app (`apps/desktop`) with a persona + proxy.
2. Copy its Profile id (e.g. `profile_123`).
3. Make sure the Profile Service is running (default `http://127.0.0.1:17390`).

## Setting `INTENT_BASE_PROFILE_ID`

PowerShell:

```powershell
$env:INTENT_BASE_PROFILE_ID = "profile_123"
# optional: $env:INTENT_BASE_SERVICE_URL = "http://127.0.0.1:17390"
```

## Running the Python example

```powershell
cd python-playwright
pip install -r requirements.txt
playwright install chromium
python after_intent_base.py
```

See `python-playwright/README.md` for details.

## Running the Node / Puppeteer example

```powershell
pnpm install
pnpm --filter @intent-base/sdk build
pnpm --filter @intent-base/example-node-puppeteer run after
```

See `node-puppeteer/README.md` for details.

## Verifying login-state persistence

Each example ships a `login_state_check` that launches the Profile twice and
confirms Cookie / localStorage survive across SDK sessions. Results land in
`../reports/login_state_python.json` and `login_state_node.json` (gitignored).

## Common error codes

The SDKs surface machine-readable codes (same set across Python and Node):

```text
PROFILE_NOT_FOUND        the Profile id does not exist
PROFILE_ALREADY_RUNNING  the Profile is already running
PROXY_CHECK_FAILED       the Profile's proxy failed its connectivity check
CHROMIUM_NOT_FOUND       the patched Chromium binary is missing
CHROMIUM_LAUNCH_FAILED   Chromium failed to start
CDP_ENDPOINT_TIMEOUT     the CDP endpoint did not come up in time
CDP_CONNECT_FAILED       the SDK could not connect over CDP
SERVICE_UNAVAILABLE      the Profile Service is not reachable
```

## Secrets hygiene

Never commit account credentials, tokens, cookies, real business URLs, or a
Profile's `user-data-dir`. Use `.env.local` (gitignored) and the provided
`.env.example` templates.
