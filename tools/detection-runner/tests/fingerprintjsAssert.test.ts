import { test } from "node:test";
import assert from "node:assert/strict";

import { assertFingerprintjsLocal } from "../src/fingerprintjsAssert.js";

test("assertFingerprintjsLocal passes aligned probe", () => {
  const persona = {
    hardwareConcurrency: 8,
    deviceMemory: 8,
    timezoneId: "Europe/London",
    languages: ["en-GB", "en"],
    webglVendor: "Google Inc. (NVIDIA)",
    webglRenderer: "ANGLE (NVIDIA)",
  };
  const probe = {
    okCount: 10,
    components: {
      hardwareConcurrency: 8,
      deviceMemory: 8,
      timezone: "Europe/London",
      languages: ["en-GB", "en"],
      webGlBasics: {
        vendorUnmasked: "Google Inc. (NVIDIA)",
        rendererUnmasked: "ANGLE (NVIDIA)",
      },
    },
  };
  const { pass, gates } = assertFingerprintjsLocal(probe, persona);
  assert.equal(pass, true);
  assert.ok(gates.length >= 6);
});
