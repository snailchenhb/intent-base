/**
 * Profile Service HTTP client built on the Node 18+ global `fetch`.
 *
 * Has no Playwright/Puppeteer dependency; it only speaks the REST API and maps
 * every failure to a typed IntentBaseError.
 */

import {
  RequestTimeoutError,
  ServiceBadResponseError,
  ServiceUnavailableError,
  mapApiError,
} from "./errors.js";
import type {
  LaunchProfileRequest,
  LaunchProfileResponse,
  IntentBaseClientOptions,
} from "./types.js";

export const DEFAULT_SERVICE_URL = "http://127.0.0.1:17390";
export const DEFAULT_TIMEOUT_MS = 30000;

export function resolveServiceUrl(serviceUrl?: string): string {
  const raw =
    serviceUrl ?? process.env.INTENT_BASE_SERVICE_URL ?? DEFAULT_SERVICE_URL;
  return raw.replace(/\/+$/, "");
}

export function resolveTimeoutMs(timeoutMs?: number): number {
  if (typeof timeoutMs === "number") {
    return timeoutMs;
  }
  const env = process.env.INTENT_BASE_TIMEOUT_MS;
  if (env) {
    const parsed = Number.parseInt(env, 10);
    if (Number.isFinite(parsed)) {
      return parsed;
    }
  }
  return DEFAULT_TIMEOUT_MS;
}

export class IntentBaseHttpClient {
  readonly serviceUrl: string;
  readonly timeoutMs: number;

  constructor(options: IntentBaseClientOptions = {}) {
    this.serviceUrl = resolveServiceUrl(options.serviceUrl);
    this.timeoutMs = resolveTimeoutMs(options.timeoutMs);
  }

  private url(profileId: string, suffix: string): string {
    return `${this.serviceUrl}/api/v1/profiles/${encodeURIComponent(
      profileId,
    )}/${suffix}`;
  }

  private async request(
    method: string,
    url: string,
    profileId: string,
    body?: unknown,
  ): Promise<unknown> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    let response: Response;
    try {
      response = await fetch(url, {
        method,
        headers: body ? { "content-type": "application/json" } : undefined,
        body: body ? JSON.stringify(body) : undefined,
        signal: controller.signal,
      });
    } catch (cause) {
      if (controller.signal.aborted) {
        throw new RequestTimeoutError(
          "REQUEST_TIMEOUT",
          `request to ${url} timed out after ${this.timeoutMs}ms`,
          { profileId, cause },
        );
      }
      throw new ServiceUnavailableError(
        "SERVICE_UNAVAILABLE",
        `cannot reach Profile Service at ${this.serviceUrl}: ${String(cause)}`,
        { profileId, cause },
      );
    } finally {
      clearTimeout(timer);
    }

    return this.parse(response, profileId);
  }

  private async parse(response: Response, profileId: string): Promise<unknown> {
    const status = response.status;
    const text = await response.text();
    let parsed: unknown = undefined;
    if (text) {
      try {
        parsed = JSON.parse(text);
      } catch (cause) {
        if (response.ok) {
          throw new ServiceBadResponseError(
            "SERVICE_BAD_RESPONSE",
            `Profile Service returned invalid JSON (${status})`,
            { status, profileId, cause },
          );
        }
      }
    }

    if (response.ok) {
      return parsed;
    }

    if (
      parsed &&
      typeof parsed === "object" &&
      "code" in (parsed as Record<string, unknown>)
    ) {
      const body = parsed as { code: unknown; message?: unknown };
      throw mapApiError({
        code: String(body.code),
        message: typeof body.message === "string" ? body.message : "",
        status,
        profileId,
      });
    }

    throw new ServiceBadResponseError(
      "SERVICE_BAD_RESPONSE",
      `Profile Service returned HTTP ${status}`,
      { status, profileId },
    );
  }

  async launchProfile(
    profileId: string,
    request: LaunchProfileRequest = {},
  ): Promise<LaunchProfileResponse> {
    const body: LaunchProfileRequest = {};
    if (request.extraArgs && request.extraArgs.length > 0) {
      body.extraArgs = request.extraArgs;
    }
    const result = await this.request(
      "POST",
      this.url(profileId, "launch"),
      profileId,
      body,
    );
    if (!result || typeof result !== "object") {
      throw new ServiceBadResponseError(
        "SERVICE_BAD_RESPONSE",
        "launch response was not a JSON object",
        { profileId },
      );
    }
    return result as LaunchProfileResponse;
  }

  async stopProfile(profileId: string): Promise<unknown> {
    return this.request("POST", this.url(profileId, "stop"), profileId);
  }

  async status(profileId: string): Promise<unknown> {
    return this.request("GET", this.url(profileId, "status"), profileId);
  }
}
