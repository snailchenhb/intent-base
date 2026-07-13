/**
 * F-010 audio verification — render-time commit + copyToChannel trap.
 *
 * Usage:
 *   node verify_audio_f010.mjs --profile <id> [--output dir] [--service-url url]
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { buildAudioF010Gates, buildF010Checklist } from "./audio_probe_lib.mjs";
import {
  DEFAULT_SERVICE_URL,
  getArg,
  launchAndCollect,
  printGateReport,
  resolveProfileId,
  startStaticServer,
} from "./probe_cdp_lib.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));

async function main() {
  const argv = process.argv.slice(2);
  const profileId = resolveProfileId(argv);
  const outputDir = getArg(argv, "output");
  const serviceUrl = getArg(argv, "service-url") ?? DEFAULT_SERVICE_URL;

  const pagesDir = join(__dirname, "../../tools/detection-pages");
  const { server, baseUrl } = await startStaticServer(pagesDir);
  try {
    const probeUrl = `${baseUrl}/canvas-audio-webrtc.html`;
    const probeA = await launchAndCollect({
      serviceUrl,
      profileId,
      probeUrl,
      evalWaitMs: 2500,
    });
    const probeB = await launchAndCollect({
      serviceUrl,
      profileId,
      probeUrl,
      evalWaitMs: 2500,
    });

    const gates = buildAudioF010Gates(probeA, probeB);
    const ok = printGateReport("F-010 audio gates", gates);

    const report = {
      profileId,
      serviceUrl,
      probeA,
      probeB,
      gates,
      pass: ok,
      checkedAt: new Date().toISOString(),
    };

    if (outputDir) {
      mkdirSync(outputDir, { recursive: true });
      writeFileSync(join(outputDir, "audio-f010-report.json"), JSON.stringify(report, null, 2));
      writeFileSync(
        join(outputDir, "f010-audio-checklist.md"),
        buildF010Checklist({ ...report, chromePath: process.env.INTENT_BASE_CHROME }),
      );
      console.log(`  wrote ${join(outputDir, "audio-f010-report.json")}`);
    }

    process.exitCode = ok ? 0 : 2;
  } finally {
    server.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
