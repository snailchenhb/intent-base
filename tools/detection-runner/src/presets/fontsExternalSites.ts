/**
 * External sites for F-017 fonts acceptance (CreepJS + FingerprintJS only).
 */

import type { ExternalSitePreset } from "./p0ExternalSites.js";

export const FONTS_EXTERNAL_SITES: ExternalSitePreset[] = [
  {
    id: "creepjs",
    url: "https://abrahamjuliot.github.io/creepjs/",
    waitUntil: "load",
    waitAfterLoadMs: 15000,
    screenshot: true,
    html: true,
  },
  {
    id: "fingerprintjs",
    url: "https://fingerprintjs.com/demo/",
    waitUntil: "load",
    waitAfterLoadMs: 20000,
    screenshot: true,
    html: true,
  },
];
