import { test, afterEach } from "node:test";
import assert from "node:assert/strict";

import { IntentBaseHttpClient } from "../src/http.js";
import {
  ProfileAlreadyRunningError,
  ProfileNotFoundError,
  ServiceBadResponseError,
  ServiceUnavailableError,
} from "../src/errors.js";

const SERVICE = "http://127.0.0.1:17390";
const LAUNCH_BODY = {
  profileId: "profile_123",
  status: "running",
  pid: 4242,
  cdpEndpoint: "ws://127.0.0.1:52341/devtools/browser/abc-123",
  devtoolsPort: 52341,
  userDataPath: "C:/data/profiles/profile_123/user_data",
  browserLogPath: "C:/data/profiles/profile_123/logs/browser.log",
};

const realFetch = globalThis.fetch;

afterEach(() => {
  globalThis.fetch = realFetch;
});

function mockFetch(
  handler: (url: string, init: any) => Response | Promise<Response>,
): { calls: Array<{ url: string; init: any }> } {
  const calls: Array<{ url: string; init: any }> = [];
  globalThis.fetch = (async (input: unknown, init: any = {}) => {
    const url = String(input);
    calls.push({ url, init });
    return handler(url, init);
  }) as typeof fetch;
  return { calls };
}

test("launchProfile hits the right URL and parses the body", async () => {
  const { calls } = mockFetch(
    () => new Response(JSON.stringify(LAUNCH_BODY), { status: 200 }),
  );
  const client = new IntentBaseHttpClient({ serviceUrl: SERVICE });
  const meta = await client.launchProfile("profile_123", {
    extraArgs: ["--lang=en-US"],
  });

  assert.equal(calls.length, 1);
  assert.equal(
    calls[0].url,
    `${SERVICE}/api/v1/profiles/profile_123/launch`,
  );
  assert.equal(calls[0].init.method, "POST");
  assert.deepEqual(JSON.parse(String(calls[0].init.body)), {
    extraArgs: ["--lang=en-US"],
  });
  assert.equal(meta.pid, 4242);
  assert.equal(meta.cdpEndpoint, LAUNCH_BODY.cdpEndpoint);
});

test("409 maps to ProfileAlreadyRunningError", async () => {
  mockFetch(
    () =>
      new Response(
        JSON.stringify({ code: "PROFILE_ALREADY_RUNNING", message: "running" }),
        { status: 409 },
      ),
  );
  await assert.rejects(
    new IntentBaseHttpClient({ serviceUrl: SERVICE }).launchProfile("profile_123"),
    (err: unknown) =>
      err instanceof ProfileAlreadyRunningError && err.status === 409,
  );
});

test("404 maps to ProfileNotFoundError", async () => {
  mockFetch(
    () =>
      new Response(
        JSON.stringify({ code: "PROFILE_NOT_FOUND", message: "nope" }),
        { status: 404 },
      ),
  );
  await assert.rejects(
    new IntentBaseHttpClient({ serviceUrl: SERVICE }).launchProfile("profile_123"),
    (err: unknown) => err instanceof ProfileNotFoundError,
  );
});

test("network failure maps to ServiceUnavailableError", async () => {
  globalThis.fetch = (async () => {
    throw new TypeError("fetch failed");
  }) as typeof fetch;
  await assert.rejects(
    new IntentBaseHttpClient({ serviceUrl: SERVICE }).launchProfile("profile_123"),
    (err: unknown) =>
      err instanceof ServiceUnavailableError &&
      err.code === "SERVICE_UNAVAILABLE",
  );
});

test("error status without a code body maps to ServiceBadResponseError", async () => {
  mockFetch(() => new Response("", { status: 500 }));
  await assert.rejects(
    new IntentBaseHttpClient({ serviceUrl: SERVICE }).launchProfile("profile_123"),
    (err: unknown) =>
      err instanceof ServiceBadResponseError && err.status === 500,
  );
});

test("invalid JSON on 2xx maps to ServiceBadResponseError", async () => {
  mockFetch(() => new Response("not json", { status: 200 }));
  await assert.rejects(
    new IntentBaseHttpClient({ serviceUrl: SERVICE }).launchProfile("profile_123"),
    (err: unknown) => err instanceof ServiceBadResponseError,
  );
});
