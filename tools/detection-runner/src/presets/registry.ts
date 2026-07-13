/**
 * Merged external-site preset registry for the detection CLI.
 */

import { P0_EXTERNAL_SITES } from "./p0ExternalSites.js";
import { P1_EXTERNAL_SITES } from "./p1ExternalSites.js";
import { FONTS_EXTERNAL_SITES } from "./fontsExternalSites.js";
import { CREEPJS_EXTERNAL_SITES } from "./creepjsExternalSites.js";

export type { ExternalSitePreset } from "./p0ExternalSites.js";
export { P0_EXTERNAL_SITES } from "./p0ExternalSites.js";
export { P1_EXTERNAL_SITES } from "./p1ExternalSites.js";
export { FONTS_EXTERNAL_SITES } from "./fontsExternalSites.js";
export { CREEPJS_EXTERNAL_SITES } from "./creepjsExternalSites.js";

/** All known presets, keyed by the value passed to `--preset`. */
export const PRESETS: Record<string, typeof P0_EXTERNAL_SITES> = {
  "p0-external": P0_EXTERNAL_SITES,
  "p1-external": P1_EXTERNAL_SITES,
  "fonts-external": FONTS_EXTERNAL_SITES,
  "creepjs-external": CREEPJS_EXTERNAL_SITES,
};

/** Stable list of valid preset names for CLI validation and help text. */
export const PRESET_NAMES: string[] = Object.keys(PRESETS);

/** Look up a preset by name; returns `undefined` for unknown names. */
export function resolvePreset(
  name: string,
): (typeof P0_EXTERNAL_SITES)[number][] | undefined {
  return PRESETS[name];
}
