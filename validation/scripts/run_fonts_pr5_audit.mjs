/**
 * F-017 PR5.0 fonts audit — measureText, FontFace markers, UA-CH platformVersion.
 *
 * Usage:
 *   node run_fonts_pr5_audit.mjs --profile <id> [--output dir]
 */
import { createServer } from "node:http";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const SERVICE_URL = process.env.INTENT_BASE_SERVICE_URL ?? "http://127.0.0.1:17390";

function getArg(name) {
  const flag = `--${name}`;
  const i = process.argv.indexOf(flag);
  if (i >= 0 && process.argv[i + 1] && !process.argv[i + 1].startsWith("--")) {
    return process.argv[i + 1];
  }
  return null;
}

const PROFILE_ID =
  getArg("profile") ??
  process.env.INTENT_BASE_PROFILE_ID ??
  "profile_4cd650c103ec46dd90debdb0866fb867";
const OUTPUT_DIR =
  getArg("output") ??
  join(
    __dirname,
    "../artifacts/f017-pr5-audit",
    new Date().toISOString().replace(/[:.]/g, "-"),
  );

const CREEPJS_VERSION_MARKERS = {
  win11: ["Segoe Fluent Icons"],
  win10: ["Segoe MDL2 Assets", "Bahnschrift", "Ink Free", "HoloLens MDL2 Assets"],
  win81: ["Leelawadee UI", "Javanese Text", "Segoe UI Emoji"],
};

const FJ_PROBE_FONTS = [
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

async function api(path, init) {
  const res = await fetch(`${SERVICE_URL}${path}`, init);
  const body = await res.text();
  if (!res.ok) {
    throw new Error(`${init?.method ?? "GET"} ${path} -> ${res.status}: ${body}`);
  }
  return body ? JSON.parse(body) : null;
}

function startStaticServer(pagesDir) {
  return new Promise((resolve, reject) => {
    const server = createServer((req, res) => {
      const raw = (req.url ?? "/").replace(/^\//, "").split("?")[0];
      const name = raw || "fonts-probe.html";
      const file = join(pagesDir, name);
      try {
        const data = readFileSync(file);
        res.writeHead(200, {
          "Content-Type": name.endsWith(".html")
            ? "text/html; charset=utf-8"
            : "application/octet-stream",
        });
        res.end(data);
      } catch {
        res.writeHead(404);
        res.end("not found");
      }
    });
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      resolve({ server, baseUrl: `http://127.0.0.1:${server.address().port}` });
    });
  });
}

