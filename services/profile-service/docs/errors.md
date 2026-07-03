# Profile Service error codes

Every non-2xx response uses the unified `ApiErrorBody` shape:

```json
{ "code": "PROFILE_NOT_FOUND", "message": "profile not found: profile_123" }
```

The `code` is stable and machine-readable; the `message` is for humans and may
change. SDKs branch on `code`, never on `message`.

## Codes

| Code                        | HTTP | Meaning                                                        |
| --------------------------- | ---- | -------------------------------------------------------------- |
| `CONFIG_INVALID`            | 400  | Service configuration is invalid.                              |
| `PROFILE_VALIDATION`        | 400  | Request failed Profile validation.                             |
| `BROWSER_ARG_FORBIDDEN`     | 400  | `extraArgs` contained an isolation-critical flag.              |
| `PROXY_CONFIG_MISSING`      | 400  | A proxy operation was requested but no proxy is configured.    |
| `PROFILE_NOT_FOUND`         | 404  | No Profile with the given id.                                  |
| `PROFILE_ALREADY_EXISTS`    | 409  | A Profile with that id/name already exists.                    |
| `PROFILE_RUNNING`           | 409  | Operation not allowed while the Profile is running.            |
| `PROFILE_ALREADY_RUNNING`   | 409  | Launch requested but the Profile is already running.           |
| `PROFILE_NOT_RUNNING`       | 409  | Stop/status requested but the Profile is not running.          |
| `PROFILE_LOCKED`            | 409  | The Profile is locked by another operation.                    |
| `PERSONA_SCHEMA_UNSUPPORTED`| 409  | Persona schema version is not supported.                       |
| `PERSONA_REGENERATE_RUNNING`| 409  | Cannot regenerate persona while the Profile runs.              |
| `CDP_ENDPOINT_TIMEOUT`      | 504  | Timed out waiting for Chromium's DevTools endpoint.            |
| `PROXY_CHECK_FAILED`        | 502  | Pre-launch proxy connectivity check failed.                    |
| `SECRET_STORE_UNAVAILABLE`  | 501  | OS secret store is unavailable on this platform.               |
| `CHROMIUM_NOT_FOUND`        | 500  | Patched Chromium executable not found.                         |
| `CHROMIUM_LAUNCH_FAILED`    | 500  | Chromium failed to launch.                                     |
| `CHROMIUM_EXITED_EARLY`     | 500  | Chromium exited before becoming ready.                         |
| `CDP_ENDPOINT_INVALID`      | 500  | `DevToolsActivePort` contents were malformed.                  |
| `CDP_CLOSE_FAILED`          | 500  | Failed to close the browser over CDP.                          |
| `BROWSER_STOP_TIMEOUT`      | 500  | Timed out waiting for the browser to stop.                     |
| `PROCESS_KILL_FAILED`       | 500  | Failed to kill the browser process.                            |
| `FILE_SYSTEM_ERROR`         | 500  | Filesystem operation failed.                                   |
| `DATABASE_*`                | 500  | Database connect / migration / query errors.                   |
| `PERSONA_*`                 | 500  | Persona generation / read / write / hash errors.               |
| `INTERNAL`                  | 500  | Unclassified internal error.                                   |

## SDK error mapping

The Python and Node SDKs map these codes to typed errors. Codes the SDK
recognizes explicitly:

| Code                      | Python error                   | Node error                   |
| ------------------------- | ------------------------------ | ---------------------------- |
| `PROFILE_NOT_FOUND`       | `ProfileNotFoundError`         | `ProfileNotFoundError`       |
| `PROFILE_ALREADY_RUNNING` | `ProfileAlreadyRunningError`   | `ProfileAlreadyRunningError` |
| `PROFILE_RUNNING`         | `ProfileAlreadyRunningError`   | `ProfileAlreadyRunningError` |
| `PROFILE_VALIDATION`      | `ProfileValidationError`       | `ProfileValidationError`     |
| `BROWSER_ARG_FORBIDDEN`   | `ProfileValidationError`       | `ProfileValidationError`     |
| `PROXY_CHECK_FAILED`      | `ProxyCheckFailedError`        | `ProxyCheckFailedError`      |
| `CHROMIUM_NOT_FOUND`      | `ChromiumNotFoundError`        | `ChromiumNotFoundError`      |
| `CHROMIUM_LAUNCH_FAILED`  | `ChromiumLaunchFailedError`    | `ChromiumLaunchFailedError`  |
| `CDP_ENDPOINT_TIMEOUT`    | `CdpEndpointTimeoutError`      | `CdpEndpointTimeoutError`    |
| `CDP_CONNECT_FAILED`      | `CdpConnectError`              | `CdpConnectError`            |

Transport-level failures that never reach the service are produced by the SDK
itself: `SERVICE_UNAVAILABLE` (connection refused), `REQUEST_TIMEOUT` (client
timeout), `SERVICE_BAD_RESPONSE` (non-JSON / unexpected body), and
`CDP_CONNECT_FAILED` (empty or unreachable CDP endpoint, or a missing Playwright
/ Puppeteer install). Unknown codes fall back to the base `IntentBaseError`
while preserving the original `code`.
