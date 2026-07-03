/**
 * Puppeteer adapter. Connects to an already-launched Profile over CDP using
 * `browserWSEndpoint` for websocket endpoints or `browserURL` for HTTP ones.
 */

import { isWebSocketEndpoint, normalizeCdpEndpoint } from "./cdp.js";
import { CdpConnectError } from "./errors.js";
import { IntentBaseHttpClient } from "./http.js";
import type { LaunchProfileOptions, LaunchResult } from "./types.js";

export interface PuppeteerConnectOptions {
  browserWSEndpoint?: string;
  browserURL?: string;
  defaultViewport: null;
}

/**
 * Pure helper (unit-tested) that picks the right Puppeteer connect options for
 * an endpoint. Keeps the I/O-free decision separate from the dynamic import.
 */
export function choosePuppeteerConnectOptions(
  endpoint: string,
): PuppeteerConnectOptions {
  return isWebSocketEndpoint(endpoint)
    ? { browserWSEndpoint: endpoint, defaultViewport: null }
    : { browserURL: endpoint, defaultViewport: null };
}

async function loadPuppeteer(profileId: string): Promise<any> {
  const moduleName = "puppeteer";
  try {
    const mod = await import(moduleName);
    return mod.default ?? mod;
  } catch (cause) {
    throw new CdpConnectError(
      "CDP_CONNECT_FAILED",
      "Puppeteer is required for launchProfileWithPuppeteer. Install it with `npm i puppeteer`.",
      { profileId, cause },
    );
  }
}

export async function launchProfileWithPuppeteer(
  profileId: string,
  options: LaunchProfileOptions = {},
): Promise<LaunchResult> {
  const client = new IntentBaseHttpClient(options);
  const metadata = await client.launchProfile(profileId, {
    extraArgs: options.extraArgs,
  });

  const endpoint = normalizeCdpEndpoint(metadata.cdpEndpoint, { profileId });
  const puppeteer = await loadPuppeteer(profileId);

  let browser: any;
  try {
    browser = await puppeteer.connect(choosePuppeteerConnectOptions(endpoint));
  } catch (cause) {
    throw new CdpConnectError(
      "CDP_CONNECT_FAILED",
      `failed to connect to CDP endpoint: ${String(cause)}`,
      { profileId, cause },
    );
  }

  const pages = await browser.pages();
  const page = pages[0] ?? (await browser.newPage());
  const context = page.browserContext();

  const close = async (): Promise<void> => {
    // disconnect, not close: leave the Profile browser running
    await browser.disconnect();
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
