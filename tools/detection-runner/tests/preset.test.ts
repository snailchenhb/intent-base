import { test } from "node:test";
import assert from "node:assert/strict";

import { parseRunArgs } from "../src/cli.js";
import { CliError } from "../src/errors.js";
import { resolveTargets } from "../src/pages.js";
import {
  PRESET_NAMES,
  P0_EXTERNAL_SITES,
  resolvePreset,
} from "../src/presets/p0ExternalSites.js";

test("p0-external preset is registered", () => {
  assert.ok(PRESET_NAMES.includes("p0-external"));
  assert.equal(resolvePreset("p0-external"), P0_EXTERNAL_SITES);
  assert.equal(resolvePreset("nope"), undefined);
});

test("p0-external sites have absolute URLs and wait strategy", () => {
  for (const site of P0_EXTERNAL_SITES) {
    assert.ok(site.url.startsWith("https://"), site.id);
    assert.ok((site.waitAfterLoadMs ?? 0) > 0, site.id);
  }
  const ids = P0_EXTERNAL_SITES.map((s) => s.id);
  assert.deepEqual(ids, ["browserscan", "creepjs", "sannysoft"]);
});

test("parseRunArgs parses --preset and dedupes", () => {
  const { options } = parseRunArgs([
    "--profile",
    "p1",
    "--preset",
    "p0-external",
    "--preset",
    "p0-external",
  ]);
  assert.deepEqual(options.presets, ["p0-external"]);
});

test("invalid --preset throws", () => {
  assert.throws(
    () => parseRunArgs(["--profile", "p1", "--preset", "bogus"]),
    (e: unknown) => e instanceof CliError,
  );
});

test("resolveTargets expands presets into external targets", () => {
  const targets = resolveTargets({
    suite: "basic",
    presets: ["p0-external"],
    timeoutMs: 1000,
    detectionPagesDir: "/pages",
  });
  // 1 local (basic) + 3 preset external sites
  assert.equal(targets.length, 4);
  const browserscan = targets.find((t) => t.id === "browserscan");
  assert.ok(browserscan);
  assert.equal(browserscan?.kind, "external");
  // browserscan uses "load" (not "networkidle") because its long-lived polling
  // connections never let the network go idle; see F-001 in the preset.
  assert.equal(browserscan?.waitUntil, "load");
  assert.ok((browserscan?.waitAfterLoadMs ?? 0) > 0);
});

test("unknown preset name is ignored by resolveTargets", () => {
  const targets = resolveTargets({
    suite: "basic",
    presets: ["does-not-exist"],
    timeoutMs: 1000,
    detectionPagesDir: "/pages",
  });
  assert.equal(targets.length, 1);
});
