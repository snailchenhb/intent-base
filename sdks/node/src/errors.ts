/**
 * Typed errors for the intent-base Node SDK.
 *
 * Every failure is an IntentBaseError that preserves the machine-readable
 * `code` from the Profile Service so callers branch on it instead of parsing
 * messages.
 */

export interface IntentBaseErrorInit {
  status?: number;
  profileId?: string;
  cause?: unknown;
  details?: unknown;
}

export class IntentBaseError extends Error {
  readonly code: string;
  readonly status?: number;
  readonly profileId?: string;
  readonly details?: unknown;

  constructor(code: string, message: string, init: IntentBaseErrorInit = {}) {
    super(message);
    this.name = "IntentBaseError";
    this.code = code;
    this.status = init.status;
    this.profileId = init.profileId;
    this.details = init.details;
    if (init.cause !== undefined) {
      (this as { cause?: unknown }).cause = init.cause;
    }
  }
}

export class ProfileNotFoundError extends IntentBaseError {}
export class ProfileAlreadyRunningError extends IntentBaseError {}
export class ProfileValidationError extends IntentBaseError {}
export class ProxyCheckFailedError extends IntentBaseError {}
export class ChromiumNotFoundError extends IntentBaseError {}
export class ChromiumLaunchFailedError extends IntentBaseError {}
export class CdpEndpointTimeoutError extends IntentBaseError {}
export class CdpConnectError extends IntentBaseError {}
export class ServiceUnavailableError extends IntentBaseError {}
export class ServiceBadResponseError extends IntentBaseError {}
export class RequestTimeoutError extends IntentBaseError {}

type ErrorCtor = new (
  code: string,
  message: string,
  init?: IntentBaseErrorInit,
) => IntentBaseError;

const CODE_TO_CLASS: Record<string, ErrorCtor> = {
  PROFILE_NOT_FOUND: ProfileNotFoundError,
  PROFILE_ALREADY_RUNNING: ProfileAlreadyRunningError,
  PROFILE_RUNNING: ProfileAlreadyRunningError,
  PROFILE_VALIDATION: ProfileValidationError,
  BROWSER_ARG_FORBIDDEN: ProfileValidationError,
  PROXY_CHECK_FAILED: ProxyCheckFailedError,
  PROXY_CONFIG_MISSING: ProxyCheckFailedError,
  CHROMIUM_NOT_FOUND: ChromiumNotFoundError,
  CHROMIUM_LAUNCH_FAILED: ChromiumLaunchFailedError,
  CHROMIUM_EXITED_EARLY: ChromiumLaunchFailedError,
  CDP_ENDPOINT_TIMEOUT: CdpEndpointTimeoutError,
  CDP_ENDPOINT_INVALID: CdpConnectError,
  CDP_CONNECT_FAILED: CdpConnectError,
  SERVICE_UNAVAILABLE: ServiceUnavailableError,
  SERVICE_BAD_RESPONSE: ServiceBadResponseError,
  REQUEST_TIMEOUT: RequestTimeoutError,
};

export interface MapApiErrorInput {
  code: string;
  message: string;
  status?: number;
  profileId?: string;
  cause?: unknown;
  details?: unknown;
}

/**
 * Build the typed error for a service `code`. Unknown codes fall back to the
 * base IntentBaseError while still preserving the original code.
 */
export function mapApiError(input: MapApiErrorInput): IntentBaseError {
  const Ctor = CODE_TO_CLASS[input.code] ?? IntentBaseError;
  return new Ctor(input.code, input.message, {
    status: input.status,
    profileId: input.profileId,
    cause: input.cause,
    details: input.details,
  });
}
