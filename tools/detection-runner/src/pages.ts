/** Resolution of detection targets: built-in local pages plus external URLs. */

import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { resolvePreset } from "./presets/registry.js";

/** Single local probe page (excludes aggregate suite names). */
export type LocalSuite =
  | "basic"
  | "canvas-audio-webrtc"
  | "canvas-tampering"
  | "worker-webgl"
  | "fonts"
  | "hardware-deep"
  | "screen-media"
  | "client-hints"
  | "locale"
  | "webgl-deep"
  | "fingerprintjs-local"
  | "botty-basic"
  | "creepjs-stable";

export type Suite = LocalSuite | "p1-local" | "all";

/** Navigation completion signal accepted by Playwright's `page.goto`. */
export type WaitUntil = "load" | "domcontentloaded" | "networkidle" | "commit";

export interface DetectionTarget {
  id: string;
  kind: "local" | "external";
  url: string;
  timeoutMs: number;
  /** Override navigation wait strategy (default "load"). */
  waitUntil?: WaitUntil;
  /** Extra idle time after navigation before collecting. */
  waitAfterLoadMs?: number;
  /** Site-specific readiness probe timeout (e.g. BrowserScan async panels). */
  readinessTimeoutMs?: number;
}

export interface ResolveTargetsOptions {
  suite: Suite;
  urls?: string[];
  /** Named external-site presets, e.g. ["p0-external"]. */
  presets?: string[];
  timeoutMs: number;
  /** Directory holding the built-in detection HTML pages. */
  detectionPagesDir?: string;
  /** When set, local probe URLs use this base (http://127.0.0.1:port) instead of file://. */
  localPagesBaseUrl?: string;
}

const LOCAL_PAGES: Record<LocalSuite, string> = {
  basic: "basic-fingerprint.html",
  "canvas-audio-webrtc": "canvas-audio-webrtc.html",
  "canvas-tampering": "canvas-tampering-probe.html",
  "worker-webgl": "worker-webgl-probe.html",
  fonts: "fonts-probe.html",
  "hardware-deep": "hardware-deep-probe.html",
  "screen-media": "screen-media-probe.html",
  "client-hints": "client-hints-probe.html",
  locale: "locale-probe.html",
  "webgl-deep": "webgl-deep-probe.html",
  "fingerprintjs-local": "fingerprintjs-local-probe.html",
  "botty-basic": "botty-suite-probe.html",
  "creepjs-stable": "creepjs-stable-probe.html",
};

const ALL_LOCAL_SUITES: LocalSuite[] = [
  "basic",
  "canvas-audio-webrtc",
  "canvas-tampering",
  "worker-webgl",
  "fonts",
  "hardware-deep",
  "screen-media",
  "client-hints",
  "locale",
  "webgl-deep",
  "fingerprintjs-local",
  "creepjs-stable",
  "botty-basic",
];

const P1_LOCAL_SUITES: LocalSuite[] = [
  "fonts",
  "fingerprintjs-local",
  "creepjs-stable",
  "webgl-deep",
  "hardware-deep",
  "botty-basic",
  "screen-media",
  "client-hints",
  "locale",
  "canvas-tampering",
];

/** Default location of tools/detection-pages relative to this module. */
export function defaultDetectionPagesDir(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  // dist/src/pages.js -> tools/detection-pages
  return path.resolve(here, "../../../detection-pages");
}

function resolveLocalSuiteIds(suite: Suite): LocalSuite[] {
  if (suite === "all") return ALL_LOCAL_SUITES;
  if (suite === "p1-local") return P1_LOCAL_SUITES;
  return [suite];
}

export function resolveTargets(
  options: ResolveTargetsOptions,
): DetectionTarget[] {
  const pagesDir = options.detectionPagesDir ?? defaultDetectionPagesDir();
  const targets: DetectionTarget[] = [];

  for (const id of resolveLocalSuiteIds(options.suite)) {
    const file = path.join(pagesDir, LOCAL_PAGES[id]);
    const pageName = LOCAL_PAGES[id];
    const url = options.localPagesBaseUrl
      ? `${options.localPagesBaseUrl.replace(/\/$/, "")}/${pageName}`
      : pathToFileURL(file).href;
    targets.push({
      id,
      kind: "local",
      url,
      timeoutMs: options.timeoutMs,
    });
  }

  for (const name of options.presets ?? []) {
    const sites = resolvePreset(name);
    if (!sites) continue;
    for (const site of sites) {
      targets.push({
        id: site.id,
        kind: "external",
        url: site.url,
        timeoutMs: options.timeoutMs,
        waitUntil: site.waitUntil,
        waitAfterLoadMs: site.waitAfterLoadMs,
        readinessTimeoutMs: site.readinessTimeoutMs,
      });
    }
  }

  (options.urls ?? []).forEach((url, index) => {
    targets.push({
      id: `external-${index}`,
      kind: "external",
      url,
      timeoutMs: options.timeoutMs,
    });
  });

  return targets;
}
