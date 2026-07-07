/**
 * Run the same detection suite twice — once with plain Playwright (no Profile)
 * and once with an intent-base Profile — and emit a field-level diff.
 *
 * Output:
 *   validation/artifacts/compare/<timestamp>/
 *     plain/        report.json, summary.md, screenshots/ ...
 *     intent-base/  report.json, summary.md, diff.json/md ...
 *     diff/         report-diff.json, summary.md
 *
 * Usage:
 *   node dist/compare_plain_vs_intent.js --profile <id> [--suite all]
 *       [--service-url <url>] [--timeout-ms 60000] [--headful] [--output <dir>]
 */

import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import {
  runDetection,
  type Launcher,
} from "@intent-base/detection-runner";
import { diffToMarkdown } from "@intent-base/detection-runner/exporters/markdown";
import type { Suite } from "@intent-base/detection-runner/pages";
import { chromium } from "playwright";

import { artifactsDir, getFlag, hasFlag, requireProfileId, timestamp } from "./_util.js";

function plainLauncher(headless: boolean): Launcher {
  return async () => {
    const browser = await chromium.launch({ headless });
    const context = await browser.newContext();
    const page = await context.newPage();
    return {
      metadata: {
        profileId: "plain-playwright",
        cdpEndpoint: "",
        pid: 0,
        userDataPath: "",
        browserLogPath: "",
      },
      page: page as never,
      context: { newPage: () => context.newPage() as never },
      close: async () => {
        await browser.close();
      },
    };
  };
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const profileId = requireProfileId(args);
  const serviceUrl = getFlag(args, "service-url");
  const suite = (getFlag(args, "suite") ?? "all") as Suite;
  const timeoutMs = Number.parseInt(getFlag(args, "timeout-ms") ?? "60000", 10);
  const headless = !hasFlag(args, "headful");

  const base =
    getFlag(args, "output") ??
    path.join(artifactsDir(import.meta.url), "compare", timestamp());
  const plainDir = path.join(base, "plain");
  const intentDir = path.join(base, "intent-base");
  const diffDir = path.join(base, "diff");

  const common = {
    suite,
    timeoutMs,
    screenshot: true,
    keepOpen: false,
    urls: [] as string[],
    presets: [] as string[],
  };

  console.log("[1/2] plain Playwright run ->", plainDir);
  await runDetection(
    { profileId: "plain-playwright", outputDir: plainDir, ...common },
    { launch: plainLauncher(headless) },
  );

  console.log("[2/2] intent-base Profile run ->", intentDir);
  const intent = await runDetection({
    profileId,
    serviceUrl,
    outputDir: intentDir,
    diffAgainst: path.join(plainDir, "report.json"),
    ...common,
  });

  mkdirSync(diffDir, { recursive: true });
  const diff = intent.diff;
  if (!diff) {
    throw new Error("expected a diff from the intent-base run");
  }
  writeFileSync(
    path.join(diffDir, "report-diff.json"),
    JSON.stringify(diff, null, 2),
    "utf8",
  );
  writeFileSync(
    path.join(diffDir, "summary.md"),
    diffToMarkdown(diff, { baseline: "plain-playwright", current: profileId }),
    "utf8",
  );

  console.log("compare done:", base);
  console.log("changed:", diff.changed, "fields:", diff.changes.length);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
