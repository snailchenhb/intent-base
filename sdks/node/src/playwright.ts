/**
 * Playwright adapter. `launchProfile` is the default public entry point: it asks
 * the Profile Service to start the Profile, then connects Playwright to the
 * returned CDP endpoint. It never launches Chromium itself, never sets a default
 * viewport, and never injects stealth scripts (the patched build owns that).
 */

import { normalizeCdpEndpoint } from "./cdp.js";
import { CdpConnectError, IntentBaseError } from "./errors.js";
import { IntentBaseHttpClient } from "./http.js";
import type {
  LaunchProfileOptions,
  LaunchProfileResponse,
  LaunchResult,
} from "./types.js";

const RETRYABLE_LAUNCH_CODES = new Set([
  "CDP_ENDPOINT_INVALID",
  "CDP_ENDPOINT_TIMEOUT",
  "CHROMIUM_EXITED_EARLY",
  "CHROMIUM_LAUNCH_FAILED",
]);

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function launchWithRetry(
  client: IntentBaseHttpClient,
  profileId: string,
  options: LaunchProfileOptions,
): Promise<LaunchProfileResponse> {
  const maxAttempts = 4;
  let lastError: unknown;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      return await client.launchProfile(profileId, {
        extraArgs: options.extraArgs,
      });
    } catch (err) {
      lastError = err;
      const code = err instanceof IntentBaseError ? err.code : "";
      if (!RETRYABLE_LAUNCH_CODES.has(code) || attempt === maxAttempts) {
        throw err;
      }
      try {
        await client.stopProfile(profileId);
      } catch {
        // best effort between retries
      }
      await sleep(400 * attempt);
    }
  }

  throw lastError;
}

// Loaded via a non-literal specifier so TypeScript does not require the optional
// `playwright` peer dependency to be installed at compile time.
async function loadPlaywright(profileId: string): Promise<any> {
  const moduleName = "playwright";
  try {
    return await import(moduleName);
  } catch (cause) {
    throw new CdpConnectError(
      "CDP_CONNECT_FAILED",
      "Playwright is required for launchProfile. Install it with `npm i playwright`.",
      { profileId, cause },
    );
  }
}

export async function launchProfile(
  profileId: string,
  options: LaunchProfileOptions = {},
): Promise<LaunchResult> {
  const client = new IntentBaseHttpClient(options);
  try {
    await client.stopProfile(profileId);
  } catch {
    // profile may already be stopped
  }
  await sleep(300);

  const metadata = await launchWithRetry(client, profileId, options);

  const endpoint = normalizeCdpEndpoint(metadata.cdpEndpoint, { profileId });
  const playwright = await loadPlaywright(profileId);

  let browser: any;
  try {
    // Persona-bound Chromium derives viewport from launch args; CDP device-metrics
    // emulation during layout can crash debug builds (Blink line_breaker DCHECK).
    browser = await playwright.chromium.connectOverCDP(endpoint, {
      viewport: null,
      noDefaults: true,
    });
  } catch (cause) {
    throw new CdpConnectError(
      "CDP_CONNECT_FAILED",
      `failed to connect to CDP endpoint: ${String(cause)}`,
      { profileId, cause },
    );
  }

  const contexts = browser.contexts();
  const context = contexts[0] ?? (await browser.newContext());
  const pages = context.pages();
  const page = pages[0] ?? (await context.newPage());

  const close = async (): Promise<void> => {
    await browser.close();
    if (options.autoStop) {
      try {
        await client.stopProfile(profileId);
      } catch {
        // best effort on close
      }
    }
  };

  return {
    browser,
    context,
    page,
    metadata,
    profileId: metadata.profileId,
    cdpEndpoint: metadata.cdpEndpoint,
    close,
  };
}
