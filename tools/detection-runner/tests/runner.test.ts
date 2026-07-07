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
  private probeGotoCount = 0;
  closed = false;

  constructor(evalResults: unknown[] = []) {
    this.evalQueue = [...evalResults];
  }

  async goto(url: string): Promise<unknown> {
    if (url === "about:blank") {
      return null;
    }
    if (this.gotoThrows && this.probeGotoCount++ === 0) {
      throw new Error("nav failed");
    }
    return null;
  }

  isClosed(): boolean {
    return this.closed;
  }

  async evaluate<T = unknown>(): Promise<T> {
    if (this.evalQueue.length > 0) {
      return this.evalQueue.shift() as T;
    }
    return true as T;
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

  removeAllListeners(): void {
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
    browser: {
      pages: async () => pages.filter((page) => !page.closed),
    },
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

function allLocalSuitePage(): FakePage {
  const basicData = {
    webdriver: false,
    userAgent: "UA",
    timezone: "America/New_York",
  };
  const cavData = {
    canvas: { imageDataHash: "abc" },
    audio: { channelHash: "def" },
    webrtc: { localIpLeak: false },
  };
  const queue: unknown[] = [];
  for (let i = 0; i < 7; i++) {
    queue.push(true);
    if (i === 0) queue.push(basicData);
    else if (i === 1) queue.push(cavData);
    else queue.push({});
  }
  return new FakePage(queue);
}

test("runDetection writes a report with all local targets", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "idr-run-"));
  try {
    const fake = fakeLauncher([allLocalSuitePage()]);

    const { report, reportPath } = await runDetection(baseOptions(dir), {
      launch: fake.launcher,
    });

    assert.equal(report.targets.length, 7);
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
    const page = allLocalSuitePage();
    page.gotoThrows = true;
    const fake = fakeLauncher([page]);

    const { report } = await runDetection(baseOptions(dir), {
      launch: fake.launcher,
    });

    assert.equal(report.targets.length, 7);
    const basicResult = report.targets.find((t) => t.targetId === "basic");
    assert.ok(basicResult);
    assert.ok(basicResult!.errors.length > 0);
    assert.ok(report.summary.errors.some((e) => e.startsWith("basic:")));
    assert.equal(report.summary.canvasHash, "abc");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("detached frame on first target is recovered via a fresh page", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "idr-run-"));
  try {
    class DetachedOncePage extends FakePage {
      private probeNavCount = 0;

      override async goto(url: string): Promise<unknown> {
        if (url === "about:blank") {
          return null;
        }
        if (this.probeNavCount++ === 0) {
          this.closed = true;
          throw new Error("Navigating frame was detached");
        }
        return super.goto(url);
      }
    }

    const fresh = allLocalSuitePage();
    const fake = fakeLauncher([new DetachedOncePage(), fresh]);

    const { report } = await runDetection(baseOptions(dir), {
      launch: fake.launcher,
    });

    const basicResult = report.targets.find((t) => t.targetId === "basic");
    assert.ok(basicResult);
    assert.equal((basicResult!.data as { userAgent?: string }).userAgent, "UA");
    assert.equal(report.summary.userAgent, "UA");
    assert.equal(
      report.summary.errors.filter((e) => /detached/i.test(e)).length,
      0,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("--keep-open leaves the browser connection open", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), "idr-run-"));
  try {
    const fake = fakeLauncher([
      new FakePage(Array.from({ length: 14 }, () => false)),
    ]);
    await runDetection({ ...baseOptions(dir), keepOpen: true }, {
      launch: fake.launcher,
    });
    assert.equal(fake.closed(), false);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
