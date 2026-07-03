import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import {
  diffReports,
  diffSummaries,
  loadReport,
  type ReportDiff,
} from "../src/diff.js";
import type { DetectionReport, DetectionSummary } from "../src/report.js";

function summary(overrides: Partial<DetectionSummary> = {}): DetectionSummary {
  return {
    webdriver: false,
    userAgent: "UA",
    languages: ["en-US"],
    timezone: "America/New_York",
    canvasHash: "abc",
    audioHash: "def",
    webrtcLocalIpLeak: false,
    errors: [],
    ...overrides,
  };
}

test("identical summaries produce no change", () => {
  const diff: ReportDiff = diffSummaries(summary(), summary(), {
    baseline: "a",
    current: "b",
  });
  assert.equal(diff.changed, false);
  assert.deepEqual(diff.changes, []);
});

test("changed canvas hash is detected", () => {
  const diff = diffSummaries(summary(), summary({ canvasHash: "zzz" }), {
    baseline: "a",
    current: "b",
  });
  assert.equal(diff.changed, true);
  assert.equal(diff.changes.length, 1);
  assert.equal(diff.changes[0].path, "summary.canvasHash");
  assert.equal(diff.changes[0].before, "abc");
  assert.equal(diff.changes[0].after, "zzz");
});

test("webrtc leak flip is detected", () => {
  const diff = diffSummaries(summary(), summary({ webrtcLocalIpLeak: true }), {
    baseline: "a",
    current: "b",
  });
  assert.equal(diff.changed, true);
  assert.equal(diff.changes[0].path, "summary.webrtcLocalIpLeak");
});

test("diffReports uses runIds as labels and loadReport round-trips", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "idr-diff-"));
  try {
    const baseline: DetectionReport = {
      schemaVersion: 1,
      profileId: "p1",
      runId: "baseline-run",
      startedAt: "t0",
      finishedAt: "t1",
      serviceUrl: "",
      sdk: { name: "@intent-base/detection-runner", version: "0.1.0" },
      browser: { cdpEndpoint: "ws", pid: 1, userDataPath: "u", browserLogPath: "l" },
      targets: [],
      summary: summary(),
      artifacts: { rootDir: dir, screenshots: [], html: [] },
    };
    const file = path.join(dir, "report.json");
    writeFileSync(file, JSON.stringify(baseline), "utf8");

    const loaded = loadReport(file);
    const current: DetectionReport = {
      ...loaded,
      runId: "current-run",
      summary: summary({ timezone: "Europe/Paris" }),
    };
    const diff = diffReports(loaded, current);
    assert.equal(diff.baseline, "baseline-run");
    assert.equal(diff.current, "current-run");
    assert.equal(diff.changed, true);
    assert.equal(diff.changes[0].path, "summary.timezone");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
