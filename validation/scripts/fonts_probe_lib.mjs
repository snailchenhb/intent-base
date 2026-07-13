/**
 * Shared fonts probe collection + gate builders (PR5.5).
 */
export const CREEPJS_VERSION_MARKERS = {
  win11: ["Segoe Fluent Icons"],
  win10: ["Segoe MDL2 Assets", "Bahnschrift", "Ink Free", "HoloLens MDL2 Assets"],
  win81: ["Leelawadee UI", "Javanese Text", "Segoe UI Emoji"],
};

export const FJ_PROBE_FONTS = [
  "Calibri",
  "Century Gothic",
  "Franklin Gothic",
  "Gill Sans",
  "Helvetica Neue",
  "Leelawadee",
  "Lucida Bright",
  "Marlett",
  "Segoe UI Light",
  "Small Fonts",
];

/** Fonts that should never appear available on a constrained persona. */
export const DENY_PROBE_FONTS = ["Zapfino", "Papyrus"];

export const PROBE_EXPRESSION = `(() => {
  const CREEPJS = ${JSON.stringify(CREEPJS_VERSION_MARKERS)};
  const FJ = ${JSON.stringify(FJ_PROBE_FONTS)};
  const DENY = ${JSON.stringify(DENY_PROBE_FONTS)};

  async function checkFontFace(name) {
    let check = false;
    let loadStatus = "skipped";
    try {
      check = document.fonts.check('0px "' + name + '"');
    } catch (e) {
      check = false;
    }
    try {
      const face = new FontFace(name, 'local("' + name + '")');
      await face.load();
      loadStatus = "fulfilled";
    } catch (e) {
      loadStatus = "rejected";
    }
    return { check, loadStatus };
  }

  async function getPlatformVersion() {
    if (!navigator.userAgentData?.getHighEntropyValues) {
      return { supported: false, platformVersion: null };
    }
    try {
      const v = await navigator.userAgentData.getHighEntropyValues([
        "platformVersion",
        "platform",
        "architecture",
      ]);
      return {
        supported: true,
        platform: v.platform ?? null,
        platformVersion: v.platformVersion ?? null,
        architecture: v.architecture ?? null,
      };
    } catch (e) {
      return { supported: true, error: String(e), platformVersion: null };
    }
  }

  function creepjsInferWindows(markers) {
    const fontVersion = {};
    for (const [key, list] of Object.entries(CREEPJS)) {
      fontVersion[key] = list.some(
        (x) => markers[x]?.loadStatus === "fulfilled" || markers[x]?.check,
      );
    }
    const active = Object.keys(fontVersion).filter((k) => fontVersion[k]).sort().join(",");
    const hashMap = {
      "win10,win11": "11",
      win10: "10",
      win81: "8.1",
      "win10,win11,win81": "11",
    };
    const inferred = hashMap[active] ?? (fontVersion.win11 ? "11" : fontVersion.win10 ? "10" : null);
    return { fontVersion, activeKeys: active, inferredWindows: inferred };
  }

  return (async () => {
    const base = await window.__intentBaseCollect();
    const uaData = await getPlatformVersion();

    const versionMarkers = {};
    for (const [, names] of Object.entries(CREEPJS)) {
      for (const name of names) {
        versionMarkers[name] = await checkFontFace(name);
      }
    }

    const fjProbe = {};
    for (const name of FJ) {
      fjProbe[name] = await checkFontFace(name);
    }

    const denyProbe = {};
    for (const name of DENY) {
      denyProbe[name] = await checkFontFace(name);
    }

    const lfaFamilies = base.queryLocalFonts?.families ?? [];
    const lfaCrossCheck = {};
    for (const name of lfaFamilies) {
      lfaCrossCheck[name] = await checkFontFace(name);
    }

    const widths = base.measureWidths ?? {};
    const widthValues = Object.values(widths).filter((w) => typeof w === "number");
    const uniqueWidths = [...new Set(widthValues.map((w) => w.toFixed(4)))];
    const segoeUiWidth = widths["Segoe UI"];
    const redirectedCount =
      segoeUiWidth == null
        ? 0
        : Object.entries(widths).filter(
            ([fam, w]) => fam !== "Segoe UI" && w === segoeUiWidth,
          ).length;

    const creepjs = creepjsInferWindows(versionMarkers);
    const personaPlatformMajor = uaData.platformVersion?.split(".")?.[0] ?? null;
    function expectedInferredFromPlatformMajor(majorStr) {
      const n = Number.parseInt(majorStr, 10);
      if (!Number.isFinite(n)) return null;
      // UA-CH: Win11 reports platformVersion major 13–15; CreepJS fonts infer "11".
      if (n >= 13) return "11";
      if (n === 10) return "10";
      return null;
    }
    const expectedInferred = expectedInferredFromPlatformMajor(personaPlatformMajor);
    const lpvMismatch =
      creepjs.inferredWindows != null &&
      expectedInferred != null &&
      creepjs.inferredWindows !== expectedInferred;

    return {
      ...base,
      uaData,
      versionMarkers,
      fjProbe,
      denyProbe,
      lfaCrossCheck,
      derived: {
        uniqueMeasureWidthCount: uniqueWidths.length,
        redirectedToSegoeUiCount: redirectedCount,
        creepjs,
        lpvMismatch,
        personaPlatformMajor,
        expectedInferredWindows: expectedInferred,
      },
    };
  })();
})()`;

