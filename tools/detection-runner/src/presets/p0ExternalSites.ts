/**
 * Named groups of external detection sites used by P0 acceptance.
 *
 * The `p0-external` preset fixes the URL, wait strategy and capture flags for
 * the public detection sites the acceptance report must archive (screenshot +
 * HTML). Keeping the list here means the desktop app, the CLI and the
 * validation scripts all agree on what "the P0 sites" are.
 */

import type { WaitUntil } from "../pages.js";

export interface ExternalSitePreset {
  id: string;
  /** Absolute http(s) URL of the detection site. */
  url: string;
  /** Navigation completion signal (defaults to "load" in the collector). */
  waitUntil?: WaitUntil;
  /** Extra idle time after navigation so async checks can finish rendering. */
  waitAfterLoadMs?: number;
  /** Capture a full-page screenshot (default true). */
  screenshot?: boolean;
  /** Snapshot page HTML (always true for external; kept for documentation). */
  html?: boolean;
}

/** Public detection sites archived for every P0 Alpha candidate. */
export const P0_EXTERNAL_SITES: ExternalSitePreset[] = [
  {
    id: "browserscan",
    // browserscan.net keeps long-lived analytics / polling connections open, so
    // "networkidle" never settles and goto() times out before any evidence is
    // captured (F-001). Wait for "load" instead and give the async bot/WebRTC
    // checks a generous settle window to render before the screenshot/HTML snapshot.
    url: "https://www.browserscan.net/",
    waitUntil: "load",
    waitAfterLoadMs: 15000,
    screenshot: true,
    html: true,
  },
  {
    id: "creepjs",
    url: "https://abrahamjuliot.github.io/creepjs/",
    waitUntil: "networkidle",
    waitAfterLoadMs: 12000,
    screenshot: true,
    html: true,
  },
  {
    id: "sannysoft",
    url: "https://bot.sannysoft.com/",
    waitUntil: "networkidle",
    waitAfterLoadMs: 8000,
    screenshot: true,
    html: true,
  },
];

/** All known presets, keyed by the value passed to `--preset`. */
export const PRESETS: Record<string, ExternalSitePreset[]> = {
  "p0-external": P0_EXTERNAL_SITES,
};

/** Stable list of valid preset names for CLI validation and help text. */
export const PRESET_NAMES: string[] = Object.keys(PRESETS);

/** Look up a preset by name; returns `undefined` for unknown names. */
export function resolvePreset(name: string): ExternalSitePreset[] | undefined {
  return PRESETS[name];
}
