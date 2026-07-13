import { test } from "node:test";
import assert from "node:assert/strict";

import { assertBottyBasic } from "../src/bottyBasicAssert.js";

test("assertBottyBasic passes plausible window + stack limit", () => {
  const probe = {
    stackLimit: 12000,
    chromeFrame: { w: 16, h: 88 },
    media: { total: 3, withDeviceId: 3 },
    derived: {
      stackLimitPlausible: true,
      windowDimensionsPlausible: true,
      mediaDeviceIdsPresent: true,
    },
  };
  const { pass } = assertBottyBasic(probe);
  assert.equal(pass, true);
});

test("assertBottyBasic passes when host returns no media device ids", () => {
  const probe = {
    stackLimit: 11250,
    chromeFrame: { w: 16, h: 88 },
    media: { total: 1, withDeviceId: 0 },
    derived: {
      stackLimitPlausible: true,
      windowDimensionsPlausible: true,
      mediaHostNoIds: true,
    },
  };
  const { pass } = assertBottyBasic(probe);
  assert.equal(pass, true);
});
