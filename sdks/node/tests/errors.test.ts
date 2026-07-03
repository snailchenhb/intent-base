import { test } from "node:test";
import assert from "node:assert/strict";

import {
  CdpConnectError,
  IntentBaseError,
  ProfileAlreadyRunningError,
  ProfileNotFoundError,
  ProxyCheckFailedError,
  ServiceUnavailableError,
  mapApiError,
} from "../src/errors.js";

test("known codes map to typed errors", () => {
  assert.ok(
    mapApiError({ code: "PROFILE_NOT_FOUND", message: "x" }) instanceof
      ProfileNotFoundError,
  );
  assert.ok(
    mapApiError({ code: "PROFILE_ALREADY_RUNNING", message: "x" }) instanceof
      ProfileAlreadyRunningError,
  );
  assert.ok(
    mapApiError({ code: "PROXY_CHECK_FAILED", message: "x" }) instanceof
      ProxyCheckFailedError,
  );
  assert.ok(
    mapApiError({ code: "CDP_CONNECT_FAILED", message: "x" }) instanceof
      CdpConnectError,
  );
  assert.ok(
    mapApiError({ code: "SERVICE_UNAVAILABLE", message: "x" }) instanceof
      ServiceUnavailableError,
  );
});

test("PROFILE_RUNNING aliases to already-running", () => {
  assert.ok(
    mapApiError({ code: "PROFILE_RUNNING", message: "x" }) instanceof
      ProfileAlreadyRunningError,
  );
});

test("unknown code falls back but preserves fields", () => {
  const err = mapApiError({
    code: "SOME_NEW_CODE",
    message: "boom",
    status: 500,
    profileId: "p1",
  });
  assert.ok(err instanceof IntentBaseError);
  assert.equal(err.code, "SOME_NEW_CODE");
  assert.equal(err.message, "boom");
  assert.equal(err.status, 500);
  assert.equal(err.profileId, "p1");
});
