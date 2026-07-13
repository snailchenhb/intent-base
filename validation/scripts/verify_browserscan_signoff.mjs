/**
 * L4 BrowserScan sign-off verification from archived HTML.
 *
 * Usage:
 *   node verify_browserscan_signoff.mjs --artifact path/to/browserscan.html
 *   node verify_browserscan_signoff.mjs --dir path/to/external-sites-run
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  buildBrowserscanSignoffGates,
  parseBrowserscanSignoff,
} from "./browserscan_signoff_lib.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));

function getArg(name) {
  const flag = `--${name}`;
  const i = process.argv.indexOf(flag);
  if (i >= 0 && process.argv[i + 1] && !process.argv[i + 1].startsWith("--")) {
    return process.argv[i + 1];
  }
  return null;
}

function resolveHtmlPath() {
  const artifact = getArg("artifact");
  if (artifact) return artifact;
  const dir = getArg("dir");
  if (dir) {
    const candidates = [
      join(dir, "html", "browserscan.html"),
      join(dir, "external-sites", "html", "browserscan.html"),
    ];
    for (const p of candidates) {
      if (existsSync(p)) return p;
    }
    throw new Error(`browserscan.html not found under ${dir}`);
  }
  throw new Error("pass --artifact <html> or --dir <external-run>");
}

function printGateReport(title, gates) {
  const passed = gates.filter((g) => g.ok).length;
  console.log(`\n${title}: ${passed}/${gates.length}`);
  for (const gate of gates) {
    console.log(`${gate.ok ? "PASS" : "FAIL"} ${gate.name}`);
    if (!gate.ok) {
      console.log(`  actual:   ${JSON.stringify(gate.actual)}`);
      console.log(`  expected: ${JSON.stringify(gate.expected)}`);
    }
  }
  return passed === gates.length;
}

async function main() {
  const htmlPath = resolveHtmlPath();
  const minAuthenticity = Number.parseInt(getArg("min-authenticity") ?? "90", 10);
  const requireTimezoneMatch =
    !process.argv.includes("--skip-geo-gates") &&
    !process.argv.includes("--skip-timezone-gate");
  const outputDir = getArg("output");

  const html = readFileSync(htmlPath, "utf8");
  const parsed = parseBrowserscanSignoff(html);
  const gates = buildBrowserscanSignoffGates(parsed, {
    minAuthenticity,
    requireTimezoneMatch,
  });
  const ok = printGateReport("BrowserScan L4 sign-off gates", gates);

  const report = {
    htmlPath: htmlPath.replace(/\\/g, "/"),
    parsed,
    gates,
    minAuthenticity,
    pass: ok,
    checkedAt: new Date().toISOString(),
  };

  if (outputDir) {
    mkdirSync(outputDir, { recursive: true });
    writeFileSync(
      join(outputDir, "browserscan-signoff-report.json"),
      JSON.stringify(report, null, 2),
    );
  }

  console.log(JSON.stringify({ pass: ok, authenticityScore: parsed.authenticityScore }, null, 2));
  process.exitCode = ok ? 0 : 2;
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
