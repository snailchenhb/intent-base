/**
 * Profile Service API DTOs and SDK option/result shapes.
 *
 * The wire format is camelCase (see crates/intent-base-types/src/browser.rs),
 * so these interfaces match the JSON exactly.
 */

export interface LaunchProfileRequest {
  extraArgs?: string[];
}

export interface LaunchProfileResponse {
  profileId: string;
  status: string;
  pid: number;
  cdpEndpoint: string;
  devtoolsPort: number;
  userDataPath: string;
  browserLogPath: string;
}

export interface IntentBaseClientOptions {
  /** Defaults to INTENT_BASE_SERVICE_URL or http://127.0.0.1:17390. */
  serviceUrl?: string;
  /** Defaults to INTENT_BASE_TIMEOUT_MS or 30000. */
  timeoutMs?: number;
}

export interface LaunchProfileOptions extends IntentBaseClientOptions {
  extraArgs?: string[];
  /** When true, also stop the Profile when close() is called. Default false. */
  autoStop?: boolean;
}

export interface LaunchResult<
  TBrowser = unknown,
  TContext = unknown,
  TPage = unknown,
> {
  browser: TBrowser;
  context: TContext;
  page: TPage;
  metadata: LaunchProfileResponse;
  profileId: string;
  cdpEndpoint: string;
  close(): Promise<void>;
}
