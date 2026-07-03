/** Field-level diff between a baseline report and the current report. */

import { readFileSync } from "node:fs";

import type { DetectionReport, DetectionSummary } from "./report.js";

export interface ReportChange {
  path: string;
  before: unknown;
  after: unknown;
}

export interface ReportDiff {
  baseline: string;
  current: string;
  changed: boolean;
  changes: ReportChange[];
}

/** Summary fields compared by the diff, in stable order. */
const COMPARED_FIELDS: Array<keyof DetectionSummary> = [
  "webdriver",
  "userAgent",
  "languages",
  "timezone",
  "screen",
  "hardwareConcurrency",
  "deviceMemory",
  "canvasHash",
  "audioHash",
  "webrtcLocalIpLeak",
];

function stableEqual(a: unknown, b: unknown): boolean {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

export function diffSummaries(
  baseline: DetectionSummary,
  current: DetectionSummary,
  labels: { baseline: string; current: string },
): ReportDiff {
  const changes: ReportChange[] = [];
  for (const field of COMPARED_FIELDS) {
    const before = baseline[field];
    const after = current[field];
    if (!stableEqual(before, after)) {
      changes.push({ path: `summary.${field}`, before, after });
    }
  }
  return {
    baseline: labels.baseline,
    current: labels.current,
    changed: changes.length > 0,
    changes,
  };
}

export function diffReports(
  baseline: DetectionReport,
  current: DetectionReport,
): ReportDiff {
  return diffSummaries(baseline.summary, current.summary, {
    baseline: baseline.runId,
    current: current.runId,
  });
}

export function loadReport(filePath: string): DetectionReport {
  return JSON.parse(readFileSync(filePath, "utf8")) as DetectionReport;
}
