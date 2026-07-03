/**
 * Human-readable Markdown exporters for detection reports and diffs.
 *
 * These render the same data already in `report.json` / `diff.json` so a
 * reviewer can skim a run without opening JSON. They are pure string builders
 * (no filesystem access) so they are trivially unit-testable.
 */

import type { ReportDiff } from "../diff.js";
import type { DetectionReport } from "../report.js";

function fmt(value: unknown): string {
  if (value === undefined) return "_n/a_";
  if (value === null) return "null";
  if (typeof value === "string") return value === "" ? "_(empty)_" : value;
  if (typeof value === "object") return "`" + JSON.stringify(value) + "`";
  return String(value);
}

/** Render a single detection report as a Markdown summary. */
export function reportToMarkdown(report: DetectionReport): string {
  const s = report.summary;
  const lines: string[] = [];

  lines.push(`# Detection report: ${report.profileId}`);
  lines.push("");
  lines.push(`- runId: \`${report.runId}\``);
  lines.push(`- startedAt: ${report.startedAt}`);
  lines.push(`- finishedAt: ${report.finishedAt}`);
  lines.push(`- serviceUrl: ${fmt(report.serviceUrl)}`);
  lines.push(`- runner: ${report.sdk.name}@${report.sdk.version}`);
  lines.push(`- browser pid: ${report.browser.pid}`);
  lines.push("");

  lines.push("## Fingerprint summary");
  lines.push("");
  lines.push("| field | value |");
  lines.push("| --- | --- |");
  lines.push(`| navigator.webdriver | ${fmt(s.webdriver)} |`);
  lines.push(`| userAgent | ${fmt(s.userAgent)} |`);
  lines.push(`| languages | ${fmt(s.languages)} |`);
  lines.push(`| timezone | ${fmt(s.timezone)} |`);
  lines.push(`| screen | ${fmt(s.screen)} |`);
  lines.push(`| hardwareConcurrency | ${fmt(s.hardwareConcurrency)} |`);
  lines.push(`| deviceMemory | ${fmt(s.deviceMemory)} |`);
  lines.push(`| canvasHash | ${fmt(s.canvasHash)} |`);
  lines.push(`| audioHash | ${fmt(s.audioHash)} |`);
  lines.push(`| webrtcLocalIpLeak | ${fmt(s.webrtcLocalIpLeak)} |`);
  lines.push("");

  lines.push("## Targets");
  lines.push("");
  lines.push("| id | kind | status | finalUrl | screenshot | html |");
  lines.push("| --- | --- | --- | --- | --- | --- |");
  for (const t of report.targets) {
    const status = t.errors.length === 0 ? "ok" : `error (${t.errors.length})`;
    lines.push(
      `| ${t.targetId} | ${t.kind} | ${status} | ${fmt(t.finalUrl)} | ` +
        `${t.screenshotPath ? fmt(t.screenshotPath) : "_none_"} | ` +
        `${t.htmlPath ? fmt(t.htmlPath) : "_none_"} |`,
    );
  }
  lines.push("");

  if (s.errors.length > 0) {
    lines.push("## Errors");
    lines.push("");
    for (const e of s.errors) {
      lines.push(`- ${e}`);
    }
    lines.push("");
  }

  return lines.join("\n");
}

/** Render a report diff as a Markdown summary. */
export function diffToMarkdown(
  diff: ReportDiff,
  labels: { baseline?: string; current?: string } = {},
): string {
  const lines: string[] = [];
  lines.push("# Detection diff");
  lines.push("");
  lines.push(`- baseline: ${labels.baseline ?? diff.baseline}`);
  lines.push(`- current: ${labels.current ?? diff.current}`);
  lines.push(`- changed: ${diff.changed ? "yes" : "no"}`);
  lines.push("");

  if (diff.changes.length === 0) {
    lines.push("_No differences in compared summary fields._");
    lines.push("");
    return lines.join("\n");
  }

  lines.push("| field | before | after |");
  lines.push("| --- | --- | --- |");
  for (const c of diff.changes) {
    lines.push(`| ${c.path} | ${fmt(c.before)} | ${fmt(c.after)} |`);
  }
  lines.push("");
  return lines.join("\n");
}
