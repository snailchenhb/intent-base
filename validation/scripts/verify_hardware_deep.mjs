/**
 * F-015 hardware deep verification (PR3 — core gates, CDP-native).
 *
 * Usage:
 *   node verify_hardware_deep.mjs --profile <id> [--host-cores 16] [--host-ram-gb 32]
 *       [--full-botty] [--with-botty]
 */
import { createServer } from "node:http";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

import {
  heapTierMatchesDeviceMemory,
  inferMemoryTierGb,
} from "./_performance_memory_tiers.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const SERVICE_URL = process.env.INTENT_BASE_SERVICE_URL ?? "http://127.0.0.1:17390";

function getArg(name) {
  const flag = `--${name}`;
  const i = process.argv.indexOf(flag);
  if (i >= 0 && process.argv[i + 1] && !process.argv[i + 1].startsWith("--")) {
    return process.argv[i + 1];
  }
  return null;
}

const PROFILE_ID =
  getArg("profile") ??
  process.env.INTENT_BASE_PROFILE_ID ??
  "profile_4cd650c103ec46dd90debdb0866fb867";
const HOST_CORES = getArg("host-cores");
const FULL_BOTTY =
  process.argv.includes("--full-botty") || process.argv.includes("--with-botty");
const OUTPUT_DIR = getArg("output");

async function api(path, init) {
  const res = await fetch(`${SERVICE_URL}${path}`, init);
  const body = await res.text();
  if (!res.ok) {
    throw new Error(`${init?.method ?? "GET"} ${path} -> ${res.status}: ${body}`);
  }
  return body ? JSON.parse(body) : null;
}

function contentType(name) {
  if (name.endsWith(".html")) return "text/html; charset=utf-8";
  if (name.endsWith(".js")) return "text/javascript; charset=utf-8";
  if (name.endsWith(".json")) return "application/json; charset=utf-8";
  return "application/octet-stream";
}

