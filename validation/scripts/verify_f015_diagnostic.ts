/**
 * F-015 diagnostic (plan A): performance.memory + timing parallelism.
 *
 * Usage:
 *   node dist/verify_f015_diagnostic.js --profile <id> \
 *       [--service-url http://127.0.0.1:17390] \
 *       [--output validation/artifacts/f015-diagnostic/<ts>] \
 *       [--host-cores 16] [--host-ram-gb 32] [--port 8767]
 *
 * Writes:
 *   03-performance-memory.json
 *   04-timing-parallelism.json
 *   03-04-summary.json
 */

import { createServer, type Server } from "node:http";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { launchProfile } from "@intent-base/sdk";

import { artifactsDir, getFlag, requireProfileId, timestamp } from "./_util.js";

const DEFAULT_SERVICE_URL = "http://127.0.0.1:17390";

/** Minimal Worker surface for code executed inside page.evaluate (browser context). */
interface BrowserWorkerLike {
  onmessage: ((ev: { data: unknown }) => void) | null;
  onerror: ((err: { message?: string }) => void) | null;
  postMessage(message: unknown): void;
  terminate(): void;
}

interface PersonaHardware {
  hardwareConcurrency: number;
  deviceMemory: number;
  seed: string;
}

interface HardwareSnapshot {
  hardwareConcurrency: number;
  deviceMemory: number;
  maxTouchPoints?: number;
  performanceMemory: {
    jsHeapSizeLimit: number;
    totalJSHeapSize: number;
    usedJSHeapSize: number;
  } | null;
}

interface MemoryDiagnostic {
  personaExpected: PersonaHardware;
  hostBaseline: { logicalCores: number; ramGb: number } | null;
  main: HardwareSnapshot;
  dedicatedWorker: HardwareSnapshot | { error: string };
  offscreenWorker: HardwareSnapshot | { error: string };
  analysis: {
    hcMatchesPersona: boolean;
    memMatchesPersona: boolean;
    mainWorkerHcMatch: boolean;
    mainWorkerMemMatch: boolean;
    jsHeapSizeLimit: number | null;
    inferredMemoryTierGb: number | null;
    heapLimitConsistentWithPersonaMem: boolean | null;
    heapLimitConsistentWithHostRam: boolean | null;
    h1PerformanceMemoryLikely: boolean;
    notes: string[];
  };
}

interface TimingSample {
  workers: number;
  elapsedMs: number;
}

interface TimingDiagnostic {
  personaHc: number;
  hostLogicalCores: number;
  durationMsPerWorker: number;
  maxWorkers: number;
  samples: TimingSample[];
  estimatedParallelism: number;
  h4TimingLikely: boolean;
  notes: string[];
}

function repoRoot(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  return path.resolve(here, "../../..");
}

function detectionPagesDir(): string {
  return path.join(repoRoot(), "tools", "detection-pages");
}

async function startStaticServer(root: string, port: number): Promise<Server> {
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url ?? "/", `http://127.0.0.1:${port}`);
      let rel = decodeURIComponent(url.pathname);
      if (rel === "/") rel = "/hardware-deep-probe.html";
      const filePath = path.normalize(path.join(root, rel.replace(/^\//, "")));
      if (!filePath.startsWith(path.normalize(root))) {
        res.writeHead(403);
        res.end("forbidden");
        return;
      }
      const data = await readFile(filePath);
      const ext = path.extname(filePath).toLowerCase();
      const type =
        ext === ".html"
          ? "text/html; charset=utf-8"
          : ext === ".js"
            ? "text/javascript; charset=utf-8"
            : "application/octet-stream";
      res.writeHead(200, { "Content-Type": type });
      res.end(data);
    } catch {
      res.writeHead(404);
      res.end("not found");
    }
  });
  await new Promise<void>((resolve, reject) => {
    server.listen(port, "127.0.0.1", () => resolve());
    server.on("error", reject);
  });
  return server;
}

