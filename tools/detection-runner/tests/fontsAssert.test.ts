import test from "node:test";
import assert from "node:assert/strict";

import { assertFonts } from "../src/fontsAssert.js";

test("assertFonts passes win-10 aligned probe", () => {
  const persona = {
    fontProfileId: "win-10",
    uaMetadata: { platformVersion: "10.0.0" },
  };
  const probe = {
    uaData: { platformVersion: "10.0.0" },
    versionMarkers: {
      "Segoe Fluent Icons": { check: false },
      "Segoe MDL2 Assets": { check: true },
    },
    derived: {
      lpvMismatch: false,
      creepjs: { inferredWindows: "10" },
    },
    queryLocalFonts: { families: ["Segoe UI", "Calibri"], error: null },
  };
  const { pass, gates } = assertFonts(probe, persona);
  assert.equal(pass, true);
  assert.ok(gates.length >= 5);
});

test("assertFonts passes win-11 aligned probe (UA-CH major 15)", () => {
  const persona = {
    fontProfileId: "win-11",
    uaMetadata: { platformVersion: "15.0.0" },
  };
  const probe = {
    uaData: { platformVersion: "15.0.0" },
    versionMarkers: {
      "Segoe Fluent Icons": { check: true },
      "Segoe MDL2 Assets": { check: false },
    },
    derived: {
      lpvMismatch: false,
      creepjs: { inferredWindows: "11" },
    },
    queryLocalFonts: { families: ["Segoe UI", "Calibri"], error: null },
  };
  const { pass } = assertFonts(probe, persona);
  assert.equal(pass, true);
});

test("assertFonts fails lpv mismatch", () => {
  const persona = {
    fontProfileId: "win-10",
    uaMetadata: { platformVersion: "10.0.0" },
  };
  const probe = {
    uaData: { platformVersion: "10.0.0" },
    versionMarkers: {
      "Segoe Fluent Icons": { check: true },
      "Segoe MDL2 Assets": { check: true },
    },
    derived: { lpvMismatch: true, creepjs: { inferredWindows: "11" } },
    queryLocalFonts: { families: ["Segoe UI"], error: null },
  };
  const { pass } = assertFonts(probe, persona);
  assert.equal(pass, false);
});
