/**
 * Per-target collection: navigate, run the in-page collector (or a fallback),
 * capture a screenshot, save console/pageerror, and snapshot external HTML.
 *
 * `page` is a Playwright Page (typed as a minimal structural interface so the
 * runner does not hard-depend on Playwright's types and tests can pass fakes).
 */

import type { ArtifactWriter } from "./artifacts.js";
import type { DetectionTarget, WaitUntil } from "./pages.js";

export interface PageLike {
  goto(url: string, options?: unknown): Promise<unknown>;
  evaluate<T = unknown>(fn: () => T | Promise<T>): Promise<T>;
  waitForFunction?(
    fn: () => boolean,
    options?: { timeout?: number },
  ): Promise<unknown>;
  screenshot(options: { path: string; fullPage?: boolean }): Promise<unknown>;
  content(): Promise<string>;
  title(): Promise<string>;
  url(): string;
  isClosed?(): boolean;
  on(event: string, handler: (arg: unknown) => void): void;
  removeAllListeners?(event?: string): void;
}

/** Bot-detection sites intentionally call native APIs with no args to probe toString. */
export function isNoisePageError(message: string): boolean {
  return /Failed to execute '(sendBeacon|getUserMedia)' on 'Navigator'/.test(
    message,
  );
}

/** True when collection failed or left a serious error (ignoring known site noise). */
export function targetCollectionFailed(result: PageCollectionResult): boolean {
  if (result.data === null) return true;
  return result.errors.some(
    (e) =>
      !isNoisePageError(e) &&
      !e.startsWith("fullPage screenshot failed, used viewport fallback"),
  );
}

function detachPageListeners(page: PageLike): void {
  page.removeAllListeners?.("console");
  page.removeAllListeners?.("pageerror");
}

export interface PageCollectionResult {
  targetId: string;
  kind: "local" | "external";
  url: string;
  finalUrl: string;
  title: string;
  screenshotPath?: string;
  htmlPath?: string;
  rawPath?: string;
  data: unknown;
  console: string[];
  errors: string[];
  startedAt: string;
  finishedAt: string;
  durationMs: number;
}

// The two collector functions below are serialized by Playwright and executed
// in the page, so they must use browser globals at runtime. They are written
// against `globalThis` (cast to any) so they also type-check in the Node build
// where the DOM lib is intentionally absent.

/** Collector evaluated in the page when `window.__intentBaseCollect` exists. */
function inPageCollector(): unknown {
  const collector = (globalThis as any).__intentBaseCollect;
  if (typeof collector === "function") {
    return collector();
  }
  return null;
}

/** Fallback fingerprint snapshot for pages without a collector. */
function fallbackCollector(): unknown {
  const g = globalThis as any;
  const nav = g.navigator;
  const scr = g.screen;
  return {
    userAgent: nav.userAgent,
    webdriver: nav.webdriver,
    languages: Array.from(nav.languages ?? []),
    language: nav.language,
    platform: nav.platform,
    timezone: g.Intl.DateTimeFormat().resolvedOptions().timeZone,
    hardwareConcurrency: nav.hardwareConcurrency,
    deviceMemory: nav.deviceMemory,
    screen: {
      width: scr.width,
      height: scr.height,
      availWidth: scr.availWidth,
      availHeight: scr.availHeight,
      dpr: g.devicePixelRatio,
    },
  };
}

/** Playwright removed `networkidle`; map legacy presets to `load`. */
export function resolveWaitUntil(raw: WaitUntil | undefined): WaitUntil {
  const value = raw ?? "load";
  if (value === "networkidle") {
    process.stderr.write(
      "[detection-runner] waitUntil=networkidle is deprecated; using load instead\n",
    );
    return "load";
  }
  return value;
}

/** Wait until BrowserScan main panel fields are populated (not `.` placeholders). */
function browserscanReadyProbe(): boolean {
  const g = globalThis as { document?: { body?: { innerText?: string } } };
  const text = g.document?.body?.innerText ?? "";
  // Static labels like "Browser" / "Platform" exist before async checks finish.
  const hasBrowserValue =
    /Chrome\/\d+/i.test(text) ||
    (/Browser[\s\S]{0,60}(Windows|Mac|Linux|Android|Chrome)/i.test(text) &&
      !/Browser[\s\n]+\.\.\./i.test(text));
  const hasPlatformValue =
    /Platform[\s\S]{0,60}(Windows|Mac|Linux|Android)/i.test(text) &&
    !/Platform[\s\n]+\.\.\./i.test(text);
  const hasHardwareSection =
    /\d+\s*cores?/i.test(text) ||
    /Memory[\s\S]{0,24}\d+\s*GB/i.test(text);
  return hasBrowserValue || hasPlatformValue || hasHardwareSection;
}

