import { test } from "node:test";
import assert from "node:assert/strict";

import { parseRunArgs } from "../src/cli.js";
import { CliError } from "../src/errors.js";
import { resolveTargets } from "../src/pages.js";
import {
  PRESET_NAMES,
  P0_EXTERNAL_SITES,
  P1_EXTERNAL_SITES,
  resolvePreset,
} from "../src/presets/registry.js";

test("p0-external preset is registered", () => {
  assert.ok(PRESET_NAMES.includes("p0-external"));
  assert.equal(resolvePreset("p0-external"), P0_EXTERNAL_SITES);
  assert.equal(resolvePreset("nope"), undefined);
});

test("p1-external preset is registered", () => {
  assert.ok(PRESET_NAMES.includes("p1-external"));
  assert.equal(resolvePreset("p1-external"), P1_EXTERNAL_SITES);
  assert.deepEqual(
    P1_EXTERNAL_SITES.map((s) => s.id),
    ["browserscan", "creepjs", "sannysoft"],
  );
});

test("browserscan uses load wait strategy (F-001 regression)", () => {
  const site = P0_EXTERNAL_SITES.find((s) => s.id === "browserscan");
  assert.ok(site);
  assert.equal(site?.waitUntil, "load");
  assert.notEqual(site?.waitUntil, "networkidle");
  assert.ok((site?.waitAfterLoadMs ?? 0) >= 25000);
  assert.ok((site?.readinessTimeoutMs ?? 0) >= 60000);
  assert.equal(site?.url, "https://www.browserscan.net/");
});

test("creepjs-external preset is creepjs-only with extended settle", () => {
  assert.ok(PRESET_NAMES.includes("creepjs-external"));
  const sites = resolvePreset("creepjs-external");
  assert.ok(sites);
  assert.deepEqual(sites?.map((s) => s.id), ["creepjs"]);
  const site = sites?.[0];
  assert.ok((site?.waitAfterLoadMs ?? 0) >= 30000);
  assert.ok((site?.readinessTimeoutMs ?? 0) >= 120000);
});

test("creepjs preset guards URL and settle window", () => {
  const site = P0_EXTERNAL_SITES.find((s) => s.id === "creepjs");
  assert.ok(site);
  assert.equal(site?.url, "https://abrahamjuliot.github.io/creepjs/");
  assert.equal(site?.waitUntil, "load");
  assert.ok((site?.waitAfterLoadMs ?? 0) >= 12000);
  assert.equal(site?.screenshot, true);
  assert.equal(site?.html, true);
});

test("sannysoft uses load wait strategy", () => {
  const site = P0_EXTERNAL_SITES.find((s) => s.id === "sannysoft");
  assert.ok(site);
  assert.equal(site?.waitUntil, "load");
});

test("p0-external preset ids remain stable", () => {
  assert.deepEqual(
    P0_EXTERNAL_SITES.map((s) => s.id),
    ["browserscan", "creepjs", "sannysoft"],
  );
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

test("resolveTargets expands p1-external preset", () => {
  const targets = resolveTargets({
    suite: "p1-local",
    presets: ["p1-external"],
    timeoutMs: 1000,
    detectionPagesDir: "/pages",
  });
  assert.equal(targets.length, 7);
  assert.deepEqual(
    targets.slice(0, 4).map((t) => t.id),
    ["fonts", "hardware-deep", "client-hints", "locale"],
  );
  assert.equal(targets[4].id, "browserscan");
  assert.equal(targets[4].waitUntil, "load");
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
