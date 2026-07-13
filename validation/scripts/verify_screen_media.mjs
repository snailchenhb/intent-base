/**
 * F-016 screen / cssMedia verification (PR4 — core gates, CDP-native).
 *
 * Usage:
 *   node verify_screen_media.mjs --profile <id> [--output dir]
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
const OUTPUT_DIR = getArg("output");

async function api(path, init) {
  const res = await fetch(`${SERVICE_URL}${path}`, init);
  const body = await res.text();
  if (!res.ok) {
    throw new Error(`${init?.method ?? "GET"} ${path} -> ${res.status}: ${body}`);
  }
  return body ? JSON.parse(body) : null;
}

function contentType(name) {
  if (name.endsWith(".html")) return "text/html; charset=utf-8";
  return "application/octet-stream";
}

function startStaticServer(pagesDir) {
  return new Promise((resolve, reject) => {
    const server = createServer((req, res) => {
      const raw = (req.url ?? "/").replace(/^\//, "").split("?")[0];
      const name = raw || "screen-media-probe.html";
      const file = join(pagesDir, name);
      try {
        const data = readFileSync(file);
        res.writeHead(200, { "Content-Type": contentType(name) });
        res.end(data);
      } catch {
        res.writeHead(404);
        res.end("not found");
      }
    });
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const port = server.address().port;
      resolve({ server, baseUrl: `http://127.0.0.1:${port}` });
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

async function evaluateCollect(wsUrl) {
  return cdpRun(wsUrl, async (send) => {
    await new Promise((r) => setTimeout(r, 2000));
    const { result } = await send("Runtime.evaluate", {
      expression: "window.__intentBaseCollect()",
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

function effectiveTaskbarHeight(screen) {
  return screen.taskbarReservedHeight > 0 ? screen.taskbarReservedHeight : 40;
}

function buildGates(probe, persona) {
  const screen = persona.screen ?? {};
  const width = screen.width;
  const height = screen.height;
  const dpr = screen.deviceScaleFactor ?? 1;
  const taskbar = effectiveTaskbarHeight(screen);
  const expectedAvailHeight = height - taskbar;
  const d = probe.derived ?? {};

  return [
    {
      name: "screenMatchesPersona",
      ok:
        probe.screen?.width === width &&
        probe.screen?.height === height &&
        Math.abs((probe.window?.devicePixelRatio ?? 0) - dpr) < 0.01,
      actual: {
        width: probe.screen?.width,
        height: probe.screen?.height,
        dpr: probe.window?.devicePixelRatio,
      },
      expected: { width, height, dpr },
    },
    {
      name: "availHasTaskbarInset",
      ok: d.availHasTaskbarInset === true,
      actual: {
        availHeight: probe.screen?.availHeight,
        screenHeight: probe.screen?.height,
      },
      expected: { availHeight: expectedAvailHeight },
    },
    {
      name: "noTaskbarTellFalse",
      ok: d.noTaskbarTellFalse === true,
      actual: probe.headless?.noTaskbarTell,
      expected: false,
    },
    {
      name: "deviceWidthQueryMatchScreen",
      ok:
        d.deviceWidthQueryMatchScreen === true ||
        d.directDeviceWidthMatchScreen === true,
      actual: {
        binarySearch: probe.cssMedia?.deviceWidthQuery,
        directMatch: probe.cssMedia?.directDeviceWidthMatch,
      },
      expected: width,
    },
    {
      name: "deviceHeightQueryMatchScreen",
      ok:
        d.deviceHeightQueryMatchScreen === true ||
        d.directDeviceHeightMatchScreen === true,
      actual: {
        binarySearch: probe.cssMedia?.deviceHeightQuery,
        directMatch: probe.cssMedia?.directDeviceHeightMatch,
      },
      expected: height,
    },
    {
      name: "resolutionMatchesDpr",
      ok: d.resolutionMatchesDpr === true,
      actual: probe.cssMedia?.resolutionMatchesDpr,
      expected: true,
    },
    {
      name: "innerWidthLessThanScreen",
      ok: d.innerWidthLessThanScreen === true,
      actual: probe.window?.innerWidth,
      expected: `< ${width}`,
    },
    {
      name: "headlessPdfPluginsOk",
      ok: d.headlessPdfPluginsOk === true,
      actual: {
        pdfViewerEnabled: probe.headless?.pdfViewerEnabled,
        pluginCount: probe.headless?.pluginCount,
      },
      expected: true,
    },
  ];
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

  try {
    await api(`/api/v1/profiles/${PROFILE_ID}/stop`, { method: "POST" });
  } catch {}
  await new Promise((resolve) => setTimeout(resolve, 500));

  const { server, baseUrl } = await startStaticServer(pagesDir);
  const probeUrl = `${baseUrl}/screen-media-probe.html`;

  try {
    const launch = await api(`/api/v1/profiles/${PROFILE_ID}/launch`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    });
    const devtoolsPort = launch?.devtoolsPort;
    if (!devtoolsPort) {
      throw new Error(
        `launch response missing devtoolsPort: ${JSON.stringify(launch)}`,
      );
    }

    await new Promise((resolve) => setTimeout(resolve, 500));
    const target = await openProbeTab(devtoolsPort, probeUrl);
    const probe = await evaluateCollect(target.webSocketDebuggerUrl);
    const gates = buildGates(probe, persona);
    const passed = gates.filter((g) => g.ok).length;
    const total = gates.length;
    const ok = passed === total;

    const report = {
      profileId: PROFILE_ID,
      personaHash: persona.personaHash ?? null,
      probe,
      gates,
      summary: { passed, total, ok },
      timestamp: new Date().toISOString(),
    };

    console.log(`\nF-016 screen/media gates: ${passed}/${total}`);
    for (const gate of gates) {
      console.log(`${gate.ok ? "PASS" : "FAIL"} ${gate.name}`);
      if (!gate.ok) {
        console.log(`  actual:   ${JSON.stringify(gate.actual)}`);
        console.log(`  expected: ${JSON.stringify(gate.expected)}`);
      }
    }

    if (OUTPUT_DIR) {
      mkdirSync(OUTPUT_DIR, { recursive: true });
      writeFileSync(join(OUTPUT_DIR, "screen-media-report.json"), JSON.stringify(report, null, 2));
    }

    try {
      await api(`/api/v1/profiles/${PROFILE_ID}/stop`, { method: "POST" });
    } catch {}
    process.exitCode = ok ? 0 : 1;
  } catch (err) {
    try {
      await api(`/api/v1/profiles/${PROFILE_ID}/stop`, { method: "POST" });
    } catch {}
    throw err;
  } finally {
    server.close();
  }
}

main()
  .then(() => {
    process.exit(process.exitCode ?? 0);
  })
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
