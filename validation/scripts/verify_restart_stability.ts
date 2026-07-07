/**
 * P0 hard-metric: same-Profile fingerprint stability across cold restarts.
 *
 * Each detection run launches the Profile and (via the runner's default
 * autoStop) fully stops it again, so running the suite N times is a real
 * stop -> relaunch cycle, not just N page loads in one browser. The persona is
 * seed-derived, so canvas/audio hashes and the base fingerprint fields must be
 * identical on every launch.
 *
 * Flow:
 *   for i in 1..runs:
 *     runDetection(profile, suite) -> capture canvas/audio hashes + base fields
 *   compare every run against run #1
 *
 * Usage:
 *   node dist/verify_restart_stability.js --profile <id>
 *       [--runs 2] [--suite canvas-audio-webrtc] [--service-url <url>]
 *       [--timeout-ms 60000] [--output <dir>]
 */

import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { runDetection } from "@intent-base/detection-runner";
import type { DetectionReport } from "@intent-base/detection-runner/report";
import type { Suite } from "@intent-base/detection-runner/pages";

import { artifactsDir, getFlag, requireProfileId, timestamp } from "./_util.js";

interface RunSample {
  runIndex: number;
  pid: number;
  canvasHash?: string;
  canvasDataUrlHash?: string;
  canvasBlobHash?: string;
  audioHash?: string;
  base: {
    webdriver?: boolean;
    userAgent?: string;
    languages?: string;
    timezone?: string;
    screen?: string;
    hardwareConcurrency?: number;
    deviceMemory?: number;
  };
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object"
    ? (value as Record<string, unknown>)
    : undefined;
}

/** Pull the canvas/audio sub-hashes from the canvas-audio-webrtc target. */
function canvasAudioDetail(report: DetectionReport): {
  canvasDataUrlHash?: string;
  canvasBlobHash?: string;
} {
  for (const target of report.targets) {
    const data = asRecord(target.data);
    const canvas = asRecord(data?.canvas);
    if (canvas) {
      return {
        canvasDataUrlHash:
          typeof canvas.dataUrlHash === "string" ? canvas.dataUrlHash : undefined,
        canvasBlobHash:
          typeof canvas.blobHash === "string" ? canvas.blobHash : undefined,
      };
    }
  }
  return {};
}

function sampleFromReport(report: DetectionReport, runIndex: number): RunSample {
  const s = report.summary;
  const detail = canvasAudioDetail(report);
  return {
    runIndex,
    pid: report.browser.pid,
    canvasHash: s.canvasHash,
    canvasDataUrlHash: detail.canvasDataUrlHash,
    canvasBlobHash: detail.canvasBlobHash,
    audioHash: s.audioHash,
    base: {
      webdriver: s.webdriver,
      userAgent: s.userAgent,
      languages: s.languages ? s.languages.join(",") : undefined,
      timezone: s.timezone,
      screen: s.screen !== undefined ? JSON.stringify(s.screen) : undefined,
      hardwareConcurrency: s.hardwareConcurrency,
      deviceMemory: s.deviceMemory,
    },
  };
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const profileId = requireProfileId(args);
  const serviceUrl = getFlag(args, "service-url");
  const suite = (getFlag(args, "suite") ?? "canvas-audio-webrtc") as Suite;
  const timeoutMs = Number.parseInt(getFlag(args, "timeout-ms") ?? "60000", 10);
  const runs = Math.max(2, Number.parseInt(getFlag(args, "runs") ?? "2", 10));

  const outDir =
    getFlag(args, "output") ??
    path.join(artifactsDir(import.meta.url), "restart", timestamp());
  mkdirSync(outDir, { recursive: true });

  const samples: RunSample[] = [];
  for (let i = 1; i <= runs; i += 1) {
    const runDir = path.join(outDir, `run-${i}`);
    console.log(`[${i}/${runs}] cold-launch detection ->`, runDir);
    const { report } = await runDetection({
      profileId,
      serviceUrl,
      outputDir: runDir,
      suite,
      timeoutMs,
      screenshot: true,
      keepOpen: false,
      urls: [],
      presets: [],
    });
    samples.push(sampleFromReport(report, i));
  }

  const first = samples[0];
  const canvasHashStable = samples.every((s) => s.canvasHash === first.canvasHash);
  const audioHashStable = samples.every((s) => s.audioHash === first.audioHash);
  const baseFieldsStable = samples.every(
    (s) => JSON.stringify(s.base) === JSON.stringify(first.base),
  );
  const canvasDetailStable = samples.every(
    (s) =>
      s.canvasDataUrlHash === first.canvasDataUrlHash &&
      s.canvasBlobHash === first.canvasBlobHash,
  );

  const result = {
    profileId,
    suite,
    runs,
    samples,
    canvasHashStable,
    canvasDetailStable,
    audioHashStable,
    baseFieldsStable,
    stable:
      canvasHashStable &&
      audioHashStable &&
      baseFieldsStable &&
      canvasDetailStable,
    checkedAt: new Date().toISOString(),
  };

  const outPath = path.join(outDir, "result.json");
  writeFileSync(outPath, JSON.stringify(result, null, 2), "utf8");
  console.log("wrote", outPath);
  console.log(JSON.stringify(result, null, 2));

  if (!result.stable) {
    process.exitCode = 2;
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