function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

async function launchWithRetry(
  profileId: string,
  options: Parameters<typeof launchProfile>[1],
  attempts = 3,
): Promise<Awaited<ReturnType<typeof launchProfile>>> {
  let lastErr: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await launchProfile(profileId, options);
    } catch (err) {
      lastErr = err;
      const code = (err as { code?: string }).code;
      if (
        i + 1 < attempts &&
        (code === "CDP_ENDPOINT_INVALID" || code === "CHROMIUM_EXITED_EARLY")
      ) {
        await sleep(4000);
        continue;
      }
      throw err;
    }
  }
  throw lastErr;
}

async function fetchPersonaHardware(
  profileId: string,
  serviceUrl: string,
): Promise<PersonaHardware> {
  const base = serviceUrl.replace(/\/$/, "");
  const res = await fetch(`${base}/api/v1/profiles/${profileId}/persona`);
  if (!res.ok) {
    throw new Error(`persona fetch failed: HTTP ${res.status}`);
  }
  const persona = (await res.json()) as {
    seed?: string;
    hardwareConcurrency?: number;
    deviceMemory?: number;
  };
  return {
    seed: persona.seed ?? "",
    hardwareConcurrency: Number(persona.hardwareConcurrency ?? 0),
    deviceMemory: Number(persona.deviceMemory ?? 0),
  };
}

/** Rough Chrome jsHeapSizeLimit tier → deviceMemory (GB) on Windows. */
function inferMemoryTierGb(jsHeapSizeLimit: number | null): number | null {
  if (jsHeapSizeLimit == null || jsHeapSizeLimit <= 0) return null;
  if (jsHeapSizeLimit < 1_800_000_000) return 4;
  if (jsHeapSizeLimit < 3_500_000_000) return 8;
  return 16;
}

function heapTierMatchesDeviceMemory(
  jsHeapSizeLimit: number | null,
  deviceMemoryGb: number,
): boolean | null {
  const tier = inferMemoryTierGb(jsHeapSizeLimit);
  if (tier == null) return null;
  return tier === deviceMemoryGb;
}

async function collectMemoryDiagnostic(page: any): Promise<Omit<MemoryDiagnostic, "personaExpected" | "hostBaseline" | "analysis">> {
  return page.evaluate(async () => {
    const BrowserWorker = (
      globalThis as unknown as { Worker: new (url: string) => BrowserWorkerLike }
    ).Worker;

    function snap(scope: any) {
      const perf = scope.performance;
      const mem =
        perf && "memory" in perf
          ? {
              jsHeapSizeLimit: perf.memory.jsHeapSizeLimit,
              totalJSHeapSize: perf.memory.totalJSHeapSize,
              usedJSHeapSize: perf.memory.usedJSHeapSize,
            }
          : null;
      return {
        hardwareConcurrency: scope.navigator.hardwareConcurrency,
        deviceMemory: scope.navigator.deviceMemory,
        maxTouchPoints: scope.navigator.maxTouchPoints,
        performanceMemory: mem,
      };
    }

    const main = snap(globalThis);

    const dedicatedWorker = await new Promise<any>((resolve, reject) => {
      const w = new BrowserWorker("./hardware-deep-worker.js");
      w.onmessage = (ev: { data: unknown }) => {
        w.terminate();
        resolve(ev.data);
      };
      w.onerror = (err: { message?: string }) => {
        w.terminate();
        reject(err.message || String(err));
      };
      setTimeout(() => {
        w.terminate();
        reject(new Error("dedicated worker timeout"));
      }, 8000);
    }).catch((e) => ({ error: String(e) }));

    const offscreenWorker = await new Promise<any>((resolve) => {
      const src = `
        onmessage = () => {
          const perf = performance;
          const mem = perf && perf.memory ? {
            jsHeapSizeLimit: perf.memory.jsHeapSizeLimit,
            totalJSHeapSize: perf.memory.totalJSHeapSize,
            usedJSHeapSize: perf.memory.usedJSHeapSize,
          } : null;
          postMessage({
            hardwareConcurrency: navigator.hardwareConcurrency,
            deviceMemory: navigator.deviceMemory,
            performanceMemory: mem,
          });
        };
      `;
      const w = new BrowserWorker(
        URL.createObjectURL(new Blob([src], { type: "text/javascript" })),
      );
      w.onmessage = (e: { data: unknown }) => {
        w.terminate();
        resolve(e.data);
      };
      w.postMessage(null);
      setTimeout(() => resolve({ error: "offscreen worker timeout" }), 8000);
    });

    return { main, dedicatedWorker, offscreenWorker };
  });
}

