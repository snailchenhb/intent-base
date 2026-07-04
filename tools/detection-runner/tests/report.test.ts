import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { ArtifactWriter } from "../src/artifacts.js";
import { buildSummary, writeReport, type DetectionReport } from "../src/report.js";
import type { PageCollectionResult } from "../src/collect.js";

function result(overrides: Partial<PageCollectionResult>): PageCollectionResult {
  return {
    targetId: "x",
    kind: "local",
    url: "file://x",
    finalUrl: "file://x",
    title: "",
    data: null,
    console: [],
    errors: [],
    startedAt: "t0",
    finishedAt: "t1",
    durationMs: 1,
    ...overrides,
  };
}

test("buildSummary merges basic + canvas/audio/webrtc data", () => {
  const summary = buildSummary([
    result({
      targetId: "basic",
      data: {
        webdriver: false,
        userAgent: "UA",
        languages: ["en-US"],
        timezone: "America/New_York",
        screen: { width: 1920 },
        hardwareConcurrency: 8,
        deviceMemory: 8,
      },
    }),
    result({
      targetId: "canvas-audio-webrtc",
      data: {
        canvas: { imageDataHash: "abc" },
        audio: { channelHash: "def" },
        webrtc: { localIpLeak: false },
      },
    }),
  ]);

  assert.equal(summary.webdriver, false);
  assert.equal(summary.userAgent, "UA");
  assert.deepEqual(summary.languages, ["en-US"]);
  assert.equal(summary.timezone, "America/New_York");
  assert.equal(summary.hardwareConcurrency, 8);
  assert.equal(summary.canvasHash, "abc");
  assert.equal(summary.audioHash, "def");
  assert.equal(summary.webrtcLocalIpLeak, false);
  assert.deepEqual(summary.errors, []);
});

test("buildSummary collects per-target errors with prefixes", () => {
  const summary = buildSummary([
    result({ targetId: "external-0", errors: ["timeout"] }),
  ]);
  assert.deepEqual(summary.errors, ["external-0: timeout"]);
});

test("writeReport writes report.json and summary.json", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "idr-report-"));
  try {
    const artifacts = new ArtifactWriter(dir);
    artifacts.ensure();
    const report: DetectionReport = {
      schemaVersion: 1,
      profileId: "p1",
      runId: "run1",
      startedAt: "t0",
      finishedAt: "t1",
      serviceUrl: "http://127.0.0.1:17390",
      sdk: { name: "@intent-base/detection-runner", version: "0.1.0" },
      browser: {
        cdpEndpoint: "ws://x",
        pid: 1,
        userDataPath: "u",
        browserLogPath: "l",
      },
      targets: [],
      summary: { errors: [] },
      artifacts: { rootDir: dir, screenshots: [], html: [] },
    };
    const reportPath = writeReport(artifacts, report);
    const roundtrip = JSON.parse(readFileSync(reportPath, "utf8"));
    assert.equal(roundtrip.profileId, "p1");
    const summary = JSON.parse(
      readFileSync(path.join(dir, "summary.json"), "utf8"),
    );
    assert.deepEqual(summary.errors, []);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
