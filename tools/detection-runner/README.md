# detection-runner

Run fingerprint/detection suites against a launched Profile and produce a JSON
report, screenshots, HTML snapshots, and an optional diff against a prior run.
The runner launches the Profile through `@intent-base/sdk` (which connects to
the local Profile Service over CDP) — it never launches Chromium itself.

## Build

```bash
pnpm --filter @intent-base/sdk build
pnpm --filter @intent-base/detection-runner build
```

## Usage

From the monorepo root (recommended):

```bash
pnpm detect run --profile profile_123 --suite p1-local
```

Or from `tools/detection-runner` after build:

```bash
pnpm detect run --profile profile_123 --suite all
```

Local probe pages are served over **`http://127.0.0.1:<port>/`** (not `file://`) so
Dedicated / Shared / Service workers stay on a valid origin. Debug Chromium
builds FATAL on `file://` + `blob:` workers (`service_worker_security_utils`).

```bash
node tools/detection-runner/dist/src/index.js run --profile profile_123 --suite all
```

> **Note:** `pnpm exec intent-detect` does not work from the repo root — the
> `intent-detect` bin is declared on `@intent-base/detection-runner` but pnpm
> does not link a package's own bin into its `.bin` folder. Use `pnpm detect`
> or `node …/dist/src/index.js` instead.

Options:

```text
--profile <id>               required
--service-url <url>          default INTENT_BASE_SERVICE_URL or http://127.0.0.1:17390
--output <dir>               default reports/<profile_id>/<timestamp>
--suite <name>               basic | canvas-audio-webrtc | worker-webgl | fonts |
                             hardware-deep | client-hints | locale | p1-local | all
                             (default all)
--preset <name>              p0-external | p1-external (repeatable)
--url <url>                  extra external detection URL (repeatable)
--preset <name>              external-site preset: p0-external (repeatable)
--timeout-ms <ms>            per-target timeout (default 60000)
--no-screenshot              disable screenshots
--diff-against <report.json> diff this run against a prior report.json
--keep-open                  keep the CDP browser connection open after the run
--json                       print only the report path + summary as JSON
```

### `--preset p0-external`

Adds the fixed P0 external detection sites (BrowserScan, CreepJS, bot.sannysoft)
as external targets with a per-site wait strategy and `waitAfterLoadMs` idle so
their async checks finish before the screenshot/HTML snapshot. The site list and
wait policy live in `src/presets/p0ExternalSites.ts`. Example:

```bash
intent-detect run --profile profile_123 --suite all --preset p0-external
```

External-site notes:

- Some sites rate-limit or block datacenter IPs; combine with a residential
  proxy on the Profile when needed.
- Screenshots/HTML may capture your exit IP — treat archived artifacts as
  sensitive and mask before sharing.

### `--diff-against <report.json>`

Compares the current run's summary fields against a prior `report.json` and
writes `diff.json` + `diff.md`. Useful for contrasting plain Playwright vs an intent-base Profile (run twice or use `examples/` before/after scripts).

## Output

```text
reports/<profile_id>/<timestamp>/
  report.json
  summary.json
  summary.md           # human-readable summary (markdown exporter)
  diff.json            # only with --diff-against
  diff.md              # only with --diff-against
  screenshots/*.png
  html/*.html          # external targets
  raw/*.json
```

Report fields (see `summary.json` / `report.json`):

```text
summary.webdriver            navigator.webdriver
summary.userAgent            navigator.userAgent
summary.languages            navigator.languages
summary.timezone             Intl resolved timeZone
summary.screen               width/height/avail/dpr
summary.hardwareConcurrency  navigator.hardwareConcurrency
summary.deviceMemory         navigator.deviceMemory
summary.canvasHash           canvas imageData hash (self-built page)
summary.audioHash            audio channel hash (self-built page)
summary.webrtcLocalIpLeak    whether a local/private IP candidate leaked
```

A failing target never aborts the run: its error is recorded in the report and
a partial report is still written.

## Test

```bash
npm --prefix tools/detection-runner run typecheck
npm --prefix tools/detection-runner test
```
