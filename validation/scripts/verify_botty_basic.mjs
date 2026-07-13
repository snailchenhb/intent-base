/**
 * PR7.2 botty-basic verification.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  DEFAULT_SERVICE_URL,
  api,
  cdpRun,
  getArg,
  openProbeTab,
  printGateReport,
  resolveProfileId,
  startStaticServer,
} from "./probe_cdp_lib.mjs";
import { buildBottyBasicGates, collectBottyPages } from "./botty_probe_lib.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const PROFILE_ID = resolveProfileId(argv);
const OUTPUT_DIR = getArg(argv, "output");
const SERVICE_URL = getArg(argv, "service-url") ?? DEFAULT_SERVICE_URL;
const SKIP_PERF = argv.includes("--skip-perf");

async function main() {
  const pagesDir = join(__dirname, "../../tools/detection-pages");
  try {
    await api(SERVICE_URL, `/api/v1/profiles/${PROFILE_ID}/stop`, { method: "POST" });
  } catch {}
  await new Promise((r) => setTimeout(r, 400));

  const { server, baseUrl } = await startStaticServer(pagesDir);
  try {
    const launch = await api(SERVICE_URL, `/api/v1/profiles/${PROFILE_ID}/launch`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    });
    await new Promise((r) => setTimeout(r, 500));
    const target = await openProbeTab(
      launch.devtoolsPort,
      `${baseUrl}/botty-suite-probe.html`,
    );
    const collected = await collectBottyPages(
      target.webSocketDebuggerUrl,
      baseUrl,
      cdpRun,
      {
        devtoolsPort: launch.devtoolsPort,
        probeOrigin: baseUrl,
        includePerf: !SKIP_PERF,
        includeMediaTwice: true,
      },
    );

    const gates = buildBottyBasicGates(
      collected.basic,
      collected.perfMem,
      collected.media,
      collected.media2,
      collected.basic2,
    );
    const ok = printGateReport("PR7 botty-basic gates", gates);
    const report = {
      profileId: PROFILE_ID,
      collected,
      gates,
      summary: { passed: gates.filter((g) => g.ok).length, total: gates.length, ok },
      timestamp: new Date().toISOString(),
    };
    if (OUTPUT_DIR) {
      mkdirSync(OUTPUT_DIR, { recursive: true });
      writeFileSync(join(OUTPUT_DIR, "botty-report.json"), JSON.stringify(report, null, 2));
    }
    try {
      await api(SERVICE_URL, `/api/v1/profiles/${PROFILE_ID}/stop`, { method: "POST" });
    } catch {}
    process.exitCode = ok ? 0 : 1;
  } finally {
    server.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
