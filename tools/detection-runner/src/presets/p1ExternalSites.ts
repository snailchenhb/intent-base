/**
 * External detection sites for v0.4 P1 regression (F-009..F-015).
 *
 * Same archive targets as p0-external; kept as a separate preset so v0.4 runs
 * can be distinguished in artifact paths without changing P0 acceptance.
 */

import type { ExternalSitePreset } from "./p0ExternalSites.js";
import { P0_EXTERNAL_SITES } from "./p0ExternalSites.js";

/** v0.4 external sites — inherits P0 wait strategies (F-001 browserscan guard). */
export const P1_EXTERNAL_SITES: ExternalSitePreset[] = [
  ...P0_EXTERNAL_SITES.map((site) => ({ ...site })),
  {
    id: "fingerprintjs",
    url: "https://fingerprintjs.com/demo/",
    waitUntil: "load",
    waitAfterLoadMs: 18000,
    screenshot: true,
    html: true,
  },
];
