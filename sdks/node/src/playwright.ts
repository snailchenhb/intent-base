/**
 * Playwright adapter. `launchProfile` is the default public entry point: it asks
 * the Profile Service to start the Profile, then connects Playwright to the
 * returned CDP endpoint. It never launches Chromium itself, never sets a default
 * viewport, and never injects stealth scripts (the patched build owns that).
 */

import { normalizeCdpEndpoint } from "./cdp.js";
import { CdpConnectError } from "./errors.js";
import { IntentBaseHttpClient } from "./http.js";
import type { LaunchProfileOptions, LaunchResult } from "./types.js";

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
  const metadata = await client.launchProfile(profileId, {
    extraArgs: options.extraArgs,
  });

  const endpoint = normalizeCdpEndpoint(metadata.cdpEndpoint, { profileId });
  const playwright = await loadPlaywright(profileId);

  let browser: any;
  try {
    browser = await playwright.chromium.connectOverCDP(endpoint);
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
