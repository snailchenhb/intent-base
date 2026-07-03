/**
 * Migration target: the same flow through the intent-base Puppeteer adapter.
 *
 * Differences from `before_plain_puppeteer.ts`:
 * - No `puppeteer.launch(...)`. `launchProfileWithPuppeteer` asks the Profile
 *   Service to start the patched Chromium and `puppeteer.connect()`s over CDP.
 * - No `userDataDir`: the Profile Service manages the persistent dir.
 * - No proxy args: the Profile's proxy config is applied by the service.
 * - `close()` disconnects (does not kill the Profile browser).
 *
 * Prerequisites:
 * - Profile Service running (default http://127.0.0.1:17390).
 * - INTENT_BASE_PROFILE_ID set to a real Profile id.
 *
 * Run:
 *   pnpm install
 *   $env:INTENT_BASE_PROFILE_ID = "profile_123"
 *   pnpm --filter @intent-base/example-node-puppeteer run after
 */

import { mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { launchProfileWithPuppeteer } from "@intent-base/sdk/puppeteer";
import type { Page } from "puppeteer";

const profileId = process.env.INTENT_BASE_PROFILE_ID;
if (!profileId) {
  console.error("INTENT_BASE_PROFILE_ID is required");
  process.exit(1);
}

const TARGET_URL = process.env.TARGET_URL ?? "https://example.com";
const here = path.dirname(fileURLToPath(import.meta.url));
const artifactsDir = path.resolve(here, "../artifacts");

async function main(): Promise<void> {
  mkdirSync(artifactsDir, { recursive: true });
  const { page: rawPage, metadata, close } = await launchProfileWithPuppeteer(
    profileId as string,
  );
  const page = rawPage as Page;
  try {
    await page.goto(TARGET_URL);
    console.log("profileId:", metadata.profileId);
    console.log("title:", await page.title());
    await page.screenshot({
      path: path.join(artifactsDir, "node-puppeteer.png"),
      fullPage: true,
    });
  } finally {
    await close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
