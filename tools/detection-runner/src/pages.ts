/** Resolution of detection targets: built-in local pages plus external URLs. */

import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { resolvePreset } from "./presets/p0ExternalSites.js";

export type Suite = "basic" | "canvas-audio-webrtc" | "all";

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
}

export interface ResolveTargetsOptions {
  suite: Suite;
  urls?: string[];
  /** Named external-site presets, e.g. ["p0-external"]. */
  presets?: string[];
  timeoutMs: number;
  /** Directory holding the built-in detection HTML pages. */
  detectionPagesDir?: string;
}

const LOCAL_PAGES: Record<Exclude<Suite, "all">, string> = {
  basic: "basic-fingerprint.html",
  "canvas-audio-webrtc": "canvas-audio-webrtc.html",
};

/** Default location of tools/detection-pages relative to this module. */
export function defaultDetectionPagesDir(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  // dist/src/pages.js -> tools/detection-pages
  return path.resolve(here, "../../../detection-pages");
}

export function resolveTargets(
  options: ResolveTargetsOptions,
): DetectionTarget[] {
  const pagesDir = options.detectionPagesDir ?? defaultDetectionPagesDir();
  const targets: DetectionTarget[] = [];

  const localIds: Array<Exclude<Suite, "all">> =
    options.suite === "all"
      ? ["basic", "canvas-audio-webrtc"]
      : [options.suite];

  for (const id of localIds) {
    const file = path.join(pagesDir, LOCAL_PAGES[id]);
    targets.push({
      id,
      kind: "local",
      url: pathToFileURL(file).href,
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
