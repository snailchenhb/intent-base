/**
 * F-014 WebGL verification (PR7.4 — includes lie gates).
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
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
import { buildWebglGates, resolveWebglProfileId } from "./webgl_probe_lib.mjs";
import {
  analyzeCreepjsFirewall,
  CREEPJS_WEBGL_COLLECT_JS,
} from "./webgl_creepjs_firewall_lib.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const PROFILE_ID = resolveProfileId(argv);
const OUTPUT_DIR = getArg(argv, "output");
const SERVICE_URL = getArg(argv, "service-url") ?? DEFAULT_SERVICE_URL;

async function main() {
  const personaPath = join(
    __dirname,
    "../../runtime/profiles",
    PROFILE_ID,
    "persona.json",
  );
  const persona = JSON.parse(readFileSync(personaPath, "utf8"));
  const pagesDir = join(__dirname, "../../tools/detection-pages");
  const expectations = JSON.parse(
    readFileSync(join(pagesDir, "webgl-profile-expectations.json"), "utf8"),
  );
  const profileKey = resolveWebglProfileId(persona);
  const expect = expectations[profileKey];
  if (!expect) throw new Error(`no webgl expectations for ${profileKey}`);

  const { server, baseUrl } = await startStaticServer(pagesDir);
  try {
    const probe = await launchAndCollect({
      serviceUrl: SERVICE_URL,
      profileId: PROFILE_ID,
      probeUrl: `${baseUrl}/webgl-deep-probe.html`,
      evalWaitMs: 2500,
      timeoutMs: 120000,
    });
    const firewallCollected = await launchAndCollect({
      serviceUrl: SERVICE_URL,
      profileId: PROFILE_ID,
      probeUrl: `${baseUrl}/webgl-deep-probe.html`,
      expression: CREEPJS_WEBGL_COLLECT_JS,
      evalWaitMs: 500,
      timeoutMs: 120000,
    });
    const firewall = analyzeCreepjsFirewall(firewallCollected.parameters);
    probe.derived = {
      ...probe.derived,
      creepjsFirewall: firewall,
      creepjsFirewallClean: !firewall.lowerEntropyWebGL,
    };
    const gates = buildWebglGates(probe, persona, expect);
    const ok = printGateReport("F-014 webgl-deep gates", gates);
    const report = {
      profileId: PROFILE_ID,
      webglParamsProfile: profileKey,
      probe,
      gates,
      summary: { passed: gates.filter((g) => g.ok).length, total: gates.length, ok },
      timestamp: new Date().toISOString(),
    };
    if (OUTPUT_DIR) {
      mkdirSync(OUTPUT_DIR, { recursive: true });
      writeFileSync(join(OUTPUT_DIR, "webgl-report.json"), JSON.stringify(report, null, 2));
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
