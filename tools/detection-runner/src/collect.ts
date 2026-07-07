/**
 * Per-target collection: navigate, run the in-page collector (or a fallback),
 * capture a screenshot, save console/pageerror, and snapshot external HTML.
 *
 * `page` is a Playwright Page (typed as a minimal structural interface so the
 * runner does not hard-depend on Playwright's types and tests can pass fakes).
 */

import type { ArtifactWriter } from "./artifacts.js";
import type { DetectionTarget } from "./pages.js";

export interface PageLike {
  goto(url: string, options?: unknown): Promise<unknown>;
  evaluate<T = unknown>(fn: () => T | Promise<T>): Promise<T>;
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
      waitUntil: target.waitUntil ?? "load",
      timeout: target.timeoutMs,
    });
    finalUrl = page.url();

    if (target.waitAfterLoadMs && target.waitAfterLoadMs > 0) {
      await new Promise((resolve) =>
        setTimeout(resolve, target.waitAfterLoadMs),
      );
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
