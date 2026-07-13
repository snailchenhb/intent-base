/**
 * Collect the P0 external detection sites (BrowserScan / CreepJS / bot.sannysoft)
 * through an intent-base Profile, archiving screenshots + HTML, and emit a
 * human review checklist.
 *
 * Output:
 *   validation/artifacts/external-sites/<timestamp>/
 *     report.json, summary.md
 *     screenshots/*.png
 *     html/*.html
 *     manual_review.md
 *
 * Usage:
 *   node dist/collect_external_sites.js --profile <id>
 *       [--service-url <url>] [--suite basic] [--timeout-ms 60000] [--output <dir>]
 */

import { writeFileSync } from "node:fs";
import path from "node:path";

import { runDetection } from "@intent-base/detection-runner";
import type { Suite } from "@intent-base/detection-runner/pages";

import { artifactsDir, getFlag, requireProfileId, timestamp } from "./_util.js";

function manualReview(targets: { targetId: string; kind: string; finalUrl: string; screenshotPath?: string; htmlPath?: string; errors: string[] }[]): string {
  const lines: string[] = [];
  lines.push("# External detection sites — manual review");
  lines.push("");
  lines.push(
    "Inspect each archived screenshot/HTML and record findings. Classify any",
  );
  lines.push("failure with `validation/failure_taxonomy.md`.");
  lines.push("");
  lines.push("| reviewed | site | status | screenshot | html | notes |");
  lines.push("| --- | --- | --- | --- | --- | --- |");
  for (const t of targets.filter((x) => x.kind === "external")) {
    const status = t.errors.length === 0 ? "loaded" : `error (${t.errors.length})`;
    lines.push(
      `| [ ] | ${t.targetId} | ${status} | ${t.screenshotPath ?? "-"} | ` +
        `${t.htmlPath ?? "-"} | |`,
    );
  }
  lines.push("");
  lines.push("## Things to check");
  lines.push("");
  lines.push("- BrowserScan: bot score, WebRTC leak, timezone vs persona.");
  lines.push("- CreepJS: trust score, lies, workers/canvas/audio consistency.");
  lines.push("- bot.sannysoft: all rows green (no red WebDriver/Chrome flags).");
  return lines.join("\n");
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const profileId = requireProfileId(args);
  const serviceUrl = getFlag(args, "service-url");
  const suite = (getFlag(args, "suite") ?? "basic") as Suite;
  const preset = getFlag(args, "preset") ?? "p0-external";
  const timeoutMs = Number.parseInt(getFlag(args, "timeout-ms") ?? "60000", 10);

  const outDir =
    getFlag(args, "output") ??
    path.join(artifactsDir(import.meta.url), "external-sites", timestamp());

  console.log("collecting external sites ->", outDir);
  const { report } = await runDetection({
    profileId,
    serviceUrl,
    outputDir: outDir,
    suite,
    presets: [preset],
    urls: [],
    timeoutMs,
    screenshot: true,
    keepOpen: false,
  });

  const reviewPath = path.join(outDir, "manual_review.md");
  writeFileSync(reviewPath, manualReview(report.targets), "utf8");
  console.log("wrote", reviewPath);

  const external = report.targets.filter((t) => t.kind === "external");
  const failed = external.filter((t) => t.errors.length > 0).map((t) => t.targetId);
  console.log(
    `external sites: ${external.length}, with errors: ${failed.length}`,
    failed.length ? `(${failed.join(", ")})` : "",
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
