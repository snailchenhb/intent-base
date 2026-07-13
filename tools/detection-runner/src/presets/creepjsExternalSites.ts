/**
 * CreepJS-only external preset — longer settle for full HTML sign-off.
 */

import type { ExternalSitePreset } from "./p0ExternalSites.js";

export const CREEPJS_EXTERNAL_SITES: ExternalSitePreset[] = [
  {
    id: "creepjs",
    url: "https://abrahamjuliot.github.io/creepjs/",
    waitUntil: "load",
    waitAfterLoadMs: 30000,
    readinessTimeoutMs: 240000,
    screenshot: true,
    html: true,
  },
];
