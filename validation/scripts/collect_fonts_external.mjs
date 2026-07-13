/**
 * F-017 PR5.6 — local fonts gates + CreepJS / FingerprintJS external archive.
 *
 * Usage:
 *   node collect_fonts_external.mjs --profile <id> [--skip-local] [--output dir]
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { runDetection } from "@intent-base/detection-runner";

const __dirname = dirname(fileURLToPath(import.meta.url));
const NODE = process.env.NODE ?? "node";

function getArg(name) {
  const flag = `--${name}`;
  const i = process.argv.indexOf(flag);
  if (i >= 0 && process.argv[i + 1] && !process.argv[i + 1].startsWith("--")) {
    return process.argv[i + 1];
  }
  return null;
}

function hasFlag(name) {
  return process.argv.includes(`--${name}`);
}

const PROFILE_ID =
  getArg("profile") ??
  process.env.INTENT_BASE_PROFILE_ID ??
  "profile_4cd650c103ec46dd90debdb0866fb867";
const SERVICE_URL = process.env.INTENT_BASE_SERVICE_URL ?? "http://127.0.0.1:17390";
const SKIP_LOCAL = hasFlag("skip-local");
const OUTPUT_DIR =
  getArg("output") ??
  join(
    __dirname,
    "../artifacts/f017-external",
    new Date().toISOString().replace(/[:.]/g, "-"),
  );

function externalReview(profileId, localOk, report) {
  const lines = [
    "# F-017 fonts — external archive review",
    "",
    `Profile: \`${profileId}\``,
    `Local verify_fonts: ${localOk == null ? "skipped" : localOk ? "PASS" : "FAIL"}`,
    "",
    "## CreepJS (fonts / lpv)",
    "",
    "- [ ] Fonts block not red",
    "- [ ] Worker lpv: font-inferred OS matches UA-CH platformVersion",
    "- [ ] No trash flag for LFA vs measureText inconsistency",
    "- [ ] Win10 persona: Segoe Fluent Icons not loadable",
    "- [ ] Win11 persona: Segoe Fluent Icons loadable",
    "",
    "## FingerprintJS demo",
    "",
    "- [ ] fonts component loads without error",
    "- [ ] Detected font set stable on reload (compare HTML if re-run)",
    "- [ ] fontPreferences not flagged as anomalous",
    "",
    "## Artifacts",
    "",
    "| site | screenshot | html | status |",
    "| --- | --- | --- | --- |",
  ];

  for (const t of report.targets.filter((x) => x.kind === "external")) {
    const status = t.errors.length === 0 ? "loaded" : `error (${t.errors.length})`;
    lines.push(
      `| ${t.targetId} | ${t.screenshotPath ?? "-"} | ${t.htmlPath ?? "-"} | ${status} |`,
    );
  }

  lines.push("");
  lines.push("Evidence root: `" + OUTPUT_DIR.replace(/\\/g, "/") + "`");
  return lines.join("\n");
}

async function main() {
  mkdirSync(OUTPUT_DIR, { recursive: true });

  let localOk = null;
  if (!SKIP_LOCAL) {
    console.log("[local] verify_fonts.mjs …");
    const verifyScript = join(__dirname, "verify_fonts.mjs");
    const res = spawnSync(
      NODE,
      [verifyScript, "--profile", PROFILE_ID, "--output", join(OUTPUT_DIR, "local")],
      { stdio: "inherit", env: process.env },
    );
    localOk = res.status === 0;
    if (!localOk) {
      console.warn("verify_fonts failed — continuing external archive for evidence");
    }
  }

  console.log("[external] CreepJS + FingerprintJS …");
  const { report, reportPath } = await runDetection({
    profileId: PROFILE_ID,
    serviceUrl: SERVICE_URL,
    outputDir: join(OUTPUT_DIR, "external"),
    suite: "basic",
    presets: ["fonts-external"],
    urls: [],
    timeoutMs: 120_000,
    screenshot: true,
    keepOpen: false,
  });

  const reviewPath = join(OUTPUT_DIR, "fonts-external-review.md");
  writeFileSync(
    reviewPath,
    externalReview(PROFILE_ID, localOk, report),
    "utf8",
  );

  const summary = {
    profileId: PROFILE_ID,
    localVerifyFonts: localOk,
    externalReport: reportPath,
    reviewPath,
    targets: report.targets.map((t) => ({
      id: t.targetId,
      kind: t.kind,
      errors: t.errors,
      screenshotPath: t.screenshotPath,
      htmlPath: t.htmlPath,
    })),
    timestamp: new Date().toISOString(),
  };
  writeFileSync(
    join(OUTPUT_DIR, "summary.json"),
    JSON.stringify(summary, null, 2),
    "utf8",
  );

  console.log("wrote", reviewPath);
  console.log("wrote", join(OUTPUT_DIR, "summary.json"));

  const externalFailed = report.targets.some(
    (t) => t.kind === "external" && t.errors.length > 0,
  );
  if (localOk === false || externalFailed) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
