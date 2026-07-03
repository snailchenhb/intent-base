import { test } from "node:test";
import assert from "node:assert/strict";

import { parseRunArgs } from "../src/cli.js";
import { CliError } from "../src/errors.js";
import { resolveTargets } from "../src/pages.js";

test("parseRunArgs applies defaults", () => {
  const { options, json } = parseRunArgs(["--profile", "profile_123"]);
  assert.equal(options.profileId, "profile_123");
  assert.equal(options.suite, "all");
  assert.equal(options.timeoutMs, 60000);
  assert.equal(options.screenshot, true);
  assert.equal(options.keepOpen, false);
  assert.equal(json, false);
});

test("parseRunArgs parses all flags", () => {
  const { options, json } = parseRunArgs([
    "--profile",
    "p1",
    "--service-url",
    "http://10.0.0.1:9999",
    "--output",
    "out",
    "--suite",
    "basic",
    "--url",
    "https://a.example",
    "--url",
    "https://b.example",
    "--timeout-ms",
    "1234",
    "--no-screenshot",
    "--diff-against",
    "old/report.json",
    "--keep-open",
    "--json",
  ]);
  assert.equal(options.serviceUrl, "http://10.0.0.1:9999");
  assert.equal(options.outputDir, "out");
  assert.equal(options.suite, "basic");
  assert.deepEqual(options.urls, ["https://a.example", "https://b.example"]);
  assert.equal(options.timeoutMs, 1234);
  assert.equal(options.screenshot, false);
  assert.equal(options.diffAgainst, "old/report.json");
  assert.equal(options.keepOpen, true);
  assert.equal(json, true);
});

test("missing --profile throws", () => {
  assert.throws(() => parseRunArgs([]), (e: unknown) => e instanceof CliError);
});

test("invalid --suite throws", () => {
  assert.throws(
    () => parseRunArgs(["--profile", "p1", "--suite", "nope"]),
    (e: unknown) => e instanceof CliError,
  );
});

test("unknown flag throws", () => {
  assert.throws(
    () => parseRunArgs(["--profile", "p1", "--bogus"]),
    (e: unknown) => e instanceof CliError,
  );
});

test("resolveTargets builds local + external targets", () => {
  const targets = resolveTargets({
    suite: "all",
    urls: ["https://ext.example"],
    timeoutMs: 1000,
    detectionPagesDir: "/pages",
  });
  assert.equal(targets.length, 3);
  assert.equal(targets[0].id, "basic");
  assert.equal(targets[0].kind, "local");
  assert.ok(targets[0].url.startsWith("file://"));
  assert.equal(targets[1].id, "canvas-audio-webrtc");
  assert.equal(targets[2].id, "external-0");
  assert.equal(targets[2].kind, "external");
  assert.equal(targets[2].url, "https://ext.example");
});
