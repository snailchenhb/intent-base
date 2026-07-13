/**
 * CreepJS archived HTML parser + L3 external gates.
 */

const CORE_SECTIONS = [
  "WebGL",
  "Canvas 2d",
  "Audio",
  "Fonts",
  "Worker",
  "Screen",
];

function sectionHasFlag(html, title, flags) {
  const re = new RegExp(
    `<strong>${title}<\\/strong>[\\s\\S]{0,80}?<span class="([^"]*?)"`,
    "i",
  );
  const m = html.match(re);
  if (!m) return { present: false, className: null, flagged: false };
  const className = m[1];
  const flagged = flags.some((f) => className.includes(f));
  return { present: true, className, flagged };
}

/** Fallback when HTML snapshot is early: CreepJS console "✔ … passed" lines. */
export function parseCreepjsConsolePasses(consoleLines = []) {
  const joined = consoleLines.join("\n");
  const checks = [
    "webgl passed",
    "canvas 2d passed",
    "audio passed",
    "fonts passed",
    "screen passed",
    "service worker passed",
  ];
  const passed = {};
  for (const check of checks) {
    passed[check] = new RegExp(`✔[\\s\\S]{0,80}${check}`, "i").test(joined);
  }
  const failed = /✘|failed color:#/i.test(joined);
  return { passed, allCorePassed: checks.every((c) => passed[c]), failedSignal: failed };
}

export function parseCreepjsExternal(html) {
  if (!html) {
    return {
      sections: {},
      stealth: { hasBadWebGL: null },
    };
  }

  const sections = {};
  for (const title of CORE_SECTIONS) {
    sections[title] = sectionHasFlag(html, title, ["bold-fail", "lies"]);
  }
  sections.Timezone = sectionHasFlag(html, "Timezone", ["bold-fail", "lies"]);

  const headless = {
    noTaskbar: /noTaskbar:\s*true/i.test(html),
    hasVvpScreenRes: /hasVvpScreenRes:\s*true/i.test(html),
    headlessRating: (() => {
      const m = html.match(/headless-rating[^>]*>\s*(\d+)%\s*headless/i);
      return m ? Number.parseInt(m[1], 10) : null;
    })(),
    likeHeadlessRating: (() => {
      const m = html.match(/like-headless-rating[^>]*>\s*(\d+)%\s*like headless/i);
      return m ? Number.parseInt(m[1], 10) : null;
    })(),
  };

  const stealth = {
    hasBadWebGL: /hasBadWebGL:\s*true/i.test(html),
    hasIframeProxy: /hasIframeProxy:\s*true/i.test(html),
    hasToStringProxy: /hasToStringProxy:\s*true/i.test(html),
  };

  const intlLie = /<strong>Intl<\/strong>[\s\S]{0,200}?bold-fail/i.test(html);

  const canvasRgbaNoise = (() => {
    const m = html.match(/rendering:\s*(\d+)%\s*rgba noise/i);
    return m ? Number.parseInt(m[1], 10) : null;
  })();

  const audioBlock = html.match(
    /<strong>Audio<\/strong>[\s\S]{0,4000}?<\/div>\s*<\/div>/i,
  )?.[0];
  const audioTrapLie = audioBlock
    ? /trap:[\s\S]{0,400}?bold-fail/i.test(audioBlock)
    : /trap:[\s\S]{0,400}?bold-fail/i.test(html);
  const audioSumLie = audioBlock
    ? /sum:[\s\S]{0,200}?bold-fail/i.test(audioBlock)
    : /sum:[\s\S]{0,200}?bold-fail/i.test(html);

  const flaggedSections = Object.entries(sections)
    .filter(([, sec]) => sec?.flagged)
    .map(([title, sec]) => ({ title, className: sec.className }));

  const backlogHints = [];
  if (sections["Canvas 2d"]?.flagged || canvasRgbaNoise != null) {
    backlogHints.push("F-009");
  }
  if (sections.Audio?.flagged || audioTrapLie) {
    backlogHints.push("F-010");
  }
  if (sections.WebGL?.flagged || stealth.hasBadWebGL) {
    backlogHints.push("F-014");
  }
  if (intlLie) {
    backlogHints.push("F-012");
  }
  if (sections.Timezone?.flagged) {
    backlogHints.push("F-013");
  }

  return {
    sections,
    headless,
    stealth,
    intlLie,
    canvasRgbaNoise,
    audioTrapLie,
    audioSumLie,
    flaggedSections,
    backlogHints: [...new Set(backlogHints)],
  };
}

