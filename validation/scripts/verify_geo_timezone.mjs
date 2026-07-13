/**
 * F-013 geo / timezone alignment verification (PR6).
 *
 * Usage:
 *   node verify_geo_timezone.mjs --profile <id> [--output dir]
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
const ARTIFACT_HTML = getArg("artifact");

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
      const name = raw || "locale-probe.html";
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

function cdpRun(wsUrl, handlers, timeoutMs = 60000) {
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
    ws.addEventListener("error", (e) => cleanup(e.error ?? new Error("CDP error")));
    ws.addEventListener("close", () => {
      if (!closed) cleanup(new Error("CDP closed early"));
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

async function collectJsTimezone(devtoolsPort, probeUrl) {
  const base = `http://127.0.0.1:${devtoolsPort}`;
  const openRes = await fetch(
    `${base}/json/new?${encodeURIComponent(probeUrl)}`,
    { method: "PUT" },
  );
  if (!openRes.ok) throw new Error(`devtools open failed: ${openRes.status}`);
  const target = await openRes.json();
  return cdpRun(target.webSocketDebuggerUrl, async (send) => {
    const { result } = await send("Runtime.evaluate", {
      expression: `(window.__intentBaseCollect ? window.__intentBaseCollect() : {
        timezone: { resolved: Intl.DateTimeFormat().resolvedOptions().timeZone }
      })`,
      returnByValue: true,
    });
    if (result.exceptionDetails) {
      throw new Error(result.exceptionDetails.text ?? "evaluate failed");
    }
    return result.value;
  });
}

function parseBrowserscanTimezone(html) {
  if (!html) return { ipTimezone: null, jsTimezone: null };
  const ip =
    html.match(/Time Zone Based on IP[\s\S]{0,400}?(America\/[^\s<"]+|Europe\/[^\s<"]+|Asia\/[^\s<"]+)/i)?.[1] ??
    null;
  const js =
    html.match(/Time Zone \(JS\)[\s\S]{0,400}?(America\/[^\s<"]+|Europe\/[^\s<"]+|Asia\/[^\s<"]+)/i)?.[1] ??
    null;
  return { ipTimezone: ip, jsTimezone: js };
}

function buildGates(preview, jsProbe, browserscan) {
  const personaTz = preview.persona?.timezoneId;
  const proxyTz = preview.proxyGeo?.timezone ?? preview.suggestedTimezoneId;
  const jsTz =
    jsProbe?.timezone?.resolved ??
    jsProbe?.intl?.dateTimeFormat?.timeZone ??
    jsProbe?.timezone;
  const tzMismatchWarning = (preview.warnings ?? []).some(
    (w) => w.code === "TIMEZONE_PROXY_COUNTRY_MISMATCH",
  );

  const gates = [
    {
      name: "personaTimezonePresent",
      ok: typeof personaTz === "string" && personaTz.length > 0,
      actual: personaTz,
      expected: "non-empty",
    },
    {
      name: "proxyGeoTimezoneAvailable",
      ok: typeof proxyTz === "string" && proxyTz.length > 0,
      actual: proxyTz,
      expected: "from latest proxy check",
    },
    {
      name: "previewTimezoneAligned",
      ok: preview.timezoneAligned === true,
      actual: { personaTz, proxyTz, timezoneAligned: preview.timezoneAligned },
      expected: true,
    },
    {
      name: "noTimezoneMismatchWarning",
      ok: !tzMismatchWarning,
      actual: preview.warnings,
      expected: "no TIMEZONE_PROXY_COUNTRY_MISMATCH",
    },
    {
      name: "jsTimezoneMatchesPersona",
      ok: jsTz === personaTz,
      actual: jsTz,
      expected: personaTz,
    },
  ];

  if (browserscan?.ipTimezone || browserscan?.jsTimezone) {
    gates.push({
      name: "browserscanTimezoneAligned",
      ok:
        browserscan.ipTimezone != null &&
        browserscan.jsTimezone != null &&
        browserscan.ipTimezone === browserscan.jsTimezone,
      actual: browserscan,
      expected: "IP timezone == JS timezone",
    });
  }

  return gates;
}

async function main() {
  const pagesDir = join(__dirname, "../../tools/detection-pages");
  const preview = await api(
    `/api/v1/profiles/${PROFILE_ID}/persona/preview`,
  );

  try {
    await api(`/api/v1/profiles/${PROFILE_ID}/stop`, { method: "POST" });
  } catch {}
  await new Promise((r) => setTimeout(r, 400));

  const { server, baseUrl } = await startStaticServer(pagesDir);
  const probeUrl = `${baseUrl}/locale-probe.html`;

  let jsProbe = null;
  try {
    const launch = await api(`/api/v1/profiles/${PROFILE_ID}/launch`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    });
    await new Promise((r) => setTimeout(r, 600));
    jsProbe = await collectJsTimezone(launch.devtoolsPort, probeUrl);
    try {
      await api(`/api/v1/profiles/${PROFILE_ID}/stop`, { method: "POST" });
    } catch {}
  } finally {
    server.close();
  }

  let browserscan = null;
  if (ARTIFACT_HTML) {
    try {
      browserscan = parseBrowserscanTimezone(readFileSync(ARTIFACT_HTML, "utf8"));
    } catch (err) {
      browserscan = { error: String(err) };
    }
  }

  const gates = buildGates(preview, jsProbe, browserscan);
  const passed = gates.filter((g) => g.ok).length;
  const total = gates.length;
  const ok = passed === total;

  const report = {
    profileId: PROFILE_ID,
    preview,
    jsProbe,
    browserscan,
    gates,
    summary: { passed, total, ok },
    timestamp: new Date().toISOString(),
  };

  console.log(`\nF-013 geo/timezone gates: ${passed}/${total}`);
  for (const gate of gates) {
    console.log(`${gate.ok ? "PASS" : "FAIL"} ${gate.name}`);
    if (!gate.ok) {
      console.log(`  actual:   ${JSON.stringify(gate.actual)}`);
      console.log(`  expected: ${JSON.stringify(gate.expected)}`);
    }
  }

  if (OUTPUT_DIR) {
    mkdirSync(OUTPUT_DIR, { recursive: true });
    writeFileSync(join(OUTPUT_DIR, "geo-timezone-report.json"), JSON.stringify(report, null, 2));
  }

  process.exitCode = ok ? 0 : 1;
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
