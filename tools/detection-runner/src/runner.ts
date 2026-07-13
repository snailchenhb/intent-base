/**
 * Detection run orchestration: launch a Profile via the Node SDK, run each
 * target, write artifacts, optionally diff against a baseline, and tear down.
 *
 * A failing target never aborts the run; its error is recorded and a partial
 * report is still written.
 */

import { ArtifactWriter, defaultRunDir } from "./artifacts.js";
import {
  collectTarget,
  type PageCollectionResult,
  type PageLike,
} from "./collect.js";
import { diffReports, loadReport, type ReportDiff } from "./diff.js";
import { diffToMarkdown, reportToMarkdown } from "./exporters/markdown.js";
import { resolveTargets, defaultDetectionPagesDir, type Suite } from "./pages.js";
import {
  acquireFreshPage,
  isDetachedFrameError,
  resultHasDetachedError,
  stabilizePage,
} from "./pageLifecycle.js";
import {
  buildSummary,
  writeReport,
  type DetectionReport,
} from "./report.js";
import {
  startDetectionPagesServer,
  stopDetectionPagesServer,
} from "./staticServer.js";
import { loadPersona } from "./persona.js";
import { enrichProbeData } from "./targetAsserts.js";

export const RUNNER_VERSION = "0.1.0";

export interface RunOptions {
  profileId: string;
  serviceUrl?: string;
  outputDir?: string;
  suite: Suite;
  urls?: string[];
  presets?: string[];
  timeoutMs: number;
  screenshot: boolean;
  diffAgainst?: string;
  keepOpen: boolean;
  detectionPagesDir?: string;
  reportsRoot?: string;
  /** Extra fields merged into meta.json (PR6 weekly / dashboard). */
  meta?: Record<string, unknown>;
}

export interface LaunchResultLike {
  metadata: {
    profileId: string;
    cdpEndpoint: string;
    pid: number;
    userDataPath: string;
    browserLogPath: string;
  };
  page: PageLike;
  browser?: { pages(): Promise<PageLike[]> };
  context?: { newPage(): Promise<PageLike> };
  close(): Promise<void>;
}

export type Launcher = (
  profileId: string,
  options: { serviceUrl?: string; timeoutMs?: number; autoStop?: boolean },
) => Promise<LaunchResultLike>;

export interface RunDeps {
  launch?: Launcher;
}

export interface RunResult {
  report: DetectionReport;
  reportPath: string;
  diff?: ReportDiff;
  diffPath?: string;
}

// Loaded via a non-literal specifier so the runner typechecks without the SDK
// linked into node_modules; at runtime the workspace package resolves normally.
async function defaultLaunch(
  profileId: string,
  options: { serviceUrl?: string; timeoutMs?: number; autoStop?: boolean },
): Promise<LaunchResultLike> {
  const moduleName = "@intent-base/sdk/puppeteer";
  const sdk: any = await import(moduleName);
  return sdk.launchProfileWithPuppeteer(
    profileId,
    options,
  ) as Promise<LaunchResultLike>;
}

function reuseLaunchPage(launch: LaunchResultLike): PageLike {
  // Reuse the Profile's default tab. Extra tabs increase CDP surface area and
  // can trigger device-metrics emulation on persona-bound debug Chromium.
  return launch.page;
}

export async function runDetection(
  options: RunOptions,
  deps: RunDeps = {},
): Promise<RunResult> {
  const launch = deps.launch ?? defaultLaunch;

  const startedAtDate = new Date();
  const startedAt = startedAtDate.toISOString();
  const runId = startedAt.replace(/[:.]/g, "-");
  const rootDir =
    options.outputDir ??
    defaultRunDir(options.profileId, startedAt, options.reportsRoot);

  const artifacts = new ArtifactWriter(rootDir);
  artifacts.ensure();

  const launched = await launch(options.profileId, {
    serviceUrl: options.serviceUrl,
    timeoutMs: options.timeoutMs,
    // Stop the Profile on close() (unless kept open) so the browser process and
    // its lock are released for subsequent runs; connectOverCDP's close() alone
    // only disconnects and would leave the Profile PROFILE_ALREADY_RUNNING.
    autoStop: !options.keepOpen,
  });

  const pagesDir = options.detectionPagesDir ?? defaultDetectionPagesDir();
  const staticServer = await startDetectionPagesServer(pagesDir);
  const persona = loadPersona(options.profileId);

  const targets = resolveTargets({
    suite: options.suite,
    urls: options.urls,
    presets: options.presets,
    timeoutMs: options.timeoutMs,
    detectionPagesDir: pagesDir,
    localPagesBaseUrl: staticServer.baseUrl,
  });

  const results: PageCollectionResult[] = [];
  try {
    let page = reuseLaunchPage(launched);
    try {
      await stabilizePage(page);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      if (isDetachedFrameError(message)) {
        page = await acquireFreshPage(launched);
      } else {
        throw err;
      }
    }

    for (const target of targets) {
      let result = await collectTarget(page, target, artifacts, {
        screenshot: options.screenshot,
      });

      if (resultHasDetachedError(result.errors)) {
        try {
          page = await acquireFreshPage(launched);
          result = await collectTarget(page, target, artifacts, {
            screenshot: options.screenshot,
          });
        } catch (retryErr) {
          if (result.data === null) {
            result.errors.push(
              retryErr instanceof Error ? retryErr.message : String(retryErr),
            );
          }
        }
      }

      if (result.data !== null && target.kind === "local" && persona) {
        result = {
          ...result,
          data: enrichProbeData(target.id, result.data, persona),
        };
      }

      results.push(result);
    }
  } finally {
    try {
      await stopDetectionPagesServer(staticServer.server);
    } catch {
      // best effort
    }
    if (!options.keepOpen) {
      try {
        await launched.close();
      } catch {
        // best effort
      }
    }
  }

  const finishedAt = new Date().toISOString();
  const report: DetectionReport = {
    schemaVersion: 1,
    profileId: options.profileId,
    runId,
    startedAt,
    finishedAt,
    serviceUrl: options.serviceUrl ?? "",
    sdk: { name: "@intent-base/detection-runner", version: RUNNER_VERSION },
    browser: {
      cdpEndpoint: launched.metadata.cdpEndpoint,
      pid: launched.metadata.pid,
      userDataPath: launched.metadata.userDataPath,
      browserLogPath: launched.metadata.browserLogPath,
    },
    targets: results,
    summary: buildSummary(results),
    artifacts: {
      rootDir: artifacts.rootDir,
      screenshots: artifacts.screenshotList,
      html: artifacts.htmlList,
    },
  };

  const reportPath = writeReport(artifacts, report);
  artifacts.writeTextFile("summary.md", reportToMarkdown(report));

  artifacts.writeJsonFile("meta.json", {
    suite: options.suite,
    presets: options.presets ?? [],
    preset: options.presets?.[0] ?? null,
    profileId: options.profileId,
    createdAt: startedAt,
    ...(options.meta ?? {}),
  });

  let diff: ReportDiff | undefined;
  let diffPath: string | undefined;
  if (options.diffAgainst) {
    const baseline = loadReport(options.diffAgainst);
    diff = diffReports(baseline, report);
    diffPath = artifacts.writeJsonFile("diff.json", diff);
    artifacts.writeTextFile("diff.md", diffToMarkdown(diff));
  }

  return { report, reportPath, diff, diffPath };
}
