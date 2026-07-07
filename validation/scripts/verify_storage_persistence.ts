/**
 * Verify a Profile's user-data-dir persists Cookie + localStorage across two
 * SDK sessions.
 *
 * Flow:
 *   1. launch Profile, open STORAGE_TEST_URL
 *   2. write localStorage intentBaseTest=<runId> and a test cookie
 *   3. close the SDK connection
 *   4. launch the Profile again, open the same URL
 *   5. read back localStorage + cookie, write result.json
 *
 * Usage:
 *   node dist/verify_storage_persistence.js --profile <id>
 *       [--url https://example.com] [--service-url <url>] [--output <dir>]
 */

import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";

import { launchProfile } from "@intent-base/sdk";
import type { BrowserContext, Page } from "playwright";

import { artifactsDir, getFlag, requireProfileId, timestamp } from "./_util.js";

const STORAGE_KEY = "intentBaseTest";
const COOKIE_NAME = "intentBaseTest";

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const profileId = requireProfileId(args);
  const serviceUrl = getFlag(args, "service-url");
  const url = getFlag(args, "url") ?? process.env.STORAGE_TEST_URL ?? "https://example.com";
  const runId = randomUUID();

  const outDir =
    getFlag(args, "output") ??
    path.join(artifactsDir(import.meta.url), "storage", timestamp());

  // First session: write storage. autoStop so close() actually stops the
  // Profile (connectOverCDP's browser.close() only disconnects, it does not
  // terminate the browser); otherwise the second launch below hits
  // PROFILE_ALREADY_RUNNING.
  const first = await launchProfile(profileId, { serviceUrl, autoStop: true });
  const firstPid = first.metadata.pid;
  const firstPage = first.page as Page;
  const firstContext = first.context as BrowserContext;
  try {
    await firstPage.goto(url);
    await firstPage.evaluate(
      ([k, v]) =>
        (
          globalThis as unknown as {
            localStorage: { setItem(k: string, v: string): void };
          }
        ).localStorage.setItem(k, v),
      [STORAGE_KEY, runId] as [string, string],
    );
    await firstContext.addCookies([{ name: COOKIE_NAME, value: runId, url }]);
  } finally {
    await first.close();
  }

  // Second session: read storage back. autoStop so the Profile is left
  // stopped (and its lock released) when the check finishes.
  const second = await launchProfile(profileId, { serviceUrl, autoStop: true });
  const secondPid = second.metadata.pid;
  const secondPage = second.page as Page;
  const secondContext = second.context as BrowserContext;
  let localStorageValue: string | null = null;
  let cookieValue: string | null = null;
  try {
    await secondPage.goto(url);
    localStorageValue = await secondPage.evaluate(
      (k) =>
        (
          globalThis as unknown as {
            localStorage: { getItem(k: string): string | null };
          }
        ).localStorage.getItem(k),
      STORAGE_KEY,
    );
    const cookies = await secondContext.cookies(url);
    cookieValue =
      cookies.find((c) => c.name === COOKIE_NAME)?.value ?? null;
  } finally {
    await second.close();
  }

  const result = {
    profileId,
    runId,
    url,
    cookiePersisted: cookieValue === runId,
    localStoragePersisted: localStorageValue === runId,
    firstPid,
    secondPid,
    checkedAt: new Date().toISOString(),
  };

  mkdirSync(outDir, { recursive: true });
  const outPath = path.join(outDir, "result.json");
  writeFileSync(outPath, JSON.stringify(result, null, 2), "utf8");
  console.log("wrote", outPath);
  console.log(JSON.stringify(result, null, 2));

  if (!result.cookiePersisted || !result.localStoragePersisted) {
    process.exitCode = 2;
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
