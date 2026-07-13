/** Detection report schema plus summary derivation and writers. */

import type { ArtifactWriter } from "./artifacts.js";
import type { PageCollectionResult } from "./collect.js";

export interface GateResult {
  name: string;
  ok: boolean;
  actual?: unknown;
  expected?: unknown;
}

export interface DetectionSummary {
  webdriver?: boolean;
  userAgent?: string;
  languages?: string[];
  timezone?: string;
  screen?: unknown;
  hardwareConcurrency?: number;
  deviceMemory?: number;
  canvasHash?: string;
  audioHash?: string;
  webrtcLocalIpLeak?: boolean;
  errors: string[];
  gates?: GateResult[];
}

export interface DetectionReport {
  schemaVersion: 1;
  profileId: string;
  runId: string;
  startedAt: string;
  finishedAt: string;
  serviceUrl: string;
  sdk: {
    name: "@intent-base/detection-runner";
    version: string;
  };
  browser: {
    cdpEndpoint: string;
    pid: number;
    userDataPath: string;
    browserLogPath: string;
  };
  targets: PageCollectionResult[];
  summary: DetectionSummary;
  artifacts: {
    rootDir: string;
    screenshots: string[];
    html: string[];
  };
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object"
    ? (value as Record<string, unknown>)
    : undefined;
}

/** Derive the flat summary from the per-target collection data. */
export function buildSummary(targets: PageCollectionResult[]): DetectionSummary {
  const summary: DetectionSummary = { errors: [] };

  for (const target of targets) {
    for (const e of target.errors) {
      summary.errors.push(`${target.targetId}: ${e}`);
    }

    const data = asRecord(target.data);
    if (!data) continue;

    if (typeof data.webdriver === "boolean") summary.webdriver = data.webdriver;
    if (typeof data.userAgent === "string") summary.userAgent = data.userAgent;
    if (Array.isArray(data.languages))
      summary.languages = data.languages as string[];
    if (typeof data.timezone === "string") summary.timezone = data.timezone;
    if (data.screen !== undefined) summary.screen = data.screen;
    if (typeof data.hardwareConcurrency === "number")
      summary.hardwareConcurrency = data.hardwareConcurrency;
    if (typeof data.deviceMemory === "number")
      summary.deviceMemory = data.deviceMemory;

    const canvas = asRecord(data.canvas);
    if (canvas && typeof canvas.imageDataHash === "string") {
      summary.canvasHash = canvas.imageDataHash;
    }

    const audio = asRecord(data.audio);
    if (audio && typeof audio.channelHash === "string") {
      summary.audioHash = audio.channelHash;
    }

    const webrtc = asRecord(data.webrtc);
    if (webrtc && typeof webrtc.localIpLeak === "boolean") {
      summary.webrtcLocalIpLeak = webrtc.localIpLeak;
    }

    const derived = asRecord(data.derived);
    if (derived && Array.isArray(derived.gates)) {
      summary.gates = (summary.gates ?? []).concat(
        derived.gates as GateResult[],
      );
    }
  }

  return summary;
}

/** Write report.json and summary.json; returns the report.json absolute path. */
export function writeReport(
  artifacts: ArtifactWriter,
  report: DetectionReport,
): string {
  artifacts.writeJsonFile("summary.json", report.summary);
  return artifacts.writeJsonFile("report.json", report);
}