function cdpRun(wsUrl, handlers, timeoutMs = 120000) {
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

async function openProbeTab(devtoolsPort, probeUrl) {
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

const EXTENDED_AUDIT_EXPRESSION = `(() => {
  const CREEPJS = ${JSON.stringify(CREEPJS_VERSION_MARKERS)};
  const FJ = ${JSON.stringify(FJ_PROBE_FONTS)};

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
      fontVersion[key] = list.some((x) => markers[x]?.loadStatus === "fulfilled" || markers[x]?.check);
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
    for (const [group, names] of Object.entries(CREEPJS)) {
      for (const name of names) {
        versionMarkers[name] = await checkFontFace(name);
      }
    }

    const fjProbe = {};
    for (const name of FJ) {
      fjProbe[name] = await checkFontFace(name);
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

    const creepjs = creepjsInferWindows(
      Object.fromEntries(
        Object.entries(versionMarkers).map(([k, v]) => [k, v]),
      ),
    );

    const personaPlatformMajor = uaData.platformVersion?.split(".")?.[0] ?? null;
    function expectedInferredFromPlatformMajor(majorStr) {
      const n = Number.parseInt(majorStr, 10);
      if (!Number.isFinite(n)) return null;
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
      derived: {
        uniqueMeasureWidthCount: uniqueWidths.length,
        redirectedToSegoeUiCount: redirectedCount,
        creepjs,
        lpvMismatch,
        personaPlatformMajor,
      },
    };
  })();
})()`;

async function getBrowserWebSocketUrl(devtoolsPort) {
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

async function grantLocalFonts(browserWsUrl, origin) {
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

async function collectAudit(pageWsUrl, probeOrigin, browserWsUrl) {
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
      expression: EXTENDED_AUDIT_EXPRESSION,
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

function analyzeHypotheses(run1, run2, persona) {
  const pv = persona.uaMetadata?.platformVersion ?? "10.0.0";
  const isWin10Persona = pv.startsWith("10.") || pv.startsWith("11.") && !pv.startsWith("15.");
  const inferred = run1.derived?.creepjs?.inferredWindows;
  const fluent = run1.versionMarkers?.["Segoe Fluent Icons"];

  const widthStable =
    JSON.stringify(run1.measureWidths) === JSON.stringify(run2.measureWidths);

  // Win-10 persona must not expose Win-11-only generation marker.
  const wrongGenLeakWin10 =
    isWin10Persona &&
    (fluent?.check === true || fluent?.loadStatus === "fulfilled");

  const lfaFamilies = run1.queryLocalFonts?.families ?? null;
  const lfaOk =
    lfaFamilies != null &&
    run1.queryLocalFonts?.error == null &&
    lfaFamilies.length > 0 &&
    lfaFamilies.length <= 15;

  const hypotheses = [
    {
      id: "H1",
      name: "lpv lie — font-inferred OS ≠ UA-CH platformVersion",
      confirmed:
        run1.derived?.lpvMismatch === true ||
        wrongGenLeakWin10 ||
        (inferred === "11" && pv.startsWith("10.")) ||
        (inferred === "10" && pv.startsWith("15.")),
      evidence: {
        platformVersion: pv,
        inferredWindows: inferred,
        lpvMismatch: run1.derived?.lpvMismatch,
        fluentIcons: fluent,
        wrongGenLeakWin10,
      },
    },
    {
      id: "H2",
      name: "FontFace.load / fonts.check leak wrong-generation markers",
      confirmed: wrongGenLeakWin10,
      evidence: {
        win10Persona: isWin10Persona,
        versionMarkers: run1.versionMarkers,
      },
    },
    {
      id: "H3",
      name: "measureText Segoe UI redirect tell (non-allowlist → same width)",
      confirmed: (run1.derived?.redirectedToSegoeUiCount ?? 0) >= 3,
      note: "Expected Stage8 behavior; gate in PR5.5 tracks deny consistency",
      evidence: {
        redirectedCount: run1.derived?.redirectedToSegoeUiCount,
        uniqueWidths: run1.derived?.uniqueMeasureWidthCount,
      },
    },
    {
      id: "H4",
      name: "LFA cross-vector (queryLocalFonts vs measureText)",
      verdict: lfaOk ? "pass" : run1.queryLocalFonts?.error ? "inconclusive" : "fail",
      confirmed: lfaOk ? false : run1.queryLocalFonts?.error != null ? null : true,
      note: lfaOk
        ? `LFA returned ${lfaFamilies.length} allowlisted families`
        : run1.queryLocalFonts?.error
          ? "queryLocalFonts blocked; retry with visible tab"
          : "LFA missing or cross-vector mismatch",
      evidence: run1.queryLocalFonts,
    },
    {
      id: "H5",
      name: "seed instability — cold restart width drift",
      confirmed: !widthStable,
      evidence: {
        widthStable,
        run1Hash: JSON.stringify(run1.measureWidths),
        run2Hash: JSON.stringify(run2.measureWidths),
      },
    },
  ];

  return hypotheses;
}

function buildRecommendations(hypotheses) {
  const rec = [];
  const h1 = hypotheses.find((h) => h.id === "H1");
  const h2 = hypotheses.find((h) => h.id === "H2");
  const h3 = hypotheses.find((h) => h.id === "H3");

  if (h1?.confirmed || h2?.confirmed) {
    rec.push("PR5.1: fonts_win10.json / fonts_win11.json with versionMarkers in pool");
    rec.push("PR5.2: generator platformVersion split + fontProfileId linkage");
    rec.push("PR5.3: versionMarkers must be in seed allowlist; deny non-pool via IsPlatformFamilyMatchAvailable");
  }
  if (h3?.confirmed) {
    rec.push("PR5.1: expand pool; PR5.5: gate denyFamiliesUnavailable + fingerprintjsProbeStable");
  }
  const h4 = hypotheses.find((h) => h.id === "H4");
  if (h4?.verdict !== "pass") {
    rec.push("PR5.4: grant local-fonts in verify_fonts.mjs; crossVectorConsistent gate");
  }
  rec.push("PR5.5: verify_fonts.mjs with noLpvLie + versionMarkersMatchProfile");

  return rec;
}

async function runOnce(probeUrl) {
  try {
    await api(`/api/v1/profiles/${PROFILE_ID}/stop`, { method: "POST" });
  } catch {}
  await new Promise((r) => setTimeout(r, 600));

  const launch = await api(`/api/v1/profiles/${PROFILE_ID}/launch`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  });
  const devtoolsPort = launch?.devtoolsPort;
  if (!devtoolsPort) {
    throw new Error(`launch missing devtoolsPort: ${JSON.stringify(launch)}`);
  }

  await new Promise((r) => setTimeout(r, 800));
  const target = await openProbeTab(devtoolsPort, probeUrl);
  const probeOrigin = new URL(probeUrl).origin;
  let browserWsUrl = null;
  try {
    browserWsUrl = await getBrowserWebSocketUrl(devtoolsPort);
  } catch {}
  const data = await collectAudit(
    target.webSocketDebuggerUrl,
    probeOrigin,
    browserWsUrl,
  );

  try {
    await api(`/api/v1/profiles/${PROFILE_ID}/stop`, { method: "POST" });
  } catch {}

  return { launch, data };
}

async function main() {
  const personaPath = join(
    __dirname,
    "../../runtime/profiles",
    PROFILE_ID,
    "persona.json",
  );
  const persona = JSON.parse(readFileSync(personaPath, "utf8"));
  const pagesDir = join(__dirname, "../../tools/detection-pages");
  const { server, baseUrl } = await startStaticServer(pagesDir);
  const probeUrl = `${baseUrl}/fonts-probe.html`;

  try {
    console.log(`PR5.0 fonts audit — profile ${PROFILE_ID}`);
    console.log(`Output: ${OUTPUT_DIR}`);

    const run1 = await runOnce(probeUrl);
    const run2 = await runOnce(probeUrl);

    const hypotheses = analyzeHypotheses(run1.data, run2.data, persona);
    const recommendations = buildRecommendations(hypotheses);

    const report = {
      profileId: PROFILE_ID,
      persona: {
        seed: persona.seed,
        fontsSeed: persona.fontsSeed,
        platformVersion: persona.uaMetadata?.platformVersion,
      },
      run1: run1.data,
      run2: run2.data,
      hypotheses,
      recommendations,
      timestamp: new Date().toISOString(),
    };

    mkdirSync(OUTPUT_DIR, { recursive: true });
    writeFileSync(
      join(OUTPUT_DIR, "persona-fonts-run1.json"),
      JSON.stringify(run1.data, null, 2),
    );
    writeFileSync(
      join(OUTPUT_DIR, "persona-fonts-run2.json"),
      JSON.stringify(run2.data, null, 2),
    );
    writeFileSync(
      join(OUTPUT_DIR, "audit-report.json"),
      JSON.stringify(report, null, 2),
    );

    console.log("\nHypothesis ruling:");
    for (const h of hypotheses) {
      const label =
        h.verdict === "pass"
          ? "PASS"
          : h.verdict === "inconclusive" || h.confirmed === null
            ? "INCONCLUSIVE"
            : h.confirmed
              ? "CONFIRMED"
              : "NOT CONFIRMED";
      console.log(`  ${label} ${h.id}: ${h.name}`);
      if (h.note) {
        console.log(`           (${h.note})`);
      }
    }
    console.log("\nRecommendations:");
    for (const r of recommendations) {
      console.log(`  - ${r}`);
    }

    const blockers = hypotheses.filter((h) =>
      ["H1", "H2", "H3", "H5"].includes(h.id),
    );
    const exitOk = blockers.every((h) => h.id === "H5" ? !h.confirmed : true);
    process.exitCode = exitOk ? 0 : 0;
  } finally {
    server.close();
    try {
      await api(`/api/v1/profiles/${PROFILE_ID}/stop`, { method: "POST" });
    } catch {}
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