export function cdpRun(wsUrl, handlers, timeoutMs = 120000) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    let nextId = 1;
    const pending = new Map();
    let closed = false;

    const timer = setTimeout(() => {
      cleanup(new Error(`CDP timed out after ${timeoutMs}ms`));
    }, timeoutMs);

    function cleanup(err, value) {
      if (closed) return;
      closed = true;
      clearTimeout(timer);
      try {
        ws.close();
      } catch {}
      if (err) reject(err);
      else resolve(value);
    }

    function send(method, params = {}) {
      const id = nextId++;
      return new Promise((res, rej) => {
        pending.set(id, { res, rej });
        ws.send(JSON.stringify({ id, method, params }));
      });
    }

    ws.addEventListener("message", (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id && pending.has(msg.id)) {
        const { res, rej } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) rej(new Error(msg.error.message ?? JSON.stringify(msg.error)));
        else res(msg.result);
      }
    });

    ws.addEventListener("error", (event) => {
      cleanup(event.error ?? new Error("CDP websocket error"));
    });

    ws.addEventListener("close", () => {
      if (!closed) cleanup(new Error("CDP websocket closed early"));
    });

    ws.addEventListener("open", async () => {
      try {
        await send("Runtime.enable");
        await send("Page.enable");
        const result = await handlers(send);
        cleanup(undefined, result);
      } catch (err) {
        cleanup(err);
      }
    });
  });
}

export async function getBrowserWebSocketUrl(devtoolsPort) {
  const res = await fetch(`http://127.0.0.1:${devtoolsPort}/json/version`);
  if (!res.ok) {
    throw new Error(`devtools /json/version failed: ${res.status}`);
  }
  const info = await res.json();
  if (!info.webSocketDebuggerUrl) {
    throw new Error("browser webSocketDebuggerUrl missing");
  }
  return info.webSocketDebuggerUrl;
}

export async function grantLocalFonts(browserWsUrl, origin) {
  try {
    await cdpRun(
      browserWsUrl,
      async (send) => {
        await send("Browser.grantPermissions", {
          origin,
          permissions: ["localFonts"],
        });
      },
      10000,
    );
    return true;
  } catch {
    return false;
  }
}

export async function collectFontsProbe(pageWsUrl, probeOrigin, browserWsUrl) {
  if (browserWsUrl && probeOrigin) {
    await grantLocalFonts(browserWsUrl, probeOrigin);
  }

  return cdpRun(pageWsUrl, async (send) => {
    await send("Page.bringToFront");
    try {
      await send("Emulation.setFocusEmulationEnabled", { enabled: true });
    } catch {}
    await send("Input.dispatchMouseEvent", {
      type: "mousePressed",
      x: 120,
      y: 120,
      button: "left",
      clickCount: 1,
    });
    await send("Input.dispatchMouseEvent", {
      type: "mouseReleased",
      x: 120,
      y: 120,
      button: "left",
      clickCount: 1,
    });
    await new Promise((r) => setTimeout(r, 500));

    await send("Runtime.evaluate", {
      expression: `(async () => {
        if (!navigator.permissions?.query) return null;
        try {
          const status = await navigator.permissions.query({ name: "local-fonts" });
          return status.state;
        } catch (e) {
          return String(e);
        }
      })()`,
      awaitPromise: true,
      returnByValue: true,
    });

    await new Promise((r) => setTimeout(r, 1500));
    const { result } = await send("Runtime.evaluate", {
      expression: PROBE_EXPRESSION,
      awaitPromise: true,
      returnByValue: true,
    });
    if (result.exceptionDetails) {
      throw new Error(
        result.exceptionDetails.text ?? JSON.stringify(result.exceptionDetails),
      );
    }
    return result.value;
  });
}

export function resolveFontProfile(persona) {
  const pv = persona.uaMetadata?.platformVersion ?? "10.0.0";
  const major = Number.parseInt(pv.split(".")[0] ?? "10", 10);
  const id =
    persona.fontProfileId ??
    (Number.isFinite(major) && major >= 13 ? "win-11" : "win-10");
  return { id, platformVersion: pv, major: String(major) };
}

export function fjDetectedSet(fjProbe) {
  return Object.entries(fjProbe ?? {})
    .filter(([, v]) => v?.check === true)
    .map(([name]) => name)
    .sort();
}

