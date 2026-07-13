/**
 * F-009 PR2: canvas dither preset A/B harness.
 *
 * Patches persona.json canvasDitherPreset, cold-launches profile, runs
 * canvas-tampering-probe (including CreepJS mods equivalent).
 */
import { createServer } from "node:http";
import { readFileSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = join(__dirname, "../..");
const SERVICE_URL = process.env.INTENT_BASE_SERVICE_URL ?? "http://127.0.0.1:17390";
const PROFILE_ID =
  process.env.INTENT_BASE_PROFILE_ID ??
  process.argv.find((a, i) => process.argv[i - 1] === "--profile") ??
  "";

function parseArgs() {
  const args = process.argv.slice(2);
  const out = {
    profile: PROFILE_ID,
    presets: ["natural-v1", "legacy-uniform"],
    runs: 2,
    output: join(REPO_ROOT, "validation/artifacts/canvas-ab/latest"),
  };
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--profile") out.profile = args[++i];
    else if (args[i] === "--presets") out.presets = args[++i].split(",");
    else if (args[i] === "--runs") out.runs = Number(args[++i]);
    else if (args[i] === "--output") out.output = args[++i];
    else if (args[i] === "--service-url") process.env.INTENT_BASE_SERVICE_URL = args[++i];
  }
  if (!out.profile) {
    throw new Error("--profile is required");
  }
  return out;
}

async function api(path, init) {
  const res = await fetch(`${SERVICE_URL}${path}`, init);
  const body = await res.text();
  if (!res.ok) {
    throw new Error(`${init?.method ?? "GET"} ${path} -> ${res.status}: ${body}`);
  }
  return body ? JSON.parse(body) : null;
}

function personaPath(profileId) {
  return join(REPO_ROOT, "runtime/profiles", profileId, "persona.json");
}

function patchPersonaPreset(profileId, presetId) {
  const path = personaPath(profileId);
  const persona = JSON.parse(readFileSync(path, "utf8"));
  persona.canvasDitherPreset = presetId;
  writeFileSync(path, `${JSON.stringify(persona, null, 2)}\n`, "utf8");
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
      resolve({ server, baseUrl: `http://127.0.0.1:${server.address().port}` });
    });
  });
}

async function openProbeTab(devtoolsPort, probeUrl) {
  const base = `http://127.0.0.1:${devtoolsPort}`;
  const openRes = await fetch(`${base}/json/new?${encodeURIComponent(probeUrl)}`, {
    method: "PUT",
  });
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

async function runProbe(profileId) {
  try {
    await api(`/api/v1/profiles/${profileId}/stop`, { method: "POST" });
  } catch {
    // profile may already be stopped
  }
  await new Promise((r) => setTimeout(r, 500));
  const launch = await api(`/api/v1/profiles/${profileId}/launch`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: "{}",
  });
  await new Promise((r) => setTimeout(r, 500));
  const pagesDir = join(REPO_ROOT, "tools/detection-pages");
  const { server, baseUrl } = await startStaticServer(pagesDir);
  try {
    const target = await openProbeTab(launch.devtoolsPort, `${baseUrl}/canvas-tampering-probe.html`);
    // Must await before finally runs; bare `return cdpEvaluate()` closes server/browser early.
    return await cdpEvaluate(target.webSocketDebuggerUrl, "window.__intentBaseCollect()");
  } finally {
    server.close();
    try {
      await api(`/api/v1/profiles/${profileId}/stop`, { method: "POST" });
    } catch {
      // best effort
    }
  }
}

async function main() {
  const cfg = parseArgs();
  const results = [];
  for (const preset of cfg.presets) {
    patchPersonaPreset(cfg.profile, preset);
    const runs = [];
    for (let i = 0; i < cfg.runs; i++) {
      runs.push(await runProbe(cfg.profile));
    }
    const hashes = runs.map((r) => r.main?.getImageDataHash);
    const mods = runs.map((r) => r.derived?.creepjsModsTriggered);
    results.push({
      preset,
      runs,
      canvasHash: hashes[0],
      restartStable: hashes.every((h) => h === hashes[0]),
      creepjsModsTriggered: mods.some(Boolean),
      lsbBalanceScore: runs[0]?.derived?.lsbBalanceScore,
    });
  }
  const recommended =
    results.find((r) => !r.creepjsModsTriggered && r.restartStable) ?? results[0];
  const report = {
    profileId: cfg.profile,
    presets: cfg.presets,
    results,
    recommendedPreset: recommended?.preset,
    checkedAt: new Date().toISOString(),
  };
  const { mkdirSync } = await import("node:fs");
  mkdirSync(cfg.output, { recursive: true });
  writeFileSync(join(cfg.output, "grid-results.json"), `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify(report, null, 2));
  process.exitCode = results.some((r) => r.creepjsModsTriggered) ? 2 : 0;
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
