/**
 * F-015 step 5: BrowserScan external capture (p1-external preset).
 *
 * Usage:
 *   node dist/collect_f015_browserscan.js --profile <id> \
 *       --output validation/artifacts/f015-diagnostic/<ts>/05-browserscan-run \
 *       [--timeout-ms 180000] [--readiness-timeout-ms 60000]
 */

import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { runDetection } from "@intent-base/detection-runner";

import { parseBrowserscanHardwareFile } from "./parse_browserscan_hardware.js";
import { getFlag, requireProfileId } from "./_util.js";

const DEFAULT_SERVICE_URL = "http://127.0.0.1:17390";

async function fetchPersonaHardware(
  serviceUrl: string,
  profileId: string,
): Promise<{ hardwareConcurrency: number; deviceMemory: number; seed: string } | null> {
  try {
    const res = await fetch(`${serviceUrl}/api/v1/profiles/${profileId}/persona`);
    if (!res.ok) return null;
    const persona = (await res.json()) as {
      hardwareConcurrency?: number;
      deviceMemory?: number;
      seed?: string;
    };
    return {
      hardwareConcurrency: Number(persona.hardwareConcurrency ?? 0),
      deviceMemory: Number(persona.deviceMemory ?? 0),
      seed: String(persona.seed ?? ""),
    };
  } catch {
    return null;
  }
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const profileId = requireProfileId(args);
  const serviceUrl = getFlag(args, "service-url") ?? DEFAULT_SERVICE_URL;
  const outDir = getFlag(args, "output");
  if (!outDir) throw new Error("--output required");
  mkdirSync(outDir, { recursive: true });

  const timeoutMs = Number.parseInt(getFlag(args, "timeout-ms") ?? "180000", 10);

  console.log("F-015 step 5 (p1-external) ->", outDir);

  const { report } = await runDetection({
    profileId,
    serviceUrl,
    outputDir: outDir,
    suite: "basic",
    presets: ["p1-external"],
    urls: [],
    timeoutMs,
    screenshot: true,
    keepOpen: false,
  });

  const browserscan = report.targets.find((t) => t.targetId === "browserscan");
  const basic = report.targets.find((t) => t.targetId === "basic");
  const persona = await fetchPersonaHardware(serviceUrl, profileId);

  let parsedHardware = null;
  const htmlRel = browserscan?.htmlPath;
  if (htmlRel) {
    const htmlAbs = path.join(outDir, htmlRel);
    try {
      parsedHardware = parseBrowserscanHardwareFile(htmlAbs);
    } catch (err) {
      parsedHardware = {
        cpuCores: null,
        memoryGb: null,
        source: "none" as const,
        notes: [`parse failed: ${String(err)}`],
      };
    }
  }

  const rawHc = (browserscan?.data as { hardwareConcurrency?: number } | null)
    ?.hardwareConcurrency;
  const rawMem = (browserscan?.data as { deviceMemory?: number } | null)
    ?.deviceMemory;

  const uiMatchesPersona =
    persona != null &&
    parsedHardware != null &&
    parsedHardware.cpuCores != null &&
    parsedHardware.memoryGb != null
      ? parsedHardware.cpuCores === persona.hardwareConcurrency &&
        parsedHardware.memoryGb === persona.deviceMemory
      : null;

  const compare = {
    profileId,
    personaExpected: persona,
    basicProbe: basic?.data ?? null,
    browserscanRaw: browserscan?.data ?? null,
    parsedHardware,
    uiMatchesPersona,
    rawMatchesPersona:
      persona != null && rawHc != null && rawMem != null
        ? rawHc === persona.hardwareConcurrency && rawMem === persona.deviceMemory
        : null,
    browserscanErrors: browserscan?.errors ?? [],
    externalErrors: report.targets
      .filter((t) => t.kind === "external")
      .map((t) => ({ id: t.targetId, errors: t.errors })),
    browserscanScreenshot: browserscan?.screenshotPath ?? null,
    browserscanHtml: browserscan?.htmlPath ?? null,
    comparisonNotes: [
      "raw fallback uses navigator.* at collection time.",
      "parsedHardware reads UI/archived HTML after readiness probe.",
      "F-015 closed when both raw and UI match persona after P2 H1 hook.",
    ],
  };

  writeFileSync(
    path.join(outDir, "05-browserscan-compare.json"),
    JSON.stringify(compare, null, 2),
    "utf8",
  );
  writeFileSync(
    path.join(outDir, "report.json"),
    JSON.stringify(report, null, 2),
    "utf8",
  );
  console.log("wrote", path.join(outDir, "05-browserscan-compare.json"));
  console.log(
    "browserscan errors:",
    browserscan?.errors.length ?? 0,
    "uiMatchesPersona:",
    uiMatchesPersona,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
