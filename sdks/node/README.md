# @intent-base/sdk

Launch an isolated Profile through the local Profile Service and drive it with
Playwright (default) or Puppeteer over CDP. The SDK only calls the Profile
Service HTTP API and connects to the CDP endpoint the service returns — it never
launches Chromium itself and never passes isolation-critical browser args.

**API reference:** [docs/API.md](../../docs/API.md) · [docs/openapi.yaml](../../docs/openapi.yaml)

## Install (npm)

Requires a running [intent-base](https://github.com/YOUR_ORG/intent-base) Profile Service (default `http://127.0.0.1:17390`) and a patched Chromium started by the service — not system Chrome.

```bash
npm install @intent-base/sdk@0.4.0
npm install playwright   # or: npm install puppeteer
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
await close(); // disconnects CDP; stops Profile when autoStop is set
```

Pass `{ autoStop: true }` to stop the Profile when `close()` runs.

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

## Monorepo development

```bash
pnpm --filter @intent-base/sdk install
pnpm --filter @intent-base/sdk build
pnpm --filter @intent-base/sdk test
```

See [docs/PUBLISH.md](../../docs/PUBLISH.md) for npm release steps.
