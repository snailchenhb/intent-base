import type { PageLike } from "./collect.js";

const BLANK_NAV_TIMEOUT_MS = 10_000;

export interface PageLaunchContext {
  browser?: { pages(): Promise<PageLike[]> };
  context?: { newPage(): Promise<PageLike> };
}

export function isDetachedFrameError(message: string): boolean {
  return /detached Frame|frame was detached/i.test(message);
}

export function resultHasDetachedError(errors: string[]): boolean {
  return errors.some(isDetachedFrameError);
}

/** Navigate to a neutral page so the default startup tab is stable for probes. */
export async function stabilizePage(page: PageLike): Promise<void> {
  await page.goto("about:blank", {
    waitUntil: "domcontentloaded",
    timeout: BLANK_NAV_TIMEOUT_MS,
  });
}

/** Re-acquire a live tab after a detached-frame navigation failure. */
export async function acquireFreshPage(
  launch: PageLaunchContext,
): Promise<PageLike> {
  if (launch.browser?.pages) {
    const pages = await launch.browser.pages();
    for (const candidate of [...pages].reverse()) {
      if (candidate.isClosed?.()) {
        continue;
      }
      try {
        await stabilizePage(candidate);
        return candidate;
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        if (!isDetachedFrameError(message)) {
          throw err;
        }
      }
    }
  }

  if (launch.context?.newPage) {
    const page = await launch.context.newPage();
    await stabilizePage(page);
    return page;
  }

  throw new Error("no live page available for detection run");
}
