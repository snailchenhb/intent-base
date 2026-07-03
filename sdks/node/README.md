# @intent-base/sdk

Launch an isolated Profile through the local Profile Service and drive it with
Playwright (default) or Puppeteer over CDP. The SDK only calls the Profile
Service HTTP API and connects to the CDP endpoint the service returns — it never
launches Chromium itself and never passes isolation-critical browser args.

## Install

```bash
pnpm --filter @intent-base/sdk install
pnpm --filter @intent-base/sdk build
```

Playwright and Puppeteer are optional peer dependencies; install whichever you
use:

```bash
npm i playwright   # or: npm i puppeteer
```

## Configuration

| Option      | Default                  | Environment variable      |
| ----------- | ------------------------ | ------------------------- |
| `serviceUrl`| `http://127.0.0.1:17390` | `INTENT_BASE_SERVICE_URL` |
| `timeoutMs` | `30000`                  | `INTENT_BASE_TIMEOUT_MS`  |

## Playwright (default)

```ts
import { launchProfile } from "@intent-base/sdk";

const { page, close } = await launchProfile("profile_123");
await page.goto("https://example.com");
console.log(await page.title());
await close(); // disconnects CDP; the Profile keeps running
```

## Puppeteer

```ts
import { launchProfileWithPuppeteer } from "@intent-base/sdk/puppeteer";

const { page, close } = await launchProfileWithPuppeteer("profile_123");
await page.goto("https://example.com");
await close();
```

## Errors

Every failure is an `IntentBaseError` that preserves the service `code`:

```ts
import { launchProfile, IntentBaseError } from "@intent-base/sdk";

try {
  await launchProfile("profile_123");
} catch (err) {
  if (err instanceof IntentBaseError) {
    console.error(err.code, err.message, err.status);
  }
}
```

Codes: `PROFILE_NOT_FOUND`, `PROFILE_ALREADY_RUNNING`, `PROFILE_VALIDATION`,
`PROXY_CHECK_FAILED`, `CHROMIUM_NOT_FOUND`, `CHROMIUM_LAUNCH_FAILED`,
`CDP_ENDPOINT_TIMEOUT`, `CDP_CONNECT_FAILED`, `SERVICE_UNAVAILABLE`,
`SERVICE_BAD_RESPONSE`, `REQUEST_TIMEOUT`.

## Test

```bash
npm --prefix sdks/node run typecheck
npm --prefix sdks/node test
```
