/**
 * Collect CreepJS WebGL LowerEntropy firewall hashes from intent-base Chrome.
 */
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import {
  analyzeCreepjsFirewall,
  CREEPJS_WEBGL_COLLECT_JS,
} from "./webgl_creepjs_firewall_lib.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const SERVICE_URL = process.env.INTENT_BASE_SERVICE_URL ?? "http://127.0.0.1:17390";
const PROFILE_ID =
  process.env.INTENT_BASE_PROFILE_ID ??
  "profile_4cd650c103ec46dd90debdb0866fb867";

async function api(path, init) {
  const res = await fetch(`${SERVICE_URL}${path}`, init);
  const body = await res.text();
  if (!res.ok) {
    throw new Error(`${init?.method ?? "GET"} ${path} -> ${res.status}: ${body}`);
  }
  return body ? JSON.parse(body) : null;
}

function cdpEvaluate(wsUrl, expression, timeoutMs = 120000) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    let nextId = 1;
    const pending = new Map();
    let closed = false;
    const timer = setTimeout(() => cleanup(new Error(`timeout ${timeoutMs}ms`)), timeoutMs);

    function cleanup(err, value) {
      if (closed) return;
      closed = true;
      clearTimeout(timer);
      try { ws.close(); } catch { /* ignore */ }
      err ? reject(err) : resolve(value);
    }

    function send(method, params = {}) {
      const id = nextId++;
      ws.send(JSON.stringify({ id, method, params }));
      return new Promise((res, rej) => pending.set(id, { res, rej }));
    }

    ws.addEventListener("message", (event) => {
      let msg;
      try { msg = JSON.parse(String(event.data)); } catch { return; }
      if (msg.id && pending.has(msg.id)) {
        const { res, rej } = pending.get(msg.id);
        pending.delete(msg.id);
        msg.error ? rej(new Error(msg.error.message)) : res(msg.result);
      }
    });
    ws.addEventListener("error", (e) => cleanup(e.error ?? new Error("ws error")));
    ws.addEventListener("close", () => { if (!closed) cleanup(new Error("ws closed")); });

    ws.addEventListener("open", async () => {
      try {
        await send("Runtime.enable");
        const { result } = await send("Runtime.evaluate", {
          expression,
          returnByValue: true,
        });
        if (result.exceptionDetails) {
          throw new Error(result.exceptionDetails.text ?? "evaluate failed");
        }
        cleanup(undefined, result.value);
      } catch (err) {
        cleanup(err);
      }
    });
  });
}

async function main() {
  const pagesDir = join(__dirname, "../../tools/detection-pages");
  const server = createServer((req, res) => {
    const name = (req.url ?? "/").replace(/^\//, "") || "webgl-deep-probe.html";
    try {
      const data = readFileSync(join(pagesDir, name));
      res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      res.end(data);
    } catch {
      res.writeHead(404);
      res.end("not found");
    }
  });
  await new Promise((resolve, reject) => {
    server.on("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  const port = server.address().port;
  const probeUrl = `http://127.0.0.1:${port}/webgl-deep-probe.html`;

  try {
    try { await api(`/api/v1/profiles/${PROFILE_ID}/stop`, { method: "POST" }); } catch { /* ok */ }
    await new Promise((r) => setTimeout(r, 500));
    const launch = await api(`/api/v1/profiles/${PROFILE_ID}/launch`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    });
    await new Promise((r) => setTimeout(r, 500));
    const openRes = await fetch(
      `http://127.0.0.1:${launch.devtoolsPort}/json/new?${encodeURIComponent(probeUrl)}`,
      { method: "PUT" },
    );
    const target = await openRes.json();
    const collected = await cdpEvaluate(
      target.webSocketDebuggerUrl,
      CREEPJS_WEBGL_COLLECT_JS,
    );
    const firewall = analyzeCreepjsFirewall(collected.parameters);
    const report = {
      profileId: PROFILE_ID,
      firewall,
      extensionCount: collected.extensions?.length ?? 0,
      unmasked: {
        vendor: collected.parameters?.UNMASKED_VENDOR_WEBGL,
        renderer: collected.parameters?.UNMASKED_RENDERER_WEBGL,
      },
      checkedAt: new Date().toISOString(),
      pass: !firewall.lowerEntropyWebGL,
    };
    console.log(JSON.stringify(report, null, 2));
    process.exitCode = report.pass ? 0 : 2;
  } finally {
    try { await api(`/api/v1/profiles/${PROFILE_ID}/stop`, { method: "POST" }); } catch { /* ok */ }
    server.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
