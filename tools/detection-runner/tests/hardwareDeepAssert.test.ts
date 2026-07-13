import { test } from "node:test";
import assert from "node:assert/strict";

import {
  assertHardwareDeep,
  heapTierMatchesDeviceMemory,
  inferMemoryTierGb,
} from "../src/hardwareDeepAssert.js";

test("inferMemoryTierGb matches tier table thresholds", () => {
  assert.equal(inferMemoryTierGb(1_000_000_000), 4);
  assert.equal(inferMemoryTierGb(1_799_999_999), 4);
  assert.equal(inferMemoryTierGb(1_800_000_000), 8);
  assert.equal(inferMemoryTierGb(3_499_999_999), 8);
  assert.equal(inferMemoryTierGb(3_500_000_000), 16);
});

test("assertHardwareDeep passes aligned probe", () => {
  const probe = {
    main: {
      hardwareConcurrency: 4,
      deviceMemory: 4,
      performanceMemory: { jsHeapSizeLimit: 1_130_000_000 },
    },
    derived: {
      dedicatedWorkerHcMemMatch: true,
      allScopesHeapMatch: true,
    },
  };
  const { pass, gates } = assertHardwareDeep(probe, {
    hardwareConcurrency: 4,
    deviceMemory: 4,
  });
  assert.equal(pass, true);
  assert.equal(gates.length, 5);
  assert.equal(heapTierMatchesDeviceMemory(1_130_000_000, 4), true);
});

test("assertHardwareDeep passes when heap only on main thread (Chrome)", () => {
  const probe = {
    main: {
      hardwareConcurrency: 12,
      deviceMemory: 16,
      performanceMemory: { jsHeapSizeLimit: 4_395_630_592 },
    },
    dedicatedWorker: {
      hardwareConcurrency: 12,
      deviceMemory: 16,
      performanceMemory: null,
    },
    derived: {
      dedicatedWorkerHcMemMatch: true,
      allScopesHeapMatch: true,
      performanceMemoryMainThreadOnly: true,
    },
  };
  const { pass } = assertHardwareDeep(probe, {
    hardwareConcurrency: 12,
    deviceMemory: 16,
  });
  assert.equal(pass, true);
});

test("assertHardwareDeep fails heap tier mismatch", () => {
  const probe = {
    main: {
      hardwareConcurrency: 4,
      deviceMemory: 4,
      performanceMemory: { jsHeapSizeLimit: 4_395_630_592 },
    },
    derived: {
      dedicatedWorkerHcMemMatch: true,
      allScopesHeapMatch: false,
    },
  };
  const { pass } = assertHardwareDeep(probe, {
    hardwareConcurrency: 4,
    deviceMemory: 4,
  });
  assert.equal(pass, false);
});