async function waitForExternalReadiness(
  page: PageLike,
  target: DetectionTarget,
): Promise<string | null> {
  if (typeof page.waitForFunction !== "function") {
    return null;
  }
  const timeout = target.readinessTimeoutMs ?? 60_000;
  if (target.id === "browserscan") {
    try {
      await page.waitForFunction(browserscanReadyProbe, { timeout });
      return null;
    } catch (err) {
      return `browserscan readiness probe timed out after ${timeout}ms: ${String(err)}`;
    }
  }
  if (target.id === "creepjs") {
    try {
      await page.waitForFunction(() => {
        const g = globalThis as unknown as {
          document?: { body?: { innerText?: string } };
        };
        const text = g.document?.body?.innerText ?? "";
        const hasFpId = /FP ID:[\s\S]{32,}/i.test(text);
        const core = [
          "WebGL",
          "Canvas 2d",
          "Audio",
          "Fonts",
          "Worker",
          "Screen",
        ];
        const sectionsReady = core.every((title) =>
          new RegExp(`${title}[\\s\\S]{0,120}[a-f0-9]{8}`, "i").test(text),
        );
        return hasFpId && sectionsReady;
      }, { timeout });
      return null;
    } catch (err) {
      return `creepjs readiness probe timed out after ${timeout}ms: ${String(err)}`;
    }
  }
  return null;
}

export async function collectTarget(
  page: PageLike,
  target: DetectionTarget,
  artifacts: ArtifactWriter,
  options: { screenshot?: boolean } = {},
): Promise<PageCollectionResult> {
  const startedAt = new Date().toISOString();
  const start = Date.now();
  const consoleLines: string[] = [];
  const errors: string[] = [];

  const onConsole = (msg: unknown) => {
    try {
      const m = msg as { type?: () => string; text?: () => string };
      const type = typeof m.type === "function" ? m.type() : "log";
      const text = typeof m.text === "function" ? m.text() : String(msg);
      consoleLines.push(`[${type}] ${text}`);
    } catch {
      consoleLines.push(String(msg));
    }
  };
  const onPageError = (err: unknown) => {
    errors.push(err instanceof Error ? err.message : String(err));
  };

  page.on("console", onConsole);
  page.on("pageerror", onPageError);

  let data: unknown = null;
  let title = "";
  let finalUrl = target.url;
  let screenshotPath: string | undefined;
  let htmlPath: string | undefined;
  let rawPath: string | undefined;

  try {
    await page.goto(target.url, {
      waitUntil: resolveWaitUntil(target.waitUntil),
      timeout: target.timeoutMs,
    });
    finalUrl = page.url();

    if (target.waitAfterLoadMs && target.waitAfterLoadMs > 0) {
      await new Promise((resolve) =>
        setTimeout(resolve, target.waitAfterLoadMs),
      );
    }

    const readinessErr = await waitForExternalReadiness(page, target);
    if (readinessErr) {
      errors.push(readinessErr);
    }

    const hasCollector = await page.evaluate(
      () =>
        typeof (
          globalThis as unknown as { __intentBaseCollect?: unknown }
        ).__intentBaseCollect === "function",
    );
    data = hasCollector
      ? await page.evaluate(inPageCollector)
      : await page.evaluate(fallbackCollector);

    try {
      title = await page.title();
    } catch {
      title = "";
    }

    rawPath = artifacts.writeRaw(target.id, data);

    if (options.screenshot !== false) {
      const abs = artifacts.screenshotPath(target.id);
      try {
        // External sites: viewport-only. fullPage triggers extra layout work and,
        // with persona-bound debug Chromium, CDP-driven resize during layout can
        // hit a Blink line_breaker DCHECK (STATUS_BREAKPOINT).
        const fullPage = target.kind === "local";
        try {
          await page.screenshot({ path: abs, fullPage });
        } catch (fullPageErr) {
          if (fullPage) {
            await page.screenshot({ path: abs, fullPage: false });
            errors.push(
              `fullPage screenshot failed, used viewport fallback: ${String(fullPageErr)}`,
            );
          } else {
            throw fullPageErr;
          }
        }
        screenshotPath = artifacts.recordScreenshot(target.id);
        artifacts.trackScreenshot(screenshotPath);
      } catch (err) {
        errors.push(`screenshot failed: ${String(err)}`);
      }
    }

    if (target.kind === "external") {
      try {
        const html = await page.content();
        htmlPath = artifacts.writeHtml(target.id, html);
      } catch (err) {
        errors.push(`html snapshot failed: ${String(err)}`);
      }
    }
  } catch (err) {
    errors.push(err instanceof Error ? err.message : String(err));
  } finally {
    detachPageListeners(page);
  }

  const finishedAt = new Date().toISOString();
  return {
    targetId: target.id,
    kind: target.kind,
    url: target.url,
    finalUrl,
    title,
    screenshotPath,
    htmlPath,
    rawPath,
    data,
    console: consoleLines,
    errors,
    startedAt,
    finishedAt,
    durationMs: Date.now() - start,
  };
}
