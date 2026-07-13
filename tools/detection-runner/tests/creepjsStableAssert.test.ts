import { test } from "node:test";
import assert from "node:assert/strict";

import { assertCreepjsStable } from "../src/creepjsStableAssert.js";

test("assertCreepjsStable passes clean bot hash", () => {
  const probe = {
    creepHash: "a".repeat(64),
    bot: { pattern: "0000000", bits: { lpv: "0", lws: "0", wsb: "0" } },
    derived: { botHashAllClear: true, workerHcMemMatch: true },
  };
  const { pass } = assertCreepjsStable(probe);
  assert.equal(pass, true);
});

test("assertCreepjsStable fails bot lie", () => {
  const probe = {
    creepHash: "b".repeat(64),
    bot: { pattern: "1000000", bits: { lpv: "1", lws: "0", wsb: "0" } },
    derived: { botHashAllClear: false, workerHcMemMatch: true },
  };
  const { pass } = assertCreepjsStable(probe);
  assert.equal(pass, false);
});