export function buildCreepjsExternalGates(parsed, opts = {}) {
  const s = parsed.sections ?? {};
  const consoleFallback = parsed.consolePasses;
  const htmlSectionsPresent = Object.values(s).some((sec) => sec?.present);
  const htmlLieSections = Object.entries(s)
    .filter(([, sec]) => sec?.flagged)
    .map(([title]) => title);
  const skipGeoGates = opts.skipGeoGates === true;
  const useConsole =
    opts.preferConsole === true &&
    !opts.strictHtml &&
    consoleFallback?.allCorePassed &&
    !consoleFallback?.failedSignal;

  if (useConsole) {
    const gates = [
      {
        name: "creepjsConsoleCorePassed",
        ok: true,
        actual: consoleFallback.passed,
        expected: "webgl/canvas/audio/fonts/screen/worker passed",
      },
      {
        name: "headlessNoTaskbarTell",
        ok: parsed.headless?.noTaskbar !== true,
        actual: parsed.headless?.noTaskbar ?? null,
        expected: false,
        backlog: "F-016",
      },
      {
        name: "headlessNoVvpScreenRes",
        ok: parsed.headless?.hasVvpScreenRes !== true,
        actual: parsed.headless?.hasVvpScreenRes ?? null,
        expected: false,
        backlog: "F-016",
      },
    ];
    if (htmlSectionsPresent && (htmlLieSections.length > 0 || parsed.intlLie)) {
      gates.push({
        name: "htmlLieMarkersPresent",
        ok: true,
        actual: {
          sections: htmlLieSections,
          intlLie: parsed.intlLie ?? false,
          backlogHints: parsed.backlogHints ?? [],
          note: "informational under preferConsole — console checks passed",
        },
        expected: "warn-only under no-geo",
        warnOnly: true,
      });
    }
    return gates;
  }

  const useConsoleFallback =
    !opts.strictHtml &&
    opts.allowConsoleFallback === true &&
    consoleFallback &&
    !htmlSectionsPresent;

  const gateFor = (title, key) => ({
    name: key,
    ok: useConsoleFallback
      ? consoleFallback.allCorePassed && !consoleFallback.failedSignal
      : s[title]?.present === true && s[title]?.flagged !== true,
    actual: useConsoleFallback ? consoleFallback : (s[title] ?? null),
    expected: useConsoleFallback
      ? "console core checks passed"
      : { present: true, flagged: false },
    backlog:
      title === "WebGL"
        ? "F-014"
        : title === "Canvas 2d"
          ? "F-009"
          : title === "Audio"
            ? "F-010"
            : undefined,
  });

  if (useConsoleFallback) {
    return [
      {
        name: "creepjsConsoleCorePassed",
        ok: consoleFallback.allCorePassed && !consoleFallback.failedSignal,
        actual: consoleFallback.passed,
        expected: "webgl/canvas/audio/fonts/screen/worker passed",
      },
      ...["headlessNoTaskbarTell", "headlessNoVvpScreenRes"].map((name) => ({
        name,
        ok:
          parsed.headless?.[
            name === "headlessNoTaskbarTell" ? "noTaskbar" : "hasVvpScreenRes"
          ] !== true,
        actual: parsed.headless ?? null,
        expected: false,
      })),
    ];
  }

  const gates = [
    gateFor("WebGL", "webglNoLieOrFail"),
    gateFor("Canvas 2d", "canvas2dNoLieOrFail"),
    gateFor("Audio", "audioNoLieOrFail"),
    gateFor("Fonts", "fontsNoLieOrFail"),
    gateFor("Worker", "workerNoLieOrFail"),
    gateFor("Screen", "screenNoLieOrFail"),
    {
      name: "headlessNoTaskbarTell",
      ok: parsed.headless?.noTaskbar !== true,
      actual: parsed.headless?.noTaskbar ?? null,
      expected: false,
      backlog: "F-016",
    },
    {
      name: "headlessNoVvpScreenRes",
      ok: parsed.headless?.hasVvpScreenRes !== true,
      actual: parsed.headless?.hasVvpScreenRes ?? null,
      expected: false,
      backlog: "F-016",
    },
    {
      name: "stealthNoBadWebGL",
      ok: parsed.stealth?.hasBadWebGL !== true,
      actual: parsed.stealth?.hasBadWebGL ?? null,
      expected: false,
    },
    {
      name: "stealthNoIframeProxy",
      ok: parsed.stealth?.hasIframeProxy !== true,
      actual: parsed.stealth?.hasIframeProxy ?? null,
      expected: false,
    },
    {
      name: "intlNoBoldFail",
      ok: parsed.intlLie !== true,
      actual: parsed.intlLie ?? null,
      expected: false,
      backlog: "F-012",
    },
  ];

  if (!skipGeoGates) {
    gates.push({
      name: "timezoneNoLieOrFail",
      ok: s.Timezone?.present === true && s.Timezone?.flagged !== true,
      actual: s.Timezone ?? null,
      expected: { present: true, flagged: false },
      backlog: "F-013",
    });
  }

  return gates;
}

