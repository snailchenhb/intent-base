/**
 * Unit tests for CreepJS external HTML parser.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import {
  buildCreepjsExternalGates,
  parseCreepjsExternal,
} from "./creepjs_external_lib.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));

const SAMPLE_FAIL = `
<strong>WebGL</strong><span class="bold-fail hash">ad75b3b3</span>
<strong>Canvas 2d</strong><span class="lies hash">f810123e</span>
<strong>Audio</strong><span class="lies hash">dd0a6f0e</span>
<strong>Fonts</strong><span class="hash">abc12345</span>
<strong>Worker</strong><span class="hash">def67890</span>
<strong>Screen</strong><span class="hash">11112222</span>
<strong>Timezone</strong><span class="bold-fail hash">a1af018c</span>
<strong>Intl</strong><span class="bold-fail hash">6dcec855</span>
rendering: 1% rgba noise
sum: 124.04<span class="bold-fail">5</span>8
trap: <span class="bold-fail">1</span>00
`;

test("parseCreepjsExternal flags lie sections", () => {
  const parsed = parseCreepjsExternal(SAMPLE_FAIL);
  assert.equal(parsed.sections.WebGL.flagged, true);
  assert.equal(parsed.sections["Canvas 2d"].flagged, true);
  assert.equal(parsed.sections.Audio.flagged, true);
  assert.equal(parsed.sections.Fonts.flagged, false);
  assert.equal(parsed.sections.Timezone.flagged, true);
  assert.equal(parsed.intlLie, true);
  assert.equal(parsed.canvasRgbaNoise, 1);
  assert.ok(parsed.backlogHints.includes("F-009"));
  assert.ok(parsed.backlogHints.includes("F-010"));
});

test("strict HTML gates fail on archived rc2-no-geo sample", () => {
  const artifact = join(
    __dirname,
    "../artifacts/rc2-no-geo/2026-07-13T00-42-45/external-sites/html/creepjs.html",
  );
  const html = readFileSync(artifact, "utf8");
  const parsed = parseCreepjsExternal(html);
  const gates = buildCreepjsExternalGates(parsed, {
    strictHtml: true,
    skipGeoGates: true,
  });
  const hard = gates.filter((g) => !g.warnOnly);
  assert.ok(hard.some((g) => !g.ok), "expected strict HTML failures on pilot artifact");
  assert.equal(
    gates.find((g) => g.name === "fontsNoLieOrFail")?.ok,
    true,
    "fonts should pass on pilot artifact",
  );
});

test("preferConsole passes when console core checks pass", () => {
  const parsed = parseCreepjsExternal(SAMPLE_FAIL);
  parsed.consolePasses = {
    allCorePassed: true,
    failedSignal: false,
    passed: {
      "webgl passed": true,
      "canvas 2d passed": true,
      "audio passed": true,
      "fonts passed": true,
      "screen passed": true,
      "service worker passed": true,
    },
  };
  const gates = buildCreepjsExternalGates(parsed, { preferConsole: true });
  assert.equal(gates.find((g) => g.name === "creepjsConsoleCorePassed")?.ok, true);
});
