/**
 * Shared CDP helpers for PR7 verify scripts.
 */
import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { join } from "node:path";

export const DEFAULT_SERVICE_URL =
  process.env.INTENT_BASE_SERVICE_URL ?? "http://127.0.0.1:17390";

export function getArg(argv, name) {
  const flag = `--${name}`;
  const i = argv.indexOf(flag);
  if (i >= 0 && argv[i + 1] && !argv[i + 1].startsWith("--")) {
    return argv[i + 1];
  }
  return null;
}

export function resolveProfileId(argv) {
  return (
    getArg(argv, "profile") ??
    process.env.INTENT_BASE_PROFILE_ID ??
    "profile_4cd650c103ec46dd90debdb0866fb867"
  );
}

export async function api(serviceUrl, path, init) {
  const res = await fetch(`${serviceUrl}${path}`, init);
  const body = await res.text();
  if (!res.ok) {
    throw new Error(`${init?.method ?? "GET"} ${path} -> ${res.status}: ${body}`);
  }
  return body ? JSON.parse(body) : null;
}

export function contentType(name) {
  if (name.endsWith(".html")) return "text/html; charset=utf-8";
  if (name.endsWith(".js")) return "text/javascript; charset=utf-8";
  if (name.endsWith(".json")) return "application/json; charset=utf-8";
  return "application/octet-stream";
}

export function startStaticServer(pagesDir) {
  return new Promise((resolve, reject) => {
    const server = createServer((req, res) => {
      const raw = (req.url ?? "/").replace(/^\//, "").split("?")[0];
      const name = raw || "index.html";
      const file = join(pagesDir, name);
      try {
        const data = readFileSync(file);
        res.writeHead(200, { "Content-Type": contentType(name) });
        res.end(data);
      } catch {
        res.writeHead(404);
        res.end("not found");
      }
    });
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      resolve({ server, baseUrl: `http://127.0.0.1:${server.address().port}` });
    });
  });
}

export function cdpRun(wsUrl, handlers, timeoutMs = 120000) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    let nextId = 1;
    const pending = new Map();
    let closed = false;
    const timer = setTimeout(() => {
      cleanup(new Error(`CDP timed out after ${timeoutMs}ms`));
    }, timeoutMs);

    function cleanup(err, value) {
      if (closed) return;
      closed = true;
      clearTimeout(timer);
      try {
        ws.close();
      } catch {}
      if (err) reject(err);
      else resolve(value);
    }

    function send(method, params = {}) {
      const id = nextId++;
      return new Promise((res, rej) => {
        pending.set(id, { res, rej });
        ws.send(JSON.stringify({ id, method, params }));
      });
    }

    ws.addEventListener("message", (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id && pending.has(msg.id)) {
        const { res, rej } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) rej(new Error(msg.error.message ?? JSON.stringify(msg.error)));
        else res(msg.result);
      }
    });
    ws.addEventListener("error", (e) => cleanup(e.error ?? new Error("CDP error")));
    ws.addEventListener("close", () => {
      if (!closed) cleanup(new Error("CDP closed early"));
    });
    ws.addEventListener("open", async () => {
      try {
        await send("Runtime.enable");
        await send("Page.enable");
        const result = await handlers(send);
        cleanup(undefined, result);
      } catch (err) {
        cleanup(err);
      }
    });
  });
}

export async function openProbeTab(devtoolsPort, probeUrl) {
  const base = `http://127.0.0.1:${devtoolsPort}`;
  const openRes = await fetch(
    `${base}/json/new?${encodeURIComponent(probeUrl)}`,
    { method: "PUT" },
  );
  if (!openRes.ok) throw new Error(`devtools open failed: ${openRes.status}`);
  const target = await openRes.json();
  if (!target.webSocketDebuggerUrl) {
    throw new Error("devtools target missing webSocketDebuggerUrl");
  }
  return target;
}

export async function getBrowserWebSocketUrl(devtoolsPort) {
  const res = await fetch(`http://127.0.0.1:${devtoolsPort}/json/version`);
  if (!res.ok) {
    throw new Error(`devtools /json/version failed: ${res.status}`);
  }
  const info = await res.json();
  if (!info.webSocketDebuggerUrl) {
    throw new Error("browser webSocketDebuggerUrl missing");
  }
  return info.webSocketDebuggerUrl;
}

export async function grantBrowserPermissions(browserWsUrl, origin, permissions) {
  try {
    await cdpRun(
      browserWsUrl,
      async (send) => {
        await send("Browser.grantPermissions", { origin, permissions });
      },
      10000,
    );
    return true;
  } catch {
    return false;
  }
}

export async function launchAndCollect({
  serviceUrl,
  profileId,
  probeUrl,
  expression = "window.__intentBaseCollect()",
  waitMs = 500,
  evalWaitMs = 1500,
  timeoutMs = 120000,
}) {
  try {
    await api(serviceUrl, `/api/v1/profiles/${profileId}/stop`, { method: "POST" });
  } catch {}
  await new Promise((r) => setTimeout(r, 400));

  const launch = await api(serviceUrl, `/api/v1/profiles/${profileId}/launch`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  });
  await new Promise((r) => setTimeout(r, waitMs));
  const target = await openProbeTab(launch.devtoolsPort, probeUrl);
  const value = await cdpRun(
    target.webSocketDebuggerUrl,
    async (send) => {
      await new Promise((r) => setTimeout(r, evalWaitMs));
      const { result } = await send("Runtime.evaluate", {
        expression,
        awaitPromise: true,
        returnByValue: true,
      });
      if (result.exceptionDetails) {
        throw new Error(result.exceptionDetails.text ?? "evaluate failed");
      }
      return result.value;
    },
    timeoutMs,
  );

  try {
    await api(serviceUrl, `/api/v1/profiles/${profileId}/stop`, { method: "POST" });
  } catch {}

  return value;
}

export function printGateReport(title, gates) {
  const passed = gates.filter((g) => g.ok).length;
  console.log(`\n${title}: ${passed}/${gates.length}`);
  for (const gate of gates) {
    console.log(`${gate.ok ? "PASS" : "FAIL"} ${gate.name}`);
    if (!gate.ok) {
      console.log(`  actual:   ${JSON.stringify(gate.actual)}`);
      console.log(`  expected: ${JSON.stringify(gate.expected)}`);
    }
  }
  return passed === gates.length;
}
