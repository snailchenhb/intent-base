import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { runDetection, type Launcher, type RunOptions } from "../src/runner.js";
import type { PageLike } from "../src/collect.js";

class FakePage implements PageLike {
  private readonly evalQueue: unknown[];
  gotoThrows = false;

  constructor(evalResults: unknown[] = []) {
    this.evalQueue = [...evalResults];
  }

  async goto(): Promise<unknown> {
    if (this.gotoThrows) throw new Error("nav failed");
    return null;
  }

  async evaluate<T = unknown>(): Promise<T> {
    return this.evalQueue.shift() as T;
  }

  async screenshot(): Promise<unknown> {
    return null;
  }

  async content(): Promise<string> {
    return "<html></html>";
  }

  async title(): Promise<string> {
    return "Title";
  }

  url(): string {
    return "file://final";
  }

  on(): void {
    /* no-op */
  }
}

interface FakeLaunch {
  launcher: Launcher;
  closed: () => boolean;
}

function fakeLauncher(pages: FakePage[]): FakeLaunch {
  let idx = 0;
  let closed = false;
  const launched = {
    metadata: {
      profileId: "profile_123",
      cdpEndpoint: "ws://127.0.0.1:1/devtools/browser/x",
      pid: 4242,
      userDataPath: "u",
      browserLogPath: "l",
    },
    page: pages[0],
    context: {
      newPage: async () => pages[idx++] ?? new FakePage(),
    },
    close: async () => {
      closed = true;
    },
  };
  return {
    launcher: async () => launched,
    closed: () => closed,
  };
}

function baseOptions(outputDir: string): RunOptions {
  return {
    profileId: "profile_123",
    serviceUrl: "http://127.0.0.1:17390",
    outputDir,
    suite: "all",
    urls: [],
    timeoutMs: 5000,
    screenshot: false,
    keepOpen: false,
  };
}

test("runDetection writes a report with both local targets", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "idr-run-"));
  try {
    const basic = new FakePage([
      true,
      { webdriver: false, userAgent: "UA", timezone: "America/New_York" },
    ]);
    const cav = new FakePage([
      true,
      { canvas: { imageDataHash: "abc" }, audio: { channelHash: "def" }, webrtc: { localIpLeak: false } },
    ]);
    const fake = fakeLauncher([basic, cav]);

    const { report, reportPath } = await runDetection(baseOptions(dir), {
      launch: fake.launcher,
    });

    assert.equal(report.targets.length, 2);
    assert.equal(report.summary.userAgent, "UA");
    assert.equal(report.summary.canvasHash, "abc");
    assert.equal(report.browser.pid, 4242);
    assert.ok(existsSync(reportPath));
    const onDisk = JSON.parse(readFileSync(reportPath, "utf8"));
    assert.equal(onDisk.profileId, "profile_123");
    assert.equal(fake.closed(), true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a failing target still produces a partial report", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "idr-run-"));
  try {
    const basic = new FakePage();
    basic.gotoThrows = true;
    const cav = new FakePage([
      true,
      { canvas: { imageDataHash: "abc" } },
    ]);
    const fake = fakeLauncher([basic, cav]);

    const { report } = await runDetection(baseOptions(dir), {
      launch: fake.launcher,
    });

    assert.equal(report.targets.length, 2);
    const basicResult = report.targets.find((t) => t.targetId === "basic");
    assert.ok(basicResult);
    assert.ok(basicResult!.errors.length > 0);
    assert.ok(report.summary.errors.some((e) => e.startsWith("basic:")));
    assert.equal(report.summary.canvasHash, "abc");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("--keep-open leaves the browser connection open", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "idr-run-"));
  try {
    const fake = fakeLauncher([
      new FakePage([false, {}]),
      new FakePage([false, {}]),
    ]);
    await runDetection({ ...baseOptions(dir), keepOpen: true }, {
      launch: fake.launcher,
    });
    assert.equal(fake.closed(), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
