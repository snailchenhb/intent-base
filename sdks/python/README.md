# intent-base Python SDK

Launch an isolated Profile through the local Profile Service and drive it with
Playwright over CDP. The SDK never launches Chromium itself, never reads persona
files, and never touches the Profile database — it only calls the Profile
Service HTTP API and connects Playwright to the CDP endpoint the service returns.

## Install

```bash
pip install -e "sdks/python[playwright]"
playwright install chromium
```

The base SDK only needs `httpx`. Playwright is an optional extra; if it is not
installed, `launch_profile` raises a clear `CdpConnectError` telling you how to
install it.

## Configuration

| Option        | Default                     | Environment variable        |
| ------------- | --------------------------- | --------------------------- |
| `service_url` | `http://127.0.0.1:17390`    | `INTENT_BASE_SERVICE_URL`   |
| `timeout_ms`  | `30000`                     | `INTENT_BASE_TIMEOUT_MS`    |

## Sync usage

```python
from intent_base import launch_profile

result = launch_profile("profile_123")
result.page.goto("https://example.com")
print(result.page.title())
result.close()  # disconnects CDP + Playwright; the Profile keeps running
```

Pass `auto_stop=True` to also stop the Profile on `close()`.

## Async usage

```python
import asyncio
from intent_base import launch_profile_async

async def main():
    result = await launch_profile_async("profile_123")
    await result.page.goto("https://example.com")
    print(await result.page.title())
    await result.aclose()

asyncio.run(main())
```

## Errors

Every failure is an `IntentBaseError` (or subclass) that preserves the
machine-readable `code` from the Profile Service:

```python
from intent_base import launch_profile, ProfileAlreadyRunningError, IntentBaseError

try:
    result = launch_profile("profile_123")
except ProfileAlreadyRunningError as err:
    print("already running:", err.code)
except IntentBaseError as err:
    print(err.code, err.message, err.status)
```

Codes: `PROFILE_NOT_FOUND`, `PROFILE_ALREADY_RUNNING`, `PROFILE_VALIDATION`,
`PROXY_CHECK_FAILED`, `CHROMIUM_NOT_FOUND`, `CHROMIUM_LAUNCH_FAILED`,
`CDP_ENDPOINT_TIMEOUT`, `CDP_CONNECT_FAILED`, `SERVICE_UNAVAILABLE`,
`SERVICE_BAD_RESPONSE`, `REQUEST_TIMEOUT`.

## Tests

```bash
pip install -e "sdks/python[dev]"
python -m pytest sdks/python/tests
```
