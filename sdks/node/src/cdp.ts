/**
 * CDP endpoint normalization, shared by the Playwright and Puppeteer adapters.
 *
 * The Profile Service returns a websocket browser endpoint
 * (`ws://127.0.0.1:<port>/devtools/browser/<uuid>`), which Playwright's
 * connectOverCDP and Puppeteer's connect({ browserWSEndpoint }) accept directly.
 */

import { CdpConnectError } from "./errors.js";

export function isWebSocketEndpoint(endpoint: string): boolean {
  return endpoint.startsWith("ws://") || endpoint.startsWith("wss://");
}

export function normalizeCdpEndpoint(
  endpoint: string,
  options: { profileId?: string } = {},
): string {
  const value = (endpoint ?? "").trim();
  if (!value) {
    throw new CdpConnectError(
      "CDP_CONNECT_FAILED",
      "service returned an empty CDP endpoint",
      { profileId: options.profileId },
    );
  }

  if (isWebSocketEndpoint(value)) {
    return value;
  }

  if (value.startsWith("http://") || value.startsWith("https://")) {
    return value.replace(/\/+$/, "");
  }

  throw new CdpConnectError(
    "CDP_CONNECT_FAILED",
    `unsupported CDP endpoint scheme: ${value}`,
    { profileId: options.profileId },
  );
}
