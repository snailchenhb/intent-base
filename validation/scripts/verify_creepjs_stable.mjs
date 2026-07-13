/**
 * PR7.3 creepjs-stable verification.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  DEFAULT_SERVICE_URL,
  getArg,
  launchAndCollect,
  printGateReport,
  resolveProfileId,
  startStaticServer,
} from "./probe_cdp_lib.mjs";
import { buildCreepjsStableGates } from "./creepjs_probe_lib.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const PROFILE_ID = resolveProfileId(argv);
const OUTPUT_DIR = getArg(argv, "output");
const SERVICE_URL = getArg(argv, "service-url") ?? DEFAULT_SERVICE_URL;

async function main() {
  const pagesDir = join(__dirname, "../../tools/detection-pages");
  const { server, baseUrl } = await startStaticServer(pagesDir);
  try {
    const probeA = await launchAndCollect({
      serviceUrl: SERVICE_URL,
      profileId: PROFILE_ID,
      probeUrl: `${baseUrl}/creepjs-stable-probe.html`,
      evalWaitMs: 2000,
    });
    const probeB = await launchAndCollect({
      serviceUrl: SERVICE_URL,
      profileId: PROFILE_ID,
      probeUrl: `${baseUrl}/creepjs-stable-probe.html`,
      evalWaitMs: 2000,
    });
    const gates = buildCreepjsStableGates(probeA, probeB);
    const ok = printGateReport("PR7 creepjs-stable gates", gates);
    const report = {
      profileId: PROFILE_ID,
      probeA,
      probeB,
      gates,
      summary: { passed: gates.filter((g) => g.ok).length, total: gates.length, ok },
      timestamp: new Date().toISOString(),
    };
    if (OUTPUT_DIR) {
      mkdirSync(OUTPUT_DIR, { recursive: true });
      writeFileSync(
        join(OUTPUT_DIR, "creepjs-stable-report.json"),
        JSON.stringify(report, null, 2),
      );
    }
    process.exitCode = ok ? 0 : 1;
  } finally {
    server.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