function startStaticServer(pagesDir) {
  return new Promise((resolve, reject) => {
    const server = createServer((req, res) => {
      const raw = (req.url ?? "/").replace(/^\//, "").split("?")[0];
      const name = raw || "hardware-deep-probe.html";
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

function cdpRun(wsUrl, handlers, timeoutMs = 180000) {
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

    ws.addEventListener("error", (event) => {
      cleanup(event.error ?? new Error("CDP websocket error"));
    });

    ws.addEventListener("close", () => {
      if (!closed) cleanup(new Error("CDP websocket closed early"));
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

async function evaluateCollect(wsUrl) {
  return cdpRun(wsUrl, async (send) => {
    await new Promise((r) => setTimeout(r, 2000));
    const { result } = await send("Runtime.evaluate", {
      expression: "window.__intentBaseCollect()",
      awaitPromise: true,
      returnByValue: true,
    });
    if (result.exceptionDetails) {
      throw new Error(
        result.exceptionDetails.text ?? JSON.stringify(result.exceptionDetails),
      );
    }
    return result.value;
  });
}

async function evaluateCollectAfterReload(wsUrl) {
  return cdpRun(wsUrl, async (send) => {
    await send("Page.reload", { ignoreCache: true });
    await new Promise((r) => setTimeout(r, 2500));
    const { result } = await send("Runtime.evaluate", {
      expression: "window.__intentBaseCollect()",
      awaitPromise: true,
      returnByValue: true,
    });
    if (result.exceptionDetails) {
      throw new Error(
        result.exceptionDetails.text ?? JSON.stringify(result.exceptionDetails),
      );
    }
    return result.value;
  });
}

function scopeOk(scope) {
  return scope && !scope.error;
}

function buildCoreGates(probe, persona, reloadProbe, timing) {
  const d = probe.derived ?? {};
  const hc = persona.hardwareConcurrency;
  const mem = persona.deviceMemory;
  const limit1 = probe.main?.performanceMemory?.jsHeapSizeLimit ?? null;
  const limit2 = reloadProbe?.main?.performanceMemory?.jsHeapSizeLimit ?? null;

  const gates = [
    {
      name: "mainHcMatchesPersona",
      ok: probe.main?.hardwareConcurrency === hc,
      actual: probe.main?.hardwareConcurrency,
      expected: hc,
    },
    {
      name: "mainMemMatchesPersona",
      ok: probe.main?.deviceMemory === mem,
      actual: probe.main?.deviceMemory,
      expected: mem,
    },
    {
      name: "dedicatedWorkerHcMemMatch",
      ok: d.dedicatedWorkerHcMemMatch === true,
      actual: d.dedicatedWorkerHcMemMatch,
      expected: true,
    },
    {
      name: "sharedWorkerHcMemMatch",
      ok: scopeOk(probe.sharedWorker) ? d.sharedWorkerHcMemMatch === true : false,
      actual: d.sharedWorkerHcMemMatch,
      expected: true,
    },
    {
      name: "serviceWorkerHcMemMatch",
      ok: scopeOk(probe.serviceWorker) ? d.serviceWorkerHcMemMatch === true : false,
      actual: d.serviceWorkerHcMemMatch,
      expected: true,
    },
    {
      name: "heapTierMatchesPersona",
      ok: heapTierMatchesDeviceMemory(limit1, mem) === true,
      actual: inferMemoryTierGb(limit1),
      expected: mem,
    },
    {
      name: "mainWorkerHeapLimitMatch",
      ok:
        d.mainWorkerHeapMatch === true ||
        d.performanceMemoryMainThreadOnly === true,
      actual: {
        mainWorkerHeapMatch: d.mainWorkerHeapMatch,
        performanceMemoryMainThreadOnly: d.performanceMemoryMainThreadOnly,
      },
      expected: true,
    },
    {
      name: "allScopesHeapLimitMatch",
      ok:
        d.allScopesHeapMatch === true ||
        d.performanceMemoryMainThreadOnly === true,
      actual: {
        allScopesHeapMatch: d.allScopesHeapMatch,
        performanceMemoryMainThreadOnly: d.performanceMemoryMainThreadOnly,
        scopesWithHeapLimit: d.scopesWithHeapLimit,
      },
      expected: true,
    },
    {
      name: "heapLimitRestartStable",
      ok: limit1 != null && limit2 != null && limit1 === limit2,
      actual: { first: limit1, afterReload: limit2 },
      expected: "equal",
    },
  ];

  if (HOST_CORES && timing) {
    const hostCores = Number.parseInt(HOST_CORES, 10);
    gates.push({
      name: "timingNotLeakingHostCores",
      ok: timing.estimatedParallelism <= hc + 2,
      actual: timing.estimatedParallelism,
      expected: `<= ${hc + 2} (host ${hostCores})`,
    });
  }

  return gates;
}

async function collectTiming(wsUrl, personaHc) {
  return cdpRun(wsUrl, async (send) => {
    const { result } = await send("Runtime.evaluate", {
      expression: `(async () => {
        const durationMs = 200;
        const maxWorkers = 16;
        const samples = [];
        for (let w = 1; w <= maxWorkers; w += 1) {
          const workers = [];
          const t0 = performance.now();
          await new Promise((resolve) => {
            let done = 0;
            for (let i = 0; i < w; i += 1) {
              const blob = new Blob(['onmessage=()=>{let s=0;for(let i=0;i<1e6;i++)s+=i;postMessage(s)}'], {type:'application/javascript'});
              const worker = new Worker(URL.createObjectURL(blob));
              worker.onmessage = () => { worker.terminate(); if (++done === w) resolve(); };
              worker.postMessage(0);
            }
          });
          samples.push({ workers: w, elapsedMs: performance.now() - t0 });
        }
        let estimatedParallelism = 1;
        let best = 0;
        for (let i = 1; i < samples.length; i += 1) {
          const prev = samples[i-1].elapsedMs;
          const cur = samples[i].elapsedMs;
          if (prev <= 0) continue;
          const improvement = (prev - cur) / prev;
          if (improvement > best && improvement > 0.12) {
            best = improvement;
            estimatedParallelism = samples[i].workers;
          }
        }
        return { samples, estimatedParallelism, personaHc: ${personaHc} };
      })()`,
      awaitPromise: true,
      returnByValue: true,
    });
    if (result.exceptionDetails) {
      throw new Error(result.exceptionDetails.text ?? "timing probe failed");
    }
    return result.value;
  });
}

async function runBottyGates(wsUrl, pagesDir, baseUrl) {
  const gates = [];

  const basic = await cdpRun(wsUrl, async (send) => {
    await send("Page.navigate", { url: `${baseUrl}/botty-basic-probe.html` });
    await new Promise((r) => setTimeout(r, 3500));
    const { result } = await send("Runtime.evaluate", {
      expression: "window.__intentBaseCollect()",
      awaitPromise: true,
      returnByValue: true,
    });
    return result.value;
  });

  gates.push({
    name: "stackLimitStable",
    ok: basic?.derived?.stackLimitStable === true,
    actual: { a: basic?.stackLimitA, b: basic?.stackLimitB },
    expected: "equal",
  });
  gates.push({
    name: "fpsInRangeOrSwiftShader",
    ok: basic?.derived?.fpsInRange === true,
    actual: { fps: basic?.roundedAvgFps, swiftShader: basic?.swiftShader },
    expected: true,
  });

  const perfMem = await cdpRun(wsUrl, async (send) => {
    await send("Page.navigate", { url: `${baseUrl}/botty-perf-memory-probe.html` });
    await new Promise((r) => setTimeout(r, 12000));
    const { result } = await send("Runtime.evaluate", {
      expression: "window.__intentBaseCollect()",
      awaitPromise: true,
      returnByValue: true,
    });
    return result.value;
  });

  gates.push({
    name: "perfMemoryNoAutomationSpike",
    ok: perfMem?.derived?.perfMemoryNoAutomationSpike === true,
    actual: perfMem?.derived?.perfMemorySpikeCount,
    expected: "< 25",
  });

  return { gates, basic, perfMem };
}

async function main() {
  const personaPath = join(
    __dirname,
    "../../runtime/profiles",
    PROFILE_ID,
    "persona.json",
  );
  const persona = JSON.parse(readFileSync(personaPath, "utf8"));
  const pagesDir = join(__dirname, "../../tools/detection-pages");
  const hc = persona.hardwareConcurrency;
  const mem = persona.deviceMemory;

  try {
    await api(`/api/v1/profiles/${PROFILE_ID}/stop`, { method: "POST" });
  } catch {}
  await new Promise((resolve) => setTimeout(resolve, 500));

  const { server, baseUrl } = await startStaticServer(pagesDir);
  const probeUrl = `${baseUrl}/hardware-deep-probe.html?hc=${hc}&mem=${mem}`;

  try {
    const launch = await api(`/api/v1/profiles/${PROFILE_ID}/launch`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    });

    await new Promise((resolve) => setTimeout(resolve, 500));
    const target = await openProbeTab(launch.devtoolsPort, probeUrl);
    const wsUrl = target.webSocketDebuggerUrl;

    const probe = await evaluateCollect(wsUrl);
    const reloadProbe = await evaluateCollectAfterReload(wsUrl);

    let timing = null;
    if (HOST_CORES) {
      timing = await collectTiming(wsUrl, hc);
    }

    let botty = null;
    let results = buildCoreGates(probe, persona, reloadProbe, timing);
    if (FULL_BOTTY) {
      botty = await runBottyGates(wsUrl, pagesDir, baseUrl);
      results = results.concat(botty.gates);
    }

    const report = {
      profileId: PROFILE_ID,
      persona: { hardwareConcurrency: hc, deviceMemory: mem },
      probeUrl,
      probe,
      reloadProbe,
      timing,
      botty,
      results,
      pass: results.every((r) => r.ok),
      checkedAt: new Date().toISOString(),
    };

    if (OUTPUT_DIR) {
      mkdirSync(OUTPUT_DIR, { recursive: true });
      writeFileSync(
        join(OUTPUT_DIR, "result.json"),
        JSON.stringify(report, null, 2),
        "utf8",
      );
    }

    console.log(JSON.stringify(report, null, 2));
    const failed = results.filter((r) => !r.ok);
    if (failed.length) {
      console.error(`verify_hardware_deep: ${failed.length} gate(s) failed`);
      for (const f of failed) {
        console.error(`  - ${f.name}: expected ${JSON.stringify(f.expected)}, got ${JSON.stringify(f.actual)}`);
      }
    }
    process.exitCode = report.pass ? 0 : 2;
  } finally {
    server.close();
    try {
      await api(`/api/v1/profiles/${PROFILE_ID}/stop`, { method: "POST" });
    } catch {}
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
