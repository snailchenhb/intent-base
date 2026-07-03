/**
 * Node/Puppeteer login-state persistence check.
 *
 * Launches the Profile twice through the intent-base Puppeteer adapter and
 * verifies Cookie / localStorage survive across SDK sessions. The first session
 * pauses for manual login when needed.
 *
 * "Logged in" detection is heuristic: provide LOGIN_CHECK_SELECTOR (a selector
 * only present when authenticated) for a reliable signal, otherwise it falls
 * back to "any cookies present".
 *
 * Output: ../../reports/login_state_node.json
 *
 * Run:
 *   $env:INTENT_BASE_PROFILE_ID = "profile_123"
 *   $env:LOGIN_CHECK_URL = "https://example.com/dashboard"
 *   pnpm --filter @intent-base/example-node-puppeteer run login
 */

import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline/promises";
import { fileURLToPath } from "node:url";

import { launchProfileWithPuppeteer } from "@intent-base/sdk/puppeteer";
import type { Page } from "puppeteer";

const profileId = process.env.INTENT_BASE_PROFILE_ID;
if (!profileId) {
  console.error("INTENT_BASE_PROFILE_ID is required");
  process.exit(1);
}

const LOGIN_CHECK_URL = process.env.LOGIN_CHECK_URL ?? "https://example.com";
const LOGIN_CHECK_SELECTOR = process.env.LOGIN_CHECK_SELECTOR;

const here = path.dirname(fileURLToPath(import.meta.url));
const output = path.resolve(
  here,
  "../../../reports/login_state_node.json",
);

interface SessionSummary {
  pid: number;
  cookieCount: number;
  cookieNames: string[];
  localStorageKeys: string[];
  loggedIn: boolean;
}

async function isLoggedIn(page: Page): Promise<boolean> {
  if (LOGIN_CHECK_SELECTOR) {
    return (await page.$(LOGIN_CHECK_SELECTOR)) !== null;
  }
  const cookies = await page.cookies();
  return cookies.length > 0;
}

async function summarize(page: Page, pid: number): Promise<SessionSummary> {
  const cookies = await page.cookies();
  const localStorageKeys: string[] = await page.evaluate(() =>
    Object.keys(
      (globalThis as unknown as { localStorage: { [k: string]: string } })
        .localStorage,
    ),
  );
  return {
    pid,
    cookieCount: cookies.length,
    cookieNames: cookies.map((c) => c.name).sort(),
    localStorageKeys: localStorageKeys.sort(),
    loggedIn: await isLoggedIn(page),
  };
}

async function firstSession(): Promise<SessionSummary> {
  // autoStop so close() fully stops the Profile; the second session must be
  // able to relaunch the same Profile without hitting PROFILE_ALREADY_RUNNING.
  const { page: rawPage, metadata, close } = await launchProfileWithPuppeteer(
    profileId as string,
    { autoStop: true },
  );
  const page = rawPage as Page;
  try {
    await page.goto(LOGIN_CHECK_URL);
    if (!(await isLoggedIn(page))) {
      const rl = createInterface({
        input: process.stdin,
        output: process.stdout,
      });
      await rl.question(
        "Not logged in. Log in in the opened browser, then press Enter...",
      );
      rl.close();
      await page.goto(LOGIN_CHECK_URL);
    }
    return await summarize(page, metadata.pid);
  } finally {
    await close();
  }
}

async function secondSession(): Promise<SessionSummary> {
  const { page: rawPage, metadata, close } = await launchProfileWithPuppeteer(
    profileId as string,
    { autoStop: true },
  );
  const page = rawPage as Page;
  try {
    await page.goto(LOGIN_CHECK_URL);
    return await summarize(page, metadata.pid);
  } finally {
    await close();
  }
}

async function main(): Promise<void> {
  const first = await firstSession();
  const second = await secondSession();

  const cookiePersisted =
    second.cookieCount > 0 &&
    first.cookieNames.some((n) => second.cookieNames.includes(n));
  const localStoragePersisted = first.localStorageKeys.some((k) =>
    second.localStorageKeys.includes(k),
  );

  const report = {
    profileId,
    url: LOGIN_CHECK_URL,
    selector: LOGIN_CHECK_SELECTOR ?? null,
    firstSession: first,
    secondSession: second,
    cookiePersisted,
    localStoragePersisted,
    loginStatePersisted: second.loggedIn,
    checkedAt: new Date().toISOString(),
  };

  mkdirSync(path.dirname(output), { recursive: true });
  writeFileSync(output, JSON.stringify(report, null, 2), "utf8");
  console.log("wrote", output);
  console.log(JSON.stringify(report, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
