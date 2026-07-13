/**
 * Botty probe gate builders (PR7.2).
 */

import {
  getBrowserWebSocketUrl,
  grantBrowserPermissions,
} from "./probe_cdp_lib.mjs";

async function grantMediaPermissions(browserWsUrl, origin) {
  if (!browserWsUrl || !origin) return false;
  return grantBrowserPermissions(browserWsUrl, origin, [
    "videoCapture",
    "audioCapture",
  ]);
}

function mediaIdsGateOk(basic, media) {
  if (
    basic?.derived?.mediaDeviceIdsPresent === true ||
    media?.derived?.mediaDeviceIdsPresent === true
  ) {
    return true;
  }
  // Host returns enumerateDevices but empty ids (F-008-style); not a persona bug.
  if (
    basic?.derived?.mediaHostNoIds === true ||
    media?.derived?.mediaHostNoIds === true
  ) {
    return true;
  }
  return false;
}

function stackLimitOf(probe) {
  return probe?.stackLimit ?? probe?.stackLimitA ?? null;
}

function stackLimitRelativeDiff(a, b) {
  if (a == null || b == null || a <= 0 || b <= 0) return null;
  return Math.abs(a - b) / Math.max(a, b);
}

function stackLimitRatio(a, b) {
  if (a == null || b == null || a <= 0 || b <= 0) return null;
  return Math.max(a, b) / Math.min(a, b);
}

function stackLimitPlausible(n) {
  return typeof n === "number" && n >= 5000 && n <= 50000;
}

export function buildBottyBasicGates(basic, perfMem, media, media2, basic2 = null) {
  const first = stackLimitOf(basic);
  const second = stackLimitOf(basic2);
  const relDiff = stackLimitRelativeDiff(first, second);
  const ratio = stackLimitRatio(first, second);

  const gates = [
    {
      name: "stackLimitStable",
      ok:
        basic2 != null
          ? stackLimitPlausible(first) &&
            stackLimitPlausible(second) &&
            ratio != null &&
            ratio <= 2
          : stackLimitPlausible(first),
      actual:
        basic2 != null
          ? { first, second, relativeDiff: relDiff, ratio }
          : { stackLimit: first },
      expected:
        basic2 != null
          ? "plausible range + within 2x across two collects"
          : "stackLimit in plausible range",
    },
    {
      name: "windowDimensionsPlausible",
      ok: basic?.derived?.windowDimensionsPlausible === true,
      actual: basic?.chromeFrame,
      expected: "chrome frame < 400px",
    },
    {
      name: "mediaDeviceIdsPresent",
      ok: mediaIdsGateOk(basic, media),
      actual: {
        suite: basic?.media,
        mediaPage: media?.withIds,
        mediaHostNoIds:
          basic?.derived?.mediaHostNoIds || media?.derived?.mediaHostNoIds,
      },
      expected: "non-empty deviceIds or host-no-ids skip",
    },
  ];

  if (media2) {
    gates.push({
      name: "mediaDeviceCountStable",
      ok: media?.total === media2?.total,
      actual: { first: media?.total, second: media2?.total },
      expected: "equal",
    });
  }

  if (perfMem) {
    gates.push({
      name: "perfMemoryNoAutomationSpike",
      ok: perfMem?.derived?.perfMemoryNoAutomationSpike === true,
      actual: perfMem?.derived?.perfMemorySpikeCount,
      expected: "< 25",
    });
  }

  return gates;
}

export async function collectBottyPages(wsUrl, baseUrl, cdpRunFn, options = {}) {
  const includePerf = options.includePerf !== false;
  const includeMediaTwice = options.includeMediaTwice === true;
  const probeOrigin = options.probeOrigin ?? baseUrl;
  let browserWsUrl = options.browserWsUrl ?? null;

  if (!browserWsUrl && options.devtoolsPort) {
    try {
      browserWsUrl = await getBrowserWebSocketUrl(options.devtoolsPort);
    } catch {}
  }

  if (browserWsUrl) {
    await grantMediaPermissions(browserWsUrl, new URL(probeOrigin).origin);
  }

  async function collectBasic(send, { reset = false } = {}) {
    if (reset) {
      await send("Page.navigate", { url: "about:blank" });
      await new Promise((r) => setTimeout(r, 400));
    }
    await send("Page.navigate", { url: `${baseUrl}/botty-suite-probe.html` });
    await new Promise((r) => setTimeout(r, 800));
    const res = await send("Runtime.evaluate", {
      expression: "window.__intentBaseCollect()",
      awaitPromise: true,
      returnByValue: true,
    });
    return res.result.value;
  }

  const includeBasicTwice = options.includeBasicTwice !== false;

  const basic = await cdpRunFn(wsUrl, (send) => collectBasic(send));

  let basic2 = null;
  if (includeBasicTwice) {
    basic2 = await cdpRunFn(wsUrl, (send) => collectBasic(send, { reset: true }));
  }

  let perfMem = null;
  if (includePerf) {
    perfMem = await cdpRunFn(wsUrl, async (send) => {
      await send("Page.navigate", { url: `${baseUrl}/botty-perf-memory-probe.html` });
      await new Promise((r) => setTimeout(r, 12000));
      const res = await send("Runtime.evaluate", {
        expression: "window.__intentBaseCollect()",
        awaitPromise: true,
        returnByValue: true,
      });
      return res.result.value;
    });
  }

  const media = await cdpRunFn(wsUrl, async (send) => {
    await send("Page.navigate", { url: `${baseUrl}/botty-media-devices-probe.html` });
    await new Promise((r) => setTimeout(r, 600));
    const res = await send("Runtime.evaluate", {
      expression: "window.__intentBaseCollect()",
      awaitPromise: true,
      returnByValue: true,
    });
    return res.result.value;
  });

  let media2 = null;
  if (includeMediaTwice) {
    media2 = await cdpRunFn(wsUrl, async (send) => {
      await send("Page.navigate", { url: `${baseUrl}/botty-media-devices-probe.html` });
      await new Promise((r) => setTimeout(r, 600));
      const res = await send("Runtime.evaluate", {
        expression: "window.__intentBaseCollect()",
        awaitPromise: true,
        returnByValue: true,
      });
      return res.result.value;
    });
  }

  return { basic, basic2, perfMem, media, media2 };
}
