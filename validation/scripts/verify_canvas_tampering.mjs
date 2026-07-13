/**
 * F-009 Canvas tampering / draw-time dither verification.
 *
 * Uses a single DevTools page target (not Puppeteer browser.connect) so stale
 * session-restored localhost tabs cannot break CDP attach.
 */
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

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

function startStaticServer(pagesDir) {
  return new Promise((resolve, reject) => {
    const server = createServer((req, res) => {
      const name = (req.url ?? "/").replace(/^\//, "") || "canvas-tampering-probe.html";
      const file = join(pagesDir, name);
      try {
        const data = readFileSync(file);
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        res.end(data);
      } catch {
        res.writeHead(404);
        res.end("not found");
      }
    });
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const port = server.address().port;
      resolve({ server, baseUrl: `http://127.0.0.1:${port}` });
    });
  });
}

async function openProbeTab(devtoolsPort, probeUrl) {
  const base = `http://127.0.0.1:${devtoolsPort}`;
  const openRes = await fetch(
    `${base}/json/new?${encodeURIComponent(probeUrl)}`,
    { method: "PUT" },
  );
  if (!openRes.ok) {
    throw new Error(`devtools open probe failed: ${openRes.status}`);
  }
  const target = await openRes.json();
  if (!target.webSocketDebuggerUrl) {
    throw new Error("devtools target missing webSocketDebuggerUrl");
  }
  return target;
}

function cdpEvaluate(wsUrl, expression, timeoutMs = 120000) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    let nextId = 1;
    const pending = new Map();
    let closed = false;

    const timer = setTimeout(() => {
      cleanup(new Error(`CDP evaluate timed out after ${timeoutMs}ms`));
    }, timeoutMs);

    function cleanup(err, value) {
      if (closed) {
        return;
      }
      closed = true;
      clearTimeout(timer);
      try {
        ws.close();
      } catch {
        // ignore
      }
      if (err) {
        reject(err);
      } else {
        resolve(value);
      }
    }

    function send(method, params = {}) {
      const id = nextId++;
      ws.send(JSON.stringify({ id, method, params }));
      return new Promise((res, rej) => pending.set(id, { res, rej }));
    }

    ws.addEventListener("message", (event) => {
      let msg;
      try {
        msg = JSON.parse(String(event.data));
      } catch {
        return;
      }
      if (msg.id && pending.has(msg.id)) {
        const { res, rej } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) {
          rej(new Error(msg.error.message ?? JSON.stringify(msg.error)));
        } else {
          res(msg.result);
        }
      }
    });

    ws.addEventListener("error", (event) => {
      cleanup(event.error ?? new Error("CDP websocket error"));
    });

    ws.addEventListener("close", () => {
      if (!closed) {
        cleanup(new Error("CDP websocket closed early"));
      }
    });

    ws.addEventListener("open", async () => {
      try {
        await send("Runtime.enable");
        await send("Page.enable");
        await new Promise((r) => setTimeout(r, 1000));
        const { result } = await send("Runtime.evaluate", {
          expression,
          awaitPromise: true,
          returnByValue: true,
        });
        if (result.exceptionDetails) {
          throw new Error(
            result.exceptionDetails.text ??
              JSON.stringify(result.exceptionDetails),
          );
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

  try {
    await api(`/api/v1/profiles/${PROFILE_ID}/stop`, { method: "POST" });
  } catch {
    // profile may already be stopped
  }
  await new Promise((resolve) => setTimeout(resolve, 500));

  const { server, baseUrl } = await startStaticServer(pagesDir);
  const probeUrl = `${baseUrl}/canvas-tampering-probe.html`;

  try {
    const launch = await api(`/api/v1/profiles/${PROFILE_ID}/launch`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    });

    await new Promise((resolve) => setTimeout(resolve, 500));
    const target = await openProbeTab(launch.devtoolsPort, probeUrl);

    const probe = await cdpEvaluate(
      target.webSocketDebuggerUrl,
      "window.__intentBaseCollect()",
      120000,
    );

    const results = [
      {
        name: "derived.doubleReadStable",
        ok: probe.derived?.doubleReadStable === true,
        actual: probe.derived?.doubleReadStable,
        expected: true,
      },
      {
        name: "derived.readbackPathsMatch",
        ok: probe.derived?.readbackPathsMatch === true,
        actual: probe.derived?.readbackPathsMatch,
        expected: true,
      },
      {
        name: "derived.pngEncodingsMatch",
        ok: probe.derived?.pngEncodingsMatch === true,
        actual: probe.derived?.pngEncodingsMatch,
        expected: true,
      },
      {
        name: "derived.workerOk",
        ok: probe.derived?.workerOk === true,
        actual: probe.derived?.workerOk,
        expected: true,
      },
      {
        name: "derived.mainWorkerMatch",
        ok: probe.derived?.mainWorkerMatch === true,
        actual: probe.derived?.mainWorkerMatch,
        expected: true,
      },
      {
        name: "derived.creepjsPixelModsClean",
        ok: probe.derived?.creepjsPixelModsClean === true,
        actual: probe.derived?.creepjsPixelModsClean,
        expected: true,
      },
      {
        name: "derived.creepjsLowEntropyKnown",
        ok: probe.derived?.creepjsLowEntropyKnown === true,
        actual: probe.derived?.creepjsLowEntropyKnown,
        expected: true,
      },
      {
        name: "main.getImageDataHash present",
        ok:
          typeof probe.main?.getImageDataHash === "string" &&
          probe.main.getImageDataHash.length === 64,
        actual: probe.main?.getImageDataHash,
        expected: "64-char sha256 hex",
      },
    ];

    const report = {
      profileId: PROFILE_ID,
      probeUrl,
      probe,
      results,
      pass: results.every((r) => r.ok),
      checkedAt: new Date().toISOString(),
    };

    console.log(JSON.stringify(report, null, 2));
    process.exitCode = report.pass ? 0 : 2;
  } finally {
    try {
      await api(`/api/v1/profiles/${PROFILE_ID}/stop`, { method: "POST" });
    } catch {
      // best effort
    }
    server.close();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
