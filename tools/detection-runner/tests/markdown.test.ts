import { test } from "node:test";
import assert from "node:assert/strict";

import type { ReportDiff } from "../src/diff.js";
import { diffToMarkdown, reportToMarkdown } from "../src/exporters/markdown.js";
import type { DetectionReport } from "../src/report.js";

function sampleReport(): DetectionReport {
  return {
    schemaVersion: 1,
    profileId: "profile_123",
    runId: "2026-06-28T00-00-00-000Z",
    startedAt: "2026-06-28T00:00:00.000Z",
    finishedAt: "2026-06-28T00:00:05.000Z",
    serviceUrl: "http://127.0.0.1:17390",
    sdk: { name: "@intent-base/detection-runner", version: "0.1.0" },
    browser: {
      cdpEndpoint: "ws://127.0.0.1:9222/devtools/browser/abc",
      pid: 4242,
      userDataPath: "C:/profiles/123",
      browserLogPath: "C:/profiles/123/browser.log",
    },
    targets: [
      {
        targetId: "basic",
        kind: "local",
        url: "file:///basic.html",
        finalUrl: "file:///basic.html",
        title: "basic",
        screenshotPath: "screenshots/basic.png",
        data: { webdriver: false },
        console: [],
        errors: [],
        startedAt: "2026-06-28T00:00:00.000Z",
        finishedAt: "2026-06-28T00:00:01.000Z",
        durationMs: 1000,
      },
      {
        targetId: "browserscan",
        kind: "external",
        url: "https://www.browserscan.net/",
        finalUrl: "https://www.browserscan.net/",
        title: "BrowserScan",
        screenshotPath: "screenshots/browserscan.png",
        htmlPath: "html/browserscan.html",
        data: null,
        console: [],
        errors: ["navigation timeout"],
        startedAt: "2026-06-28T00:00:01.000Z",
        finishedAt: "2026-06-28T00:00:04.000Z",
        durationMs: 3000,
      },
    ],
    summary: {
      webdriver: false,
      userAgent: "Mozilla/5.0",
      languages: ["en-US"],
      timezone: "America/New_York",
      screen: { width: 1920, height: 1080 },
      hardwareConcurrency: 8,
      deviceMemory: 8,
      canvasHash: "abc123",
      audioHash: "def456",
      webrtcLocalIpLeak: false,
      errors: ["browserscan: navigation timeout"],
    },
    artifacts: {
      rootDir: "/reports/profile_123/run",
      screenshots: ["screenshots/basic.png", "screenshots/browserscan.png"],
      html: ["html/browserscan.html"],
    },
  };
}

test("reportToMarkdown renders header, summary, targets and errors", () => {
  const md = reportToMarkdown(sampleReport());
  assert.match(md, /# Detection report: profile_123/);
  assert.match(md, /navigator\.webdriver \| false/);
  assert.match(md, /America\/New_York/);
  assert.match(md, /browserscan \| external \| error \(1\)/);
  assert.match(md, /## Errors/);
  assert.match(md, /browserscan: navigation timeout/);
});

test("reportToMarkdown handles missing summary fields", () => {
  const report = sampleReport();
  report.summary = { errors: [] };
  const md = reportToMarkdown(report);
  assert.match(md, /navigator\.webdriver \| _n\/a_/);
  assert.doesNotMatch(md, /## Errors/);
});

test("diffToMarkdown lists changed fields", () => {
  const diff: ReportDiff = {
    baseline: "plain",
    current: "intent",
    changed: true,
    changes: [
      { path: "summary.webdriver", before: true, after: false },
      { path: "summary.timezone", before: "UTC", after: "America/New_York" },
    ],
  };
  const md = diffToMarkdown(diff);
  assert.match(md, /changed: yes/);
  assert.match(md, /summary\.webdriver \| true \| false/);
  assert.match(md, /summary\.timezone \| UTC \| America\/New_York/);
});

test("diffToMarkdown notes when nothing changed", () => {
  const diff: ReportDiff = {
    baseline: "a",
    current: "b",
    changed: false,
    changes: [],
  };
  const md = diffToMarkdown(diff);
  assert.match(md, /changed: no/);
  assert.match(md, /No differences/);
});