/** Build PR5.5 L1 gates (10 items). */
export function buildFontsGates(run1, run2, persona) {
  const profile = resolveFontProfile(persona);
  const probeCollected =
    run1 != null &&
    typeof run1 === "object" &&
    run1.measureWidths != null &&
    Object.keys(run1.measureWidths).length > 0 &&
    run1.uaData != null;
  const fluent = run1.versionMarkers?.["Segoe Fluent Icons"];
  const mdl2 = run1.versionMarkers?.["Segoe MDL2 Assets"];
  const lfaFamilies = run1.queryLocalFonts?.families ?? [];
  const measureStable =
    JSON.stringify(run1.measureWidths) === JSON.stringify(run2.measureWidths);
  const lfaStable =
    JSON.stringify(lfaFamilies) ===
    JSON.stringify(run2.queryLocalFonts?.families ?? []);
  const fjStable =
    JSON.stringify(fjDetectedSet(run1.fjProbe)) ===
    JSON.stringify(fjDetectedSet(run2.fjProbe));

  const denyUnavailable = DENY_PROBE_FONTS.every(
    (name) => run1.denyProbe?.[name]?.check === false,
  );

  const platformVersionOk =
    run1.uaData?.platformVersion === profile.platformVersion;
  const inferredOk = run1.derived?.lpvMismatch !== true;

  const versionMarkersOk =
    profile.id === "win-11"
      ? fluent?.check === true
      : fluent?.check === false && mdl2?.check === true;

  const lfaOk =
    run1.queryLocalFonts?.error == null &&
    Array.isArray(lfaFamilies) &&
    lfaFamilies.length > 0 &&
    lfaFamilies.length <= 15;

  const crossOk =
    lfaOk &&
    lfaFamilies.every((family) => {
      const marker = run1.versionMarkers?.[family];
      const fj = run1.fjProbe?.[family];
      const measured = run1.measureWidths?.[family];
      if (measured != null) return true;
      if (marker?.check === true) return true;
      if (fj?.check === true) return true;
      return run1.lfaCrossCheck?.[family]?.check === true;
    });

  return [
    {
      name: "probeCollected",
      ok: probeCollected,
      actual: {
        measureWidthCount: Object.keys(run1.measureWidths ?? {}).length,
        hasUaData: run1.uaData != null,
      },
      expected: "non-empty probe payload",
    },
    {
      name: "allowlistStablePerSeed",
      ok: probeCollected && measureStable && lfaStable,
      actual: { measureStable, lfaStable },
      expected: { measureStable: true, lfaStable: true },
    },
    {
      name: "measureWidthsStable",
      ok: measureStable,
      actual: run1.measureWidths,
      expected: "same as run2",
    },
    {
      name: "denyFamiliesUnavailable",
      ok:
        denyUnavailable &&
        (profile.id !== "win-11" ? fluent?.check === false : true),
      actual: { denyProbe: run1.denyProbe, fluentIcons: fluent },
      expected: "deny fonts check false",
    },
    {
      name: "versionMarkersMatchProfile",
      ok: versionMarkersOk,
      actual: { profile: profile.id, fluentIcons: fluent, mdl2 },
      expected: profile.id === "win-11" ? "Fluent Icons true" : "Fluent false, MDL2 true",
    },
    {
      name: "platformVersionMatchesProfile",
      ok: platformVersionOk,
      actual: run1.uaData?.platformVersion,
      expected: profile.platformVersion,
    },
    {
      name: "inferredOsMatchesPlatformVersion",
      ok: inferredOk,
      actual: {
        inferred: run1.derived?.creepjs?.inferredWindows,
        platformMajor: run1.derived?.personaPlatformMajor,
        expectedInferred: run1.derived?.expectedInferredWindows,
      },
      expected: "no lpv mismatch",
    },
    {
      name: "lfaSubsetOfAllowlist",
      ok: lfaOk,
      actual: {
        count: lfaFamilies.length,
        error: run1.queryLocalFonts?.error,
      },
      expected: "1..15 families, no error",
    },
    {
      name: "crossVectorConsistent",
      ok: crossOk,
      actual: lfaFamilies,
      expected: "LFA families check/measure consistent",
    },
    {
      name: "fingerprintjsProbeStable",
      ok: fjStable,
      actual: fjDetectedSet(run1.fjProbe),
      expected: fjDetectedSet(run2.fjProbe),
    },
    {
      name: "noLpvLie",
      ok: platformVersionOk && inferredOk,
      actual: {
        platformVersion: run1.uaData?.platformVersion,
        inferred: run1.derived?.creepjs?.inferredWindows,
        lpvMismatch: run1.derived?.lpvMismatch,
      },
      expected: "platformVersion + font inference aligned",
    },
  ];
}

export async function openProbeTab(devtoolsPort, probeUrl) {
  const base = `http://127.0.0.1:${devtoolsPort}`;
  const openRes = await fetch(
    `${base}/json/new?${encodeURIComponent(probeUrl)}`,
    { method: "PUT" },
  );
  if (!openRes.ok) {
    throw new Error(`devtools open probe failed: ${openRes.status}`);
  }
  const target = await openRes.json();
  if (!target.webSocketDebuggerUrl) {
    throw new Error("devtools target missing webSocketDebuggerUrl");
  }
  return target;
}