export function buildCreepjsHtmlChecklist(parsed, gates, opts = {}) {
  const lines = [
    "# CreepJS online HTML sign-off",
    "",
    `Mode: ${opts.strictHtml ? "strict HTML (GA)" : opts.preferConsole ? "console fallback (rc2 no-geo)" : "standard"}`,
    "",
    "## Core sections",
    "",
  ];
  for (const title of [...CORE_SECTIONS, "Timezone"]) {
    const sec = parsed.sections?.[title];
    if (!sec?.present && title === "Timezone" && opts.skipGeoGates) {
      continue;
    }
    const mark = sec?.flagged ? "FAIL" : sec?.present ? "PASS" : "MISSING";
    lines.push(`- [${mark === "PASS" ? "x" : " "}] **${title}** — ${mark}${sec?.className ? ` (\`${sec.className}\`)` : ""}`);
  }
  if (parsed.intlLie != null) {
    lines.push(`- [${parsed.intlLie ? " " : "x"}] **Intl** — ${parsed.intlLie ? "FAIL (bold-fail)" : "PASS"}`);
  }
  lines.push("", "## Automation gates", "");
  for (const gate of gates) {
    if (gate.warnOnly) continue;
    lines.push(`- [${gate.ok ? "x" : " "}] ${gate.name}${gate.backlog ? ` (${gate.backlog})` : ""}`);
  }
  if (parsed.backlogHints?.length) {
    lines.push("", "## Backlog", "", parsed.backlogHints.map((b) => `- ${b}`).join("\n"));
  }
  if (parsed.canvasRgbaNoise != null) {
    lines.push("", `Canvas rgba noise signal: **${parsed.canvasRgbaNoise}%**`);
  }
  if (parsed.audioTrapLie || parsed.audioSumLie) {
    lines.push(
      "",
      `Audio tells: trap=${parsed.audioTrapLie ? "yes" : "no"}, sum=${parsed.audioSumLie ? "yes" : "no"}`,
    );
  }
  const pass = gates.filter((g) => !g.warnOnly).every((g) => g.ok);
  lines.push("", `**Overall: ${pass ? "PASS" : "FAIL"}**`);
  return lines.join("\n");
}