async function collectTimingDiagnostic(
  page: any,
  durationMs: number,
  maxWorkers: number,
): Promise<Omit<TimingDiagnostic, "personaHc" | "hostLogicalCores" | "h4TimingLikely" | "notes">> {
  return page.evaluate(
    async ({ durationMs, maxWorkers }: { durationMs: number; maxWorkers: number }) => {
      const BrowserWorker = (
        globalThis as unknown as { Worker: new (url: string) => BrowserWorkerLike }
      ).Worker;

      function runN(n: number): Promise<number> {
        return new Promise((resolve) => {
          const blob = new Blob(
            [
              `const t = performance.now();
               while (performance.now() - t < ${durationMs}) {}
               postMessage(performance.now());`,
            ],
            { type: "text/javascript" },
          );
          const url = URL.createObjectURL(blob);
          const t0 = performance.now();
          Promise.all(
            Array.from({ length: n }, () =>
              new Promise<void>((r) => {
                const w = new BrowserWorker(url);
                w.onmessage = () => {
                  w.terminate();
                  r();
                };
              }),
            ),
          ).then(() => {
            URL.revokeObjectURL(url);
            resolve(performance.now() - t0);
          });
        });
      }

      const samples: { workers: number; elapsedMs: number }[] = [];
      for (let n = 1; n <= maxWorkers; n++) {
        samples.push({ workers: n, elapsedMs: await runN(n) });
      }

      let estimatedParallelism = 1;
      let bestImprovement = 0;
      for (let i = 1; i < samples.length; i++) {
        const prev = samples[i - 1].elapsedMs;
        const cur = samples[i].elapsedMs;
        if (prev <= 0) continue;
        const improvement = (prev - cur) / prev;
        if (improvement > bestImprovement && improvement > 0.12) {
          bestImprovement = improvement;
          estimatedParallelism = samples[i].workers;
        }
      }

      return { durationMsPerWorker: durationMs, maxWorkers, samples, estimatedParallelism };
    },
    { durationMs, maxWorkers },
  );
}

