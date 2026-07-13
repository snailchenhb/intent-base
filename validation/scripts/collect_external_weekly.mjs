/**
 * PR6 weekly external archive: geo/timezone gates + p1-external collection.
 *
 * Usage:
 *   node collect_external_weekly.mjs --profile <id> [--skip-external] [--output dir]
 */
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  parseBrowserscanSignoff,
} from "./browserscan_signoff_lib.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = join(__dirname, "../..");
const SERVICE_URL = process.env.INTENT_BASE_SERVICE_URL ?? "http://127.0.0.1:17390";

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
  process.env.INTENT_BASE_CI_PROFILE ??
  null;

if (!PROFILE_ID) {
  console.error("Usage: node collect_external_weekly.mjs --profile <id>");
  process.exit(1);
}

function isoWeekId(date = new Date()) {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  d.setUTCDate(d.getUTCDate() + 4 - (d.getUTCDay() || 7));
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((d - yearStart) / 86400000 + 1) / 7);
  return `${d.getUTCFullYear()}-W${String(week).padStart(2, "0")}`;
}

function timestamp() {
  return new Date().toISOString().replace(/[:.]/g, "-");
}

async function api(path, init) {
  const res = await fetch(`${SERVICE_URL}${path}`, init);
  const body = await res.text();
  if (!res.ok) {
    throw new Error(`${init?.method ?? "GET"} ${path} -> ${res.status}: ${body}`);
  }
  return body ? JSON.parse(body) : null;
}

function runNode(scriptRel, args, env = {}) {
  const script = join(__dirname, scriptRel);
  const res = spawnSync(process.execPath, [script, ...args], {
    cwd: REPO_ROOT,
    env: { ...process.env, ...env },
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  });
  return {
    ok: res.status === 0,
    status: res.status ?? 1,
    stdout: res.stdout ?? "",
    stderr: res.stderr ?? "",
  };
}

function appendWeeklyIndex(weekId, row, indexPath) {
  let index = { weeks: [] };
  if (existsSync(indexPath)) {
    try {
      index = JSON.parse(readFileSync(indexPath, "utf8"));
    } catch {
      index = { weeks: [] };
    }
  }
  if (!Array.isArray(index.weeks)) index.weeks = [];

  let week = index.weeks.find((w) => w.week === weekId);
  if (!week) {
    week = { week: weekId, runs: [] };
    index.weeks.push(week);
  }
  if (!Array.isArray(week.runs)) week.runs = [];
  week.runs.push(row);

  writeFileSync(indexPath, JSON.stringify(index, null, 2));
}

