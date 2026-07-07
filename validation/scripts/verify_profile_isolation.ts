/**
 * P0 hard-metric: two different Profiles are isolated.
 *
 * Two dimensions are checked:
 *   1. Fingerprint isolation — each Profile derives its persona from its own
 *      seed, so the seeded canvas hash (and normally other persona fields) must
 *      differ between Profile A and Profile B.
 *   2. Storage isolation — a cookie + localStorage value written under Profile A
 *      must NOT be visible when Profile B opens the same origin.
 *
 * Flow:
 *   - runDetection(A), runDetection(B) -> compare canvas hash + base fields
 *   - launch A: write unique cookie + localStorage at URL; close (autoStop)
 *   - launch B: read cookie + localStorage at URL; assert A's values are absent
 *
 * Usage:
 *   node dist/verify_profile_isolation.js --profile-a <id> --profile-b <id>
 *       [--url https://example.com] [--suite canvas-audio-webrtc]
 *       [--service-url <url>] [--timeout-ms 60000] [--output <dir>]
 */

import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";

import { launchProfile } from "@intent-base/sdk";
import { runDetection } from "@intent-base/detection-runner";
import type { DetectionReport } from "@intent-base/detection-runner/report";
import type { Suite } from "@intent-base/detection-runner/pages";
import type { BrowserContext, Page } from "playwright";

import { artifactsDir, getFlag, timestamp } from "./_util.js";

const COOKIE_NAME = "intentBaseIso";
const STORAGE_KEY = "intentBaseIso";

function requireFlag(args: string[], name: string, env?: string): string {
  const value = getFlag(args, name) ?? (env ? process.env[env] : undefined);
  if (!value) {
    throw new Error(`missing --${name}${env ? ` (or ${env})` : ""}`);
  }
  return value;
}

function baseFields(report: DetectionReport): Record<string, unknown> {
  const s = report.summary;
  return {
    userAgent: s.userAgent,
    languages: s.languages,
    timezone: s.timezone,
    screen: s.screen,
    hardwareConcurrency: s.hardwareConcurrency,
    deviceMemory: s.deviceMemory,
  };
}

/** Write a marker cookie + localStorage value under a Profile at `url`. */
async function writeMarker(
  profileId: string,
  serviceUrl: string | undefined,
  url: string,
  marker: string,
): Promise<void> {
  const launched = await launchProfile(profileId, { serviceUrl, autoStop: true });
  const page = launched.page as Page;
  const context = launched.context as BrowserContext;
  try {
    await page.goto(url);
    await page.evaluate(
      ([k, v]) =>
        (
          globalThis as unknown as {
            localStorage: { setItem(k: string, v: string): void };
          }
        ).localStorage.setItem(k, v),
      [STORAGE_KEY, marker] as [string, string],
    );
    await context.addCookies([{ name: COOKIE_NAME, value: marker, url }]);
  } finally {
    await launched.close();
  }
}

/** Read the marker cookie + localStorage value under a Profile at `url`. */
async function readMarker(
  profileId: string,
  serviceUrl: string | undefined,
  url: string,
): Promise<{ cookie: string | null; localStorage: string | null }> {
  const launched = await launchProfile(profileId, { serviceUrl, autoStop: true });
  const page = launched.page as Page;
  const context = launched.context as BrowserContext;
  try {
    await page.goto(url);
    const localStorage = await page.evaluate(
      (k) =>
        (
          globalThis as unknown as {
            localStorage: { getItem(k: string): string | null };
          }
        ).localStorage.getItem(k),
      STORAGE_KEY,
    );
    const cookies = await context.cookies(url);
    const cookie = cookies.find((c) => c.name === COOKIE_NAME)?.value ?? null;
    return { cookie, localStorage };
  } finally {
    await launched.close();
  }
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const profileA = requireFlag(args, "profile-a", "INTENT_BASE_PROFILE_ID_A");
  const profileB = requireFlag(args, "profile-b", "INTENT_BASE_PROFILE_ID_B");
  if (profileA === profileB) {
    throw new Error("profile-a and profile-b must be different Profiles");
  }
  const serviceUrl = getFlag(args, "service-url");
  const suite = (getFlag(args, "suite") ?? "canvas-audio-webrtc") as Suite;
  const timeoutMs = Number.parseInt(getFlag(args, "timeout-ms") ?? "60000", 10);
  const url = getFlag(args, "url") ?? process.env.STORAGE_TEST_URL ?? "https://example.com";

  const outDir =
    getFlag(args, "output") ??
    path.join(artifactsDir(import.meta.url), "isolation", timestamp());
  mkdirSync(outDir, { recursive: true });

  const common = {
    serviceUrl,
    suite,
    timeoutMs,
    screenshot: true,
    keepOpen: false,
    urls: [] as string[],
    presets: [] as string[],
  };

  console.log("[1/4] fingerprint A ->", path.join(outDir, "profile-a"));
  const { report: reportA } = await runDetection({
    profileId: profileA,
    outputDir: path.join(outDir, "profile-a"),
    ...common,
  });

  console.log("[2/4] fingerprint B ->", path.join(outDir, "profile-b"));
  const { report: reportB } = await runDetection({
    profileId: profileB,
    outputDir: path.join(outDir, "profile-b"),
    ...common,
  });

  const canvasHashA = reportA.summary.canvasHash;
  const canvasHashB = reportB.summary.canvasHash;
  const fingerprintIsolated =
    !!canvasHashA && !!canvasHashB && canvasHashA !== canvasHashB;

  const marker = randomUUID();
  console.log("[3/4] write marker under A at", url);
  await writeMarker(profileA, serviceUrl, url, marker);

  console.log("[4/4] read marker under B at", url);
  const seenByB = await readMarker(profileB, serviceUrl, url);

  const cookieLeaked = seenByB.cookie === marker;
  const localStorageLeaked = seenByB.localStorage === marker;
  const storageIsolated = !cookieLeaked && !localStorageLeaked;

  const result = {
    profileA,
    profileB,
    url,
    marker,
    canvasHashA,
    canvasHashB,
    baseFieldsA: baseFields(reportA),
    baseFieldsB: baseFields(reportB),
    fingerprintIsolated,
    seenByB,
    cookieLeaked,
    localStorageLeaked,
    storageIsolated,
    isolated: fingerprintIsolated && storageIsolated,
    checkedAt: new Date().toISOString(),
  };

  const outPath = path.join(outDir, "result.json");
  writeFileSync(outPath, JSON.stringify(result, null, 2), "utf8");
  console.log("wrote", outPath);
  console.log(JSON.stringify(result, null, 2));

  if (!result.isolated) {
    process.exitCode = 2;
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
