import { test } from "node:test";
import assert from "node:assert/strict";

import { isWebSocketEndpoint, normalizeCdpEndpoint } from "../src/cdp.js";
import { CdpConnectError } from "../src/errors.js";
import { choosePuppeteerConnectOptions } from "../src/puppeteer.js";

test("websocket endpoint passes through", () => {
  const ws = "ws://127.0.0.1:52341/devtools/browser/abc-123";
  assert.equal(normalizeCdpEndpoint(ws), ws);
  assert.equal(isWebSocketEndpoint(ws), true);
});

test("http endpoint strips trailing slash", () => {
  assert.equal(normalizeCdpEndpoint("http://127.0.0.1:9222/"), "http://127.0.0.1:9222");
  assert.equal(isWebSocketEndpoint("http://127.0.0.1:9222"), false);
});

test("empty endpoint throws CDP_CONNECT_FAILED", () => {
  assert.throws(
    () => normalizeCdpEndpoint("", { profileId: "p1" }),
    (err: unknown) =>
      err instanceof CdpConnectError && err.code === "CDP_CONNECT_FAILED",
  );
});

test("unsupported scheme throws", () => {
  assert.throws(
    () => normalizeCdpEndpoint("tcp://127.0.0.1:9222"),
    (err: unknown) => err instanceof CdpConnectError,
  );
});

test("puppeteer connect options select ws vs url", () => {
  assert.deepEqual(
    choosePuppeteerConnectOptions("ws://127.0.0.1:1/devtools/browser/x"),
    { browserWSEndpoint: "ws://127.0.0.1:1/devtools/browser/x", defaultViewport: null },
  );
  assert.deepEqual(choosePuppeteerConnectOptions("http://127.0.0.1:9222"), {
    browserURL: "http://127.0.0.1:9222",
    defaultViewport: null,
  });
});
