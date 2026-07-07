import { test } from "node:test";
import assert from "node:assert/strict";

import {
  isDetachedFrameError,
  resultHasDetachedError,
} from "../src/pageLifecycle.js";

test("isDetachedFrameError matches puppeteer detach messages", () => {
  assert.equal(
    isDetachedFrameError("Navigating frame was detached"),
    true,
  );
  assert.equal(
    isDetachedFrameError(
      "Attempted to use detached Frame 'AEE60D8D93F6459974FC551A42E76B9E'.",
    ),
    true,
  );
  assert.equal(isDetachedFrameError("nav failed"), false);
});

test("resultHasDetachedError scans target errors", () => {
  assert.equal(
    resultHasDetachedError(["Attempted to use detached Frame 'abc'."]),
    true,
  );
  assert.equal(resultHasDetachedError(["timeout"]), false);
});
