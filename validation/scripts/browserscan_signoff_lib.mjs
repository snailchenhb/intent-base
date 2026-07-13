/**
 * BrowserScan archived HTML parser + L4 sign-off gates (F-009..F-014).
 */

export const BROWSERSCAN_WARNING_LABELS = {
  f013DifferentTimezones: "Different time zones",
  f012LanguageMismatch: "Language mismatch",
  f014WebglException: "WebGL exception",
  f009CanvasTampering: "Canvas Tampering",
  f011DifferentBrowserVersion: "Different browser version",
};

export function stripHtmlToText(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function parseBrowserscanAuthenticity(html) {
  if (!html) return null;
  const m =
    html.match(/authenticity[\s\S]{0,120}?(\d{1,3})%/i) ??
    html.match(/(\d{1,3})%\s*authenticity/i);
  return m ? Number.parseInt(m[1], 10) : null;
}

export function parseBrowserscanTimezone(html) {
  if (!html) return { ipTimezone: null, jsTimezone: null };
  const ip =
    html.match(
      /Time Zone Based on IP[\s\S]{0,400}?(America\/[^\s<"]+|Europe\/[^\s<"]+|Asia\/[^\s<"]+|Pacific\/[^\s<"]+|Australia\/[^\s<"]+)/i,
    )?.[1] ?? null;
  const js =
    html.match(
      /Time Zone \(JS\)[\s\S]{0,400}?(America\/[^\s<"]+|Europe\/[^\s<"]+|Asia\/[^\s<"]+|Pacific\/[^\s<"]+|Australia\/[^\s<"]+)/i,
    )?.[1] ?? null;
  return { ipTimezone: ip, jsTimezone: js };
}

export function parseBrowserscanWarnings(html) {
  const text = stripHtmlToText(html ?? "");
  return {
    f013DifferentTimezones: text.includes(BROWSERSCAN_WARNING_LABELS.f013DifferentTimezones),
    f012LanguageMismatch: text.includes(BROWSERSCAN_WARNING_LABELS.f012LanguageMismatch),
    f014WebglException: text.includes(BROWSERSCAN_WARNING_LABELS.f014WebglException),
    f009CanvasTampering: text.includes(BROWSERSCAN_WARNING_LABELS.f009CanvasTampering),
    f011DifferentBrowserVersion: text.includes(
      BROWSERSCAN_WARNING_LABELS.f011DifferentBrowserVersion,
    ),
  };
}

export function parseBrowserscanSignoff(html) {
  const warnings = parseBrowserscanWarnings(html);
  const activeWarnings = Object.entries(warnings)
    .filter(([, active]) => active)
    .map(([key]) => key);
  return {
    authenticityScore: parseBrowserscanAuthenticity(html),
    timezone: parseBrowserscanTimezone(html),
    warnings,
    activeWarnings,
    fiveWarningsClear: activeWarnings.length === 0,
  };
}

export function buildBrowserscanSignoffGates(parsed, opts = {}) {
  const minAuthenticity = opts.minAuthenticity ?? 90;
  const requireTimezoneMatch = opts.requireTimezoneMatch ?? true;
  const w = parsed.warnings ?? {};

  const gates = [
    {
      name: "authenticityAtLeastMin",
      ok: parsed.authenticityScore != null && parsed.authenticityScore >= minAuthenticity,
      actual: parsed.authenticityScore,
      expected: `>= ${minAuthenticity}`,
    },
    {
      name: "fiveWarningsClear",
      ok: parsed.fiveWarningsClear === true,
      actual: parsed.activeWarnings ?? [],
      expected: [],
    },
    {
      name: "noDifferentTimezones",
      ok: !w.f013DifferentTimezones,
      actual: w.f013DifferentTimezones ?? null,
      expected: false,
      backlog: "F-013",
    },
    {
      name: "noLanguageMismatch",
      ok: !w.f012LanguageMismatch,
      actual: w.f012LanguageMismatch ?? null,
      expected: false,
      backlog: "F-012",
    },
    {
      name: "noWebglException",
      ok: !w.f014WebglException,
      actual: w.f014WebglException ?? null,
      expected: false,
      backlog: "F-014",
    },
    {
      name: "noCanvasTampering",
      ok: !w.f009CanvasTampering,
      actual: w.f009CanvasTampering ?? null,
      expected: false,
      backlog: "F-009",
    },
    {
      name: "noDifferentBrowserVersion",
      ok: !w.f011DifferentBrowserVersion,
      actual: w.f011DifferentBrowserVersion ?? null,
      expected: false,
      backlog: "F-011",
    },
  ];

  if (requireTimezoneMatch) {
    const tz = parsed.timezone ?? {};
    gates.push({
      name: "browserscanTimezoneIpMatchesJs",
      ok:
        tz.ipTimezone != null &&
        tz.jsTimezone != null &&
        tz.ipTimezone === tz.jsTimezone,
      actual: tz,
      expected: "IP timezone == JS timezone",
      backlog: "F-013",
    });
  }

  return gates;
}
