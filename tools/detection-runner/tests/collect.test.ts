import { test } from "node:test";
import assert from "node:assert/strict";

import { resolveWaitUntil } from "../src/collect.js";

test("resolveWaitUntil maps networkidle to load", () => {
  const prev = process.stderr.write;
  const lines: string[] = [];
  process.stderr.write = ((chunk: string | Uint8Array) => {
    lines.push(String(chunk));
    return true;
  }) as typeof process.stderr.write;
  try {
    assert.equal(resolveWaitUntil("networkidle"), "load");
    assert.ok(lines.some((l) => l.includes("networkidle")));
    assert.equal(resolveWaitUntil("load"), "load");
    assert.equal(resolveWaitUntil(undefined), "load");
  } finally {
    process.stderr.write = prev;
  }
});