async function main() {
  const weekId = isoWeekId();
  const outDir =
    getArg("output") ??
    join(REPO_ROOT, "validation/artifacts/external-weekly", weekId, timestamp());
  mkdirSync(outDir, { recursive: true });

  const preview = await api(`/api/v1/profiles/${PROFILE_ID}/persona/preview`);

  const geoDir = join(outDir, "geo-timezone");
  mkdirSync(geoDir, { recursive: true });
  const geoRun = runNode("verify_geo_timezone.mjs", [
    "--profile",
    PROFILE_ID,
    "--output",
    geoDir,
  ]);
  writeFileSync(join(geoDir, "stdout.log"), geoRun.stdout + geoRun.stderr, "utf8");

  let geoReport = null;
  const geoReportPath = join(geoDir, "geo-timezone-report.json");
  if (existsSync(geoReportPath)) {
    geoReport = JSON.parse(readFileSync(geoReportPath, "utf8"));
  }

  const timezoneAligned = geoReport?.summary?.ok === true;
  const failedTargets = [];

  let externalDir = null;
  let browserscan = null;
  let authenticityScore = null;

  if (!hasFlag("skip-external")) {
    const collectJs = join(__dirname, "dist/collect_external_sites.js");
    if (!existsSync(collectJs)) {
      console.error(
        "collect_external_sites.js not built — run: pnpm --filter @intent-base/validation run build",
      );
      process.exit(1);
    }
    externalDir = join(outDir, "external-sites");
    mkdirSync(externalDir, { recursive: true });
    const extRun = runNode("dist/collect_external_sites.js", [
        "--profile",
        PROFILE_ID,
        "--service-url",
        SERVICE_URL,
        "--suite",
        "basic",
        "--preset",
        "p1-external",
        "--output",
        externalDir,
      ],
      { INTENT_BASE_SERVICE_URL: SERVICE_URL },
    );
    writeFileSync(
      join(externalDir, "collect.log"),
      extRun.stdout + extRun.stderr,
      "utf8",
    );
    if (!extRun.ok) {
      failedTargets.push("collect_external_sites");
    }

    const bsHtmlPath = join(externalDir, "html", "browserscan.html");
    let bsParsed = null;
    if (existsSync(bsHtmlPath)) {
      const html = readFileSync(bsHtmlPath, "utf8");
      bsParsed = parseBrowserscanSignoff(html);
      browserscan = bsParsed.timezone;
      authenticityScore = bsParsed.authenticityScore;
    }

    const reportPath = join(externalDir, "report.json");
    if (existsSync(reportPath)) {
      try {
        const report = JSON.parse(readFileSync(reportPath, "utf8"));
        for (const t of report.targets ?? []) {
          if (t.errors?.length) failedTargets.push(t.targetId);
        }
      } catch {}
    }

    writeFileSync(
      join(externalDir, "meta.json"),
      JSON.stringify(
        {
          suite: "basic",
          presets: ["p1-external"],
          preset: "p1-external",
          profileId: PROFILE_ID,
          createdAt: new Date().toISOString(),
          proxyGeo: preview.proxyGeo,
          timezoneAligned,
          authenticityScore,
          browserscanTimezone: browserscan,
          browserscanWarnings: bsParsed?.activeWarnings ?? null,
          fiveWarningsClear: bsParsed?.fiveWarningsClear ?? null,
        },
        null,
        2,
      ),
    );
  }

  const summary = {
    profileId: PROFILE_ID,
    week: weekId,
    proxyGeo: preview.proxyGeo,
    suggestedTimezoneId: preview.suggestedTimezoneId,
    personaTimezoneId: preview.persona?.timezoneId ?? null,
    timezoneAligned,
    geoGates: geoReport?.summary ?? null,
    authenticityScore,
    browserscanTimezone: browserscan,
    failedTargets,
    externalDir: externalDir ? externalDir.replace(/\\/g, "/") : null,
    timestamp: new Date().toISOString(),
  };

  writeFileSync(join(outDir, "summary.json"), JSON.stringify(summary, null, 2));

  const trendRow = {
    profileId: PROFILE_ID,
    timezoneAligned,
    errors: failedTargets.length,
    authenticityScore,
    path: outDir.replace(/\\/g, "/"),
    timestamp: summary.timestamp,
  };
  writeFileSync(join(outDir, "trend-row.json"), JSON.stringify(trendRow, null, 2));

  const indexPath = join(
    REPO_ROOT,
    "validation/artifacts/external-weekly/weekly-index.json",
  );
  appendWeeklyIndex(weekId, trendRow, indexPath);

  console.log(`\nPR6 weekly archive: ${outDir}`);
  console.log(`  timezoneAligned: ${timezoneAligned}`);
  console.log(`  geo gates: ${geoReport?.summary?.passed ?? "?"}/${geoReport?.summary?.total ?? "?"}`);
  if (browserscan) {
    console.log(
      `  BrowserScan TZ: IP=${browserscan.ipTimezone ?? "?"} JS=${browserscan.jsTimezone ?? "?"}`,
    );
  }
  if (failedTargets.length) {
    console.log(`  failed targets: ${failedTargets.join(", ")}`);
  }
  console.log(`  weekly index: ${indexPath}`);

  process.exitCode = timezoneAligned ? 0 : 1;
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
