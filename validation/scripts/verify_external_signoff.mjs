/**
 * L3/L4 combined external sign-off from a p1-external artifact directory.
 *
 * Usage:
 *   node verify_external_signoff.mjs --dir validation/artifacts/rc2-external/<ts>
 *   node verify_external_signoff.mjs --dir <dir> --profile <id> --min-authenticity 90
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  buildBrowserscanSignoffGates,
  parseBrowserscanSignoff,
} from "./browserscan_signoff_lib.mjs";
import {
  buildCreepjsExternalGates,
  parseCreepjsConsolePasses,
  parseCreepjsExternal,
} from "./creepjs_external_lib.mjs";
import {
  buildSannysoftExternalGates,
  parseSannysoftExternal,
} from "./sannysoft_external_lib.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));

function getArg(name) {
  const flag = `--${name}`;
  const i = process.argv.indexOf(flag);
  if (i >= 0 && process.argv[i + 1] && !process.argv[i + 1].startsWith("--")) {
    return process.argv[i + 1];
  }
  return null;
}

function resolveExternalDir() {
  const dir = getArg("dir");
  if (!dir) throw new Error("--dir required");
  if (existsSync(join(dir, "html", "browserscan.html"))) return dir;
  const nested = join(dir, "external-sites");
  if (existsSync(join(nested, "html", "browserscan.html"))) return nested;
  throw new Error(`external HTML not found under ${dir}`);
}

function readOptional(path) {
  return existsSync(path) ? readFileSync(path, "utf8") : null;
}

function gateSummary(gates) {
  return {
    passed: gates.filter((g) => g.ok).length,
    total: gates.length,
    ok: gates.every((g) => g.ok),
  };
}

function buildPilotChecklist(report) {
  const lines = [
    "# L4 external sign-off checklist (auto-generated)",
    "",
    `Profile: ${report.profileId ?? "(not set)"}`,
    `Checked: ${report.checkedAt}`,
    `Artifact: ${report.externalDir}`,
    "",
    "## BrowserScan (L4)",
    "",
    `- [${report.browserscan?.pass ? "x" : " "}] authenticity ≥ ${report.minAuthenticity}% (${report.browserscan?.parsed?.authenticityScore ?? "?"}%)`,
    `- [${report.browserscan?.parsed?.fiveWarningsClear ? "x" : " "}] five BrowserScan warnings cleared`,
    `- [${report.browserscan?.gates?.find((g) => g.name === "browserscanTimezoneIpMatchesJs")?.ok ? "x" : " "}] Time Zone Based on IP ≈ Time Zone (JS)`,
    "",
    "## CreepJS (L3)",
    "",
  ];
  for (const gate of report.creepjs?.gates ?? []) {
    lines.push(`- [${gate.ok ? "x" : " "}] ${gate.name}`);
  }
  lines.push("", "## bot.sannysoft (L3)", "");
  for (const gate of report.sannysoft?.gates ?? []) {
    lines.push(`- [${gate.ok ? "x" : " "}] ${gate.name}`);
  }
  lines.push(
    "",
    "## Overall",
    "",
    `- Sign-off: **${report.pass ? "PASS" : "FAIL"}**`,
    "",
    "Manual: attach `screenshots/browserscan.png` to release evidence.",
  );
  return lines.join("\n");
}

async function main() {
  const externalDir = resolveExternalDir();
  const outputDir = getArg("output") ?? externalDir;
  const minAuthenticity = Number.parseInt(getArg("min-authenticity") ?? "90", 10);
  const skipGeoGates = process.argv.includes("--skip-geo-gates");
  const profileId = getArg("profile") ?? process.env.INTENT_BASE_PROFILE_ID ?? null;

  const bsHtml = readOptional(join(externalDir, "html", "browserscan.html"));
  const creepHtml = readOptional(join(externalDir, "html", "creepjs.html"));
  const sannyHtml = readOptional(join(externalDir, "html", "sannysoft.html"));

  let creepConsole = [];
  const reportPath = join(dirname(externalDir), "external-sites", "report.json");
  const reportPathAlt = join(externalDir, "report.json");
  const reportFile = existsSync(reportPathAlt) ? reportPathAlt : reportPath;
  if (existsSync(reportFile)) {
    try {
      const report = JSON.parse(readFileSync(reportFile, "utf8"));
      const creepTarget = (report.targets ?? []).find((t) => t.targetId === "creepjs");
      creepConsole = creepTarget?.console ?? [];
    } catch {}
  }

  const browserscanParsed = bsHtml ? parseBrowserscanSignoff(bsHtml) : null;
  const browserscanGates = browserscanParsed
    ? buildBrowserscanSignoffGates(browserscanParsed, {
        minAuthenticity,
        requireTimezoneMatch: !skipGeoGates,
      })
    : [{ name: "browserscanHtmlPresent", ok: false, actual: null, expected: "html" }];

  const creepParsed = creepHtml ? parseCreepjsExternal(creepHtml) : { sections: {} };
  if (creepConsole.length) {
    creepParsed.consolePasses = parseCreepjsConsolePasses(creepConsole);
  }
  const creepGates = buildCreepjsExternalGates(creepParsed, {
    allowConsoleFallback: true,
    preferConsole: skipGeoGates,
  });

  const sannyParsed = sannyHtml ? parseSannysoftExternal(sannyHtml) : null;
  const sannyGates = sannyParsed
    ? buildSannysoftExternalGates(sannyParsed)
    : [{ name: "sannysoftHtmlPresent", ok: false, actual: null, expected: "html" }];

  const geoReportPath = getArg("geo-report");
  let geoReport = null;
  if (geoReportPath && existsSync(geoReportPath)) {
    geoReport = JSON.parse(readFileSync(geoReportPath, "utf8"));
  }

  const browserscanSummary = gateSummary(browserscanGates);
  const creepSummary = gateSummary(creepGates);
  const sannySummary = gateSummary(sannyGates);

  const pass =
    browserscanSummary.ok &&
    creepSummary.ok &&
    sannySummary.ok;

  const htmlLieWarnings =
    creepParsed?.consolePasses?.allCorePassed &&
    (Object.values(creepParsed?.sections ?? {}).some((s) => s?.flagged) ||
      creepParsed?.intlLie)
      ? {
          sections: Object.entries(creepParsed.sections ?? {})
            .filter(([, sec]) => sec?.flagged)
            .map(([k]) => k),
          intlLie: creepParsed.intlLie ?? false,
        }
      : null;

  const report = {
    profileId,
    externalDir: externalDir.replace(/\\/g, "/"),
    minAuthenticity,
    geoReport: geoReport?.summary ?? null,
    browserscan: {
      parsed: browserscanParsed,
      gates: browserscanGates,
      ...browserscanSummary,
      pass: browserscanSummary.ok,
    },
    creepjs: {
      parsed: creepParsed,
      gates: creepGates,
      ...creepSummary,
      pass: creepSummary.ok,
    },
    sannysoft: {
      parsed: sannyParsed,
      gates: sannyGates,
      ...sannySummary,
      pass: sannySummary.ok,
    },
    htmlLieWarnings,
    pass,
    checkedAt: new Date().toISOString(),
  };

  mkdirSync(outputDir, { recursive: true });
  writeFileSync(join(outputDir, "signoff-report.json"), JSON.stringify(report, null, 2));
  writeFileSync(
    join(outputDir, "l4_signoff_checklist.md"),
    buildPilotChecklist(report),
  );

  console.log(`\nExternal sign-off: ${pass ? "PASS" : "FAIL"}`);
  console.log(
    `  BrowserScan L4: ${browserscanSummary.passed}/${browserscanSummary.total}` +
      ` (authenticity ${browserscanParsed?.authenticityScore ?? "?"}%)`,
  );
  console.log(`  CreepJS L3:     ${creepSummary.passed}/${creepSummary.total}`);
  console.log(`  sannysoft L3:   ${sannySummary.passed}/${sannySummary.total}`);
  console.log(`  wrote ${join(outputDir, "signoff-report.json")}`);

  process.exitCode = pass ? 0 : 2;
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
