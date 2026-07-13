import test from "node:test";
import assert from "node:assert/strict";

import { assertScreenMedia } from "../src/screenMediaAssert.js";

const persona = {
  screen: {
    width: 1920,
    height: 1080,
    deviceScaleFactor: 1,
    taskbarReservedHeight: 40,
  },
};

test("assertScreenMedia passes aligned probe", () => {
  const probe = {
    screen: {
      width: 1920,
      height: 1080,
      availWidth: 1920,
      availHeight: 1040,
    },
    window: { devicePixelRatio: 1, innerWidth: 1904 },
    cssMedia: { deviceWidthQuery: 1920, deviceHeightQuery: 1080 },
    derived: {
      availHasTaskbarInset: true,
      deviceWidthQueryMatchScreen: true,
      deviceHeightQueryMatchScreen: true,
      innerWidthLessThanScreen: true,
    },
  };
  const { pass, gates } = assertScreenMedia(probe, persona);
  assert.equal(pass, true);
  assert.equal(gates.length, 5);
});

test("assertScreenMedia fails screenQuery mismatch", () => {
  const probe = {
    screen: { width: 1920, height: 1080, availHeight: 1040 },
    window: { devicePixelRatio: 1, innerWidth: 1904 },
    cssMedia: { deviceWidthQuery: 1280, deviceHeightQuery: 1080 },
    derived: {
      availHasTaskbarInset: true,
      deviceWidthQueryMatchScreen: false,
      deviceHeightQueryMatchScreen: true,
      innerWidthLessThanScreen: true,
    },
  };
  const { pass } = assertScreenMedia(probe, persona);
  assert.equal(pass, false);
});