function analyzeMemory(
  persona: PersonaHardware,
  host: { logicalCores: number; ramGb: number } | null,
  collected: Omit<MemoryDiagnostic, "personaExpected" | "hostBaseline" | "analysis">,
): MemoryDiagnostic["analysis"] {
  const notes: string[] = [];
  const main = collected.main;
  const worker =
    collected.dedicatedWorker && !("error" in collected.dedicatedWorker)
      ? collected.dedicatedWorker
      : null;

  const hcMatchesPersona = main.hardwareConcurrency === persona.hardwareConcurrency;
  const memMatchesPersona = main.deviceMemory === persona.deviceMemory;
  const mainWorkerHcMatch =
    worker != null ? worker.hardwareConcurrency === main.hardwareConcurrency : false;
  const mainWorkerMemMatch =
    worker != null ? worker.deviceMemory === main.deviceMemory : false;

  const jsHeapSizeLimit = main.performanceMemory?.jsHeapSizeLimit ?? null;
  const inferredMemoryTierGb = inferMemoryTierGb(jsHeapSizeLimit);
  const heapLimitConsistentWithPersonaMem = heapTierMatchesDeviceMemory(
    jsHeapSizeLimit,
    persona.deviceMemory,
  );
  const heapLimitConsistentWithHostRam = host
    ? heapTierMatchesDeviceMemory(jsHeapSizeLimit, host.ramGb >= 16 ? 16 : host.ramGb >= 8 ? 8 : 4)
    : null;

  if (!hcMatchesPersona) {
    notes.push("main hc != persona — navigator hook or persona mismatch");
  }
  if (!memMatchesPersona) {
    notes.push("main deviceMemory != persona");
  }
  if (worker && !mainWorkerHcMatch) {
    notes.push("dedicated worker hc != main — H2 leak");
  }
  if (jsHeapSizeLimit != null && heapLimitConsistentWithPersonaMem === false) {
    notes.push(
      `jsHeapSizeLimit ${jsHeapSizeLimit} tier ${inferredMemoryTierGb}GB != persona deviceMemory ${persona.deviceMemory}GB — H1 likely`,
    );
  }
  if (
    host &&
    jsHeapSizeLimit != null &&
    heapLimitConsistentWithHostRam === true &&
    heapLimitConsistentWithPersonaMem === false
  ) {
    notes.push("heap limit matches host RAM tier, not persona — strong H1 signal");
  }
  if (
    host &&
    hcMatchesPersona &&
    persona.hardwareConcurrency === host.logicalCores
  ) {
    notes.push(
      "persona hc equals host cores — cannot distinguish leak from seed collision; use a profile with persona hc << host for F-015 reproduction",
    );
  }

  const h1PerformanceMemoryLikely =
    jsHeapSizeLimit != null &&
    heapLimitConsistentWithPersonaMem === false &&
    (heapLimitConsistentWithHostRam === true ||
      notes.some((n) => n.includes("H1 likely")));

  return {
    hcMatchesPersona,
    memMatchesPersona,
    mainWorkerHcMatch,
    mainWorkerMemMatch,
    jsHeapSizeLimit,
    inferredMemoryTierGb,
    heapLimitConsistentWithPersonaMem,
    heapLimitConsistentWithHostRam,
    h1PerformanceMemoryLikely,
    notes,
  };
}

function analyzeTiming(
  personaHc: number,
  hostLogicalCores: number,
  timing: Omit<TimingDiagnostic, "personaHc" | "hostLogicalCores" | "h4TimingLikely" | "notes">,
): Pick<TimingDiagnostic, "h4TimingLikely" | "notes"> {
  const notes: string[] = [];
  const est = timing.estimatedParallelism;
  const h4TimingLikely =
    est >= Math.max(8, Math.floor(hostLogicalCores * 0.5)) &&
    personaHc < est - 2;

  if (personaHc >= hostLogicalCores - 2) {
    notes.push("persona hc close to host — timing test cannot clearly detect H4");
  }
  if (h4TimingLikely) {
    notes.push(
      `estimatedParallelism=${est} >> persona hc=${personaHc} — H4 timing inference likely`,
    );
  } else {
    notes.push(`estimatedParallelism=${est}; inconclusive or consistent with persona`);
  }

  return { h4TimingLikely, notes };
}

