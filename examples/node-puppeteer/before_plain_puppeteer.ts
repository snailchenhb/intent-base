/**
 * Migration baseline: a minimal plain-Puppeteer script.
 *
 * This is the "before" state: Puppeteer launches Chromium itself, with no
 * persistent profile, managed fingerprint or managed proxy. Kept only for
 * side-by-side comparison with `after_intent_base.ts`.
 *
 * Run:
 *   pnpm install
 *   pnpm --filter @intent-base/example-node-puppeteer run before
 */

import puppeteer from "puppeteer";

const TARGET_URL = process.env.TARGET_URL ?? "https://example.com";

async function main(): Promise<void> {
  const browser = await puppeteer.launch({ headless: false });
  try {
    const page = await browser.newPage();
    await page.goto(TARGET_URL);
    console.log("title:", await page.title());
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
