/**
 * L3 CreepJS external verification from archived HTML.
 *
 * Usage:
 *   node verify_creepjs_external.mjs --dir validation/artifacts/.../external-sites
 *   node verify_creepjs_external.mjs --artifact path/to/creepjs.html --strict-html
 *   node verify_creepjs_external.mjs --dir <dir> --skip-geo-gates
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  buildCreepjsExternalGates,
  buildCreepjsHtmlChecklist,
  parseCreepjsConsolePasses,
  parseCreepjsExternal,
} from "./creepjs_external_lib.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));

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

function resolveHtmlPath() {
  const artifact = getArg("artifact");
  if (artifact) return artifact;
  const dir = getArg("dir");
  if (dir) {
    const candidates = [
      join(dir, "html", "creepjs.html"),
      join(dir, "external-sites", "html", "creepjs.html"),
    ];
    for (const p of candidates) {
      if (existsSync(p)) return p;
    }
    throw new Error(`creepjs.html not found under ${dir}`);
  }
  throw new Error("pass --artifact <html> or --dir <external-run>");
}

function loadConsoleFromReport(htmlPath) {
  const dir = dirname(htmlPath);
  const candidates = [
    join(dir, "..", "report.json"),
    join(dir, "report.json"),
    join(dirname(dir), "report.json"),
  ];
  for (const reportPath of candidates) {
    if (!existsSync(reportPath)) continue;
    try {
      const report = JSON.parse(readFileSync(reportPath, "utf8"));
      const creepTarget = (report.targets ?? []).find((t) => t.targetId === "creepjs");
      if (creepTarget?.console?.length) {
        return creepTarget.console;
      }
    } catch {
      /* ignore */
    }
  }
  return [];
}

function printGateReport(title, gates) {
  const hard = gates.filter((g) => !g.warnOnly);
  const passed = hard.filter((g) => g.ok).length;
  console.log(`\n${title}: ${passed}/${hard.length}`);
  for (const gate of gates) {
    const prefix = gate.warnOnly ? "WARN" : gate.ok ? "PASS" : "FAIL";
    console.log(`${prefix} ${gate.name}`);
    if (!gate.ok && !gate.warnOnly) {
      console.log(`  actual:   ${JSON.stringify(gate.actual)}`);
      console.log(`  expected: ${JSON.stringify(gate.expected)}`);
    }
  }
  return passed === hard.length;
}

async function main() {
  const htmlPath = resolveHtmlPath();
  const outputDir = getArg("output");
  const strictHtml = hasFlag("strict-html");
  const skipGeoGates = hasFlag("skip-geo-gates");
  const preferConsole = hasFlag("prefer-console");

  const html = readFileSync(htmlPath, "utf8");
  const parsed = parseCreepjsExternal(html);
  const consoleLines = loadConsoleFromReport(htmlPath);
  if (consoleLines.length) {
    parsed.consolePasses = parseCreepjsConsolePasses(consoleLines);
  }

  const gateOpts = {
    strictHtml,
    skipGeoGates,
    preferConsole: preferConsole || (!strictHtml && skipGeoGates),
    allowConsoleFallback: !strictHtml,
  };
  const gates = buildCreepjsExternalGates(parsed, gateOpts);
  const ok = printGateReport(
    strictHtml ? "CreepJS L3 strict HTML gates" : "CreepJS L3 external gates",
    gates,
  );

  const report = {
    htmlPath: htmlPath.replace(/\\/g, "/"),
    mode: strictHtml ? "strict-html" : gateOpts.preferConsole ? "prefer-console" : "standard",
    parsed,
    gates,
    pass: ok,
    checkedAt: new Date().toISOString(),
  };

  const out = outputDir ?? dirname(htmlPath);
  mkdirSync(out, { recursive: true });
  writeFileSync(
    join(out, "creepjs-external-report.json"),
    JSON.stringify(report, null, 2),
  );
  writeFileSync(
    join(out, "creepjs-html-checklist.md"),
    buildCreepjsHtmlChecklist(parsed, gates, {
      strictHtml,
      skipGeoGates,
      preferConsole: gateOpts.preferConsole,
    }),
  );
  console.log(`  wrote ${join(out, "creepjs-external-report.json")}`);
  console.log(`  wrote ${join(out, "creepjs-html-checklist.md")}`);

  if (parsed.flaggedSections?.length) {
    console.log(`  HTML lie sections: ${parsed.flaggedSections.map((s) => s.title).join(", ")}`);
  }

  process.exitCode = ok ? 0 : 2;
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
