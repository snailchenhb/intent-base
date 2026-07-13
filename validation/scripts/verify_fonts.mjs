/**
 * F-017 fonts verification (PR5.5 — L1 hard gates, CDP-native).
 *
 * Usage:
 *   node verify_fonts.mjs --profile <id> [--output dir]
 */
import { createServer } from "node:http";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  buildFontsGates,
  collectFontsProbe,
  getBrowserWebSocketUrl,
  openProbeTab,
  resolveFontProfile,
} from "./fonts_probe_lib.mjs";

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

async function launchProfile() {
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
  return devtoolsPort;
}

async function stopProfile() {
  try {
    await api(`/api/v1/profiles/${PROFILE_ID}/stop`, { method: "POST" });
  } catch {}
}

async function collectOnce(devtoolsPort, probeUrl, attempt = 1) {
  const target = await openProbeTab(devtoolsPort, probeUrl);
  const probeOrigin = new URL(probeUrl).origin;
  let browserWsUrl = null;
  try {
    browserWsUrl = await getBrowserWebSocketUrl(devtoolsPort);
  } catch {}
  const waitMs = 800 + attempt * 700;
  await new Promise((r) => setTimeout(r, waitMs));
  let data;
  try {
    data = await collectFontsProbe(
      target.webSocketDebuggerUrl,
      probeOrigin,
      browserWsUrl,
    );
  } catch (err) {
    if (attempt < 3) {
      return collectOnce(devtoolsPort, probeUrl, attempt + 1);
    }
    throw err;
  }
  const empty =
    !data?.measureWidths || Object.keys(data.measureWidths).length === 0;
  if (empty && attempt < 3) {
    return collectOnce(devtoolsPort, probeUrl, attempt + 1);
  }
  return data;
}

function probeLooksEmpty(run) {
  return (
    !run?.measureWidths || Object.keys(run.measureWidths).length === 0 || !run?.uaData
  );
}

function readLatestBrowserLogIcuFatal(profileId) {
  const logsDir = join(__dirname, "../../runtime/profiles", profileId, "logs");
  try {
    const names = readdirSync(logsDir)
      .filter((n) => n.startsWith("browser-") && n.endsWith(".log"))
      .sort();
    const latest = names.at(-1);
    if (!latest) return null;
    const text = readFileSync(join(logsDir, latest), "utf8");
    if (/icu_util\.cc|Invalid file descriptor to ICU/i.test(text)) {
      return join(logsDir, latest);
    }
  } catch {}
  return null;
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
    await stopProfile();
  } catch {}
  await new Promise((r) => setTimeout(r, 500));

  const { server, baseUrl } = await startStaticServer(pagesDir);
  const probeUrl = `${baseUrl}/fonts-probe.html`;

  try {
    let devtoolsPort = await launchProfile();
    await new Promise((r) => setTimeout(r, 800));
    const run1 = await collectOnce(devtoolsPort, probeUrl);

    await stopProfile();
    await new Promise((r) => setTimeout(r, 600));

    devtoolsPort = await launchProfile();
    await new Promise((r) => setTimeout(r, 800));
    const run2 = await collectOnce(devtoolsPort, probeUrl);

    const gates = buildFontsGates(run1, run2, persona);
    const passed = gates.filter((g) => g.ok).length;
    const total = gates.length;
    const ok = passed === total;
    const profile = resolveFontProfile(persona);

    const report = {
      profileId: PROFILE_ID,
      fontProfile: profile,
      persona: {
        seed: persona.seed,
        fontsSeed: persona.fontsSeed,
        fontProfileId: persona.fontProfileId ?? null,
        platformVersion: persona.uaMetadata?.platformVersion,
      },
      run1,
      run2,
      gates,
      summary: { passed, total, ok },
      timestamp: new Date().toISOString(),
    };

    console.log(`\nF-017 fonts gates: ${passed}/${total}`);
    for (const gate of gates) {
      console.log(`${gate.ok ? "PASS" : "FAIL"} ${gate.name}`);
      if (!gate.ok) {
        console.log(`  actual:   ${JSON.stringify(gate.actual)}`);
        console.log(`  expected: ${JSON.stringify(gate.expected)}`);
      }
    }

    if (OUTPUT_DIR) {
      mkdirSync(OUTPUT_DIR, { recursive: true });
      writeFileSync(
        join(OUTPUT_DIR, "fonts-report.json"),
        JSON.stringify(report, null, 2),
      );
    }

    if (!ok && (probeLooksEmpty(run1) || probeLooksEmpty(run2))) {
      const icuLog = readLatestBrowserLogIcuFatal(PROFILE_ID);
      if (icuLog) {
        console.error(
          `\nWin11/fresh-profile probe empty: ICU subprocess crash in browser log:\n  ${icuLog}`,
        );
        console.error(
          "Fix: rebuild profile-service (current_dir=chromium dir) and restart service, then retry.",
        );
      } else {
        console.error(
          "\nProbe payload empty — check runtime/profiles/<id>/logs/browser-*.log",
        );
      }
    }

    try {
      await stopProfile();
    } catch {}
    process.exitCode = ok ? 0 : 1;
  } catch (err) {
    try {
      await stopProfile();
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