function loadHostBaseline(outDir: string, hostCores?: number, hostRamGb?: number) {
  if (hostCores != null && hostRamGb != null) {
    return { logicalCores: hostCores, ramGb: hostRamGb };
  }
  const p = path.join(outDir, "host-baseline.json");
  try {
    return JSON.parse(readFileSync(p, "utf8")) as {
      logicalCores: number;
      ramGb: number;
    };
  } catch {
    return null;
  }
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const profileId = requireProfileId(args);
  const serviceUrl = getFlag(args, "service-url") ?? DEFAULT_SERVICE_URL;
  const timeoutMs = Number.parseInt(getFlag(args, "timeout-ms") ?? "90000", 10);
  const port = Number.parseInt(getFlag(args, "port") ?? "8767", 10);
  const timingDurationMs = Number.parseInt(getFlag(args, "timing-duration-ms") ?? "200", 10);
  const timingMaxWorkers = Number.parseInt(getFlag(args, "timing-max-workers") ?? "16", 10);
  const hostCores = getFlag(args, "host-cores");
  const hostRamGb = getFlag(args, "host-ram-gb");

  const outDir =
    getFlag(args, "output") ??
    path.join(artifactsDir(import.meta.url), "f015-diagnostic", timestamp());
  mkdirSync(outDir, { recursive: true });

  const persona = await fetchPersonaHardware(profileId, serviceUrl);
  const hostBaseline = loadHostBaseline(
    outDir,
    hostCores ? Number.parseInt(hostCores, 10) : undefined,
    hostRamGb ? Number.parseInt(hostRamGb, 10) : undefined,
  );

  const pagesRoot = detectionPagesDir();
  const server = await startStaticServer(pagesRoot, port);
  const probeUrl = `http://127.0.0.1:${port}/hardware-deep-probe.html`;

  console.log("F-015 diagnostic");
  console.log("  profile:", profileId);
  console.log("  probe:", probeUrl);
  console.log("  output:", outDir);

  try {
    const launch = await launchWithRetry(profileId, {
      serviceUrl,
      timeoutMs,
      autoStop: true,
    });

    try {
      const context = launch.context as any;
      const page =
        context && typeof context.newPage === "function"
          ? await context.newPage()
          : (launch.page as any);

      await page.goto(probeUrl, { waitUntil: "domcontentloaded", timeout: timeoutMs });
      await page.waitForTimeout(1500);

      const memoryCollected = await collectMemoryDiagnostic(page);
      const memoryAnalysis = analyzeMemory(persona, hostBaseline, memoryCollected);
      const memoryResult: MemoryDiagnostic = {
        personaExpected: persona,
        hostBaseline,
        ...memoryCollected,
        analysis: memoryAnalysis,
      };

      const timingPartial = await collectTimingDiagnostic(
        page,
        timingDurationMs,
        timingMaxWorkers,
      );
      const timingNotes = analyzeTiming(
        persona.hardwareConcurrency,
        hostBaseline?.logicalCores ?? timingMaxWorkers,
        timingPartial,
      );
      const timingResult: TimingDiagnostic = {
        personaHc: persona.hardwareConcurrency,
        hostLogicalCores: hostBaseline?.logicalCores ?? timingMaxWorkers,
        ...timingPartial,
        ...timingNotes,
      };

      const memPath = path.join(outDir, "03-performance-memory.json");
      const timingPath = path.join(outDir, "04-timing-parallelism.json");
      const summaryPath = path.join(outDir, "03-04-summary.json");

      writeFileSync(memPath, JSON.stringify(memoryResult, null, 2), "utf8");
      writeFileSync(timingPath, JSON.stringify(timingResult, null, 2), "utf8");
      writeFileSync(
        summaryPath,
        JSON.stringify(
          {
            profileId,
            probeUrl,
            h1PerformanceMemoryLikely: memoryAnalysis.h1PerformanceMemoryLikely,
            h4TimingLikely: timingResult.h4TimingLikely,
            memoryNotes: memoryAnalysis.notes,
            timingNotes: timingResult.notes,
          },
          null,
          2,
        ),
        "utf8",
      );

      console.log("wrote", memPath);
      console.log("wrote", timingPath);
      console.log("H1 likely:", memoryAnalysis.h1PerformanceMemoryLikely);
      console.log("H4 likely:", timingResult.h4TimingLikely);

      if (memoryAnalysis.heapLimitConsistentWithPersonaMem === false) {
        console.error(
          "F-015 H1 gate failed: jsHeapSizeLimit tier does not match persona deviceMemory",
        );
        process.exit(2);
      }
    } finally {
      await launch.close();
      await sleep(3000);
    }
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
