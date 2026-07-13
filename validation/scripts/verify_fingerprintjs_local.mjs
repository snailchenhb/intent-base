/**
 * PR7.1 fingerprintjs-local verification.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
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
import { buildFingerprintjsGates } from "./fingerprintjs_probe_lib.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const PROFILE_ID = resolveProfileId(argv);
const OUTPUT_DIR = getArg(argv, "output");
const SERVICE_URL = getArg(argv, "service-url") ?? DEFAULT_SERVICE_URL;

async function main() {
  const persona = JSON.parse(
    readFileSync(
      join(__dirname, "../../runtime/profiles", PROFILE_ID, "persona.json"),
      "utf8",
    ),
  );
  const pagesDir = join(__dirname, "../../tools/detection-pages");
  const { server, baseUrl } = await startStaticServer(pagesDir);
  try {
    const probeA = await launchAndCollect({
      serviceUrl: SERVICE_URL,
      profileId: PROFILE_ID,
      probeUrl: `${baseUrl}/fingerprintjs-local-probe.html`,
    });
    const probeB = await launchAndCollect({
      serviceUrl: SERVICE_URL,
      profileId: PROFILE_ID,
      probeUrl: `${baseUrl}/fingerprintjs-local-probe.html`,
    });
    const { gates, visitorId } = buildFingerprintjsGates(probeA, probeB, persona);
    const ok = printGateReport("PR7 fingerprintjs-local gates", gates);
    const report = {
      profileId: PROFILE_ID,
      visitorId,
      components: probeA?.components,
      gates,
      summary: { passed: gates.filter((g) => g.ok).length, total: gates.length, ok },
      timestamp: new Date().toISOString(),
    };
    if (OUTPUT_DIR) {
      mkdirSync(OUTPUT_DIR, { recursive: true });
      writeFileSync(
        join(OUTPUT_DIR, "fingerprintjs-local-report.json"),
        JSON.stringify(report, null, 2),
      );
      writeFileSync(
        join(OUTPUT_DIR, "components.json"),
        JSON.stringify(probeA?.components ?? {}, null, 2),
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
