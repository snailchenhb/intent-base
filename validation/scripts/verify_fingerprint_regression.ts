/**
 * End-to-end fingerprint regression gate.
 *
 * Motivation (F-002 post-mortem): the audio-noise bug shipped a build whose
 * *unit tests passed* while the real browser produced an un-noised audioHash
 * that was byte-identical between stock, persona-A and persona-B. Unit tests
 * cannot catch that class of "compiles + passes but the actual patched Chrome
 * doesn't apply noise" regression. This harness closes the loop with a real
 * launch → collect → assert cycle against the built `out/intentbase/chrome.exe`.
 *
 * Hard gates (any failure => process exit code 2):
 *   1. seed-derived        — persona canvasHash AND audioHash are present.
 *   2. cross-seed variance  — Profile A and Profile B (different seeds) produce
 *                             DIFFERENT canvasHash AND audioHash. This is the
 *                             direct F-002 signature: broken noise makes two
 *                             seeds collide. (Requires a second profile/seed.)
 *   3. not-stock            — persona canvasHash AND audioHash differ from the
 *                             stock baseline. Strongest when --stock-chromium
 *                             (or INTENT_BASE_CHROMIUM_PATH) points at the SAME
 *                             patched binary launched WITHOUT a persona; falls
 *                             back to Playwright's bundled Chromium otherwise.
 *   4. restart-stable       — the SAME profile yields identical canvas/audio
 *                             hashes across `--runs` cold relaunches (persona is
 *                             seed-derived, so it must be deterministic).
 *   5. no WebRTC leak       — persona does not leak a private/local IP.
 *
 * A profile can be supplied by id (persistent) or created on the fly from a
 * fixed seed (ephemeral; deleted at the end unless --keep-created). Fixed seeds
 * make the run reproducible in CI.
 *
 * Usage:
 *   node dist/verify_fingerprint_regression.js
 *       (--profile-a <id> | --seed-a <seed>)
 *       [--profile-b <id> | --seed-b <seed>]
 *       [--suite canvas-audio-webrtc] [--runs 2]
 *       [--service-url http://127.0.0.1:17390]
 *       [--stock-chromium <path-to-chrome.exe>]
 *       [--timeout-ms 60000] [--headful] [--keep-created] [--output <dir>]
 */

import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { runDetection, type Launcher } from "@intent-base/detection-runner";
import type { DetectionReport } from "@intent-base/detection-runner/report";
import type { Suite } from "@intent-base/detection-runner/pages";
import { chromium } from "playwright";

import { artifactsDir, getFlag, hasFlag, timestamp } from "./_util.js";

const DEFAULT_SERVICE_URL = "http://127.0.0.1:17390";

interface HashSample {
  canvasHash?: string;
  audioHash?: string;
  userAgent?: string;
  webrtcLocalIpLeak?: boolean;
}

interface ResolvedProfile {
  /** Profile id used for launch. */
  id: string;
  /** Seed, when known (created-from-seed profiles). */
  seed?: string;
  /** True when this harness created the profile and should delete it. */
  ephemeral: boolean;
}

function sampleOf(report: DetectionReport): HashSample {
  const s = report.summary;
  return {
    canvasHash: s.canvasHash,
    audioHash: s.audioHash,
    userAgent: s.userAgent,
    webrtcLocalIpLeak: s.webrtcLocalIpLeak,
  };
}

/** Playwright launcher for the stock baseline (no persona). */
function stockLauncher(headless: boolean, executablePath?: string): Launcher {
  return async () => {
    const browser = await chromium.launch({
      headless,
      ...(executablePath ? { executablePath } : {}),
    });
    const context = await browser.newContext();
    const page = await context.newPage();
    return {
      metadata: {
        profileId: "stock",
        cdpEndpoint: "",
        pid: 0,
        userDataPath: "",
        browserLogPath: "",
      },
      page: page as never,
      context: { newPage: () => context.newPage() as never },
      close: async () => {
        await browser.close();
      },
    };
  };
}

async function createProfileFromSeed(
  serviceUrl: string,
  seed: string,
  name: string,
): Promise<string> {
  const res = await fetch(`${serviceUrl}/api/v1/profiles`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name, seed }),
  });
  if (!res.ok) {
    throw new Error(
      `create profile failed (${res.status}): ${await res.text().catch(() => "")}`,
    );
  }
  const detail = (await res.json()) as { id?: string };
  if (!detail.id) {
    throw new Error("create profile response missing id");
  }
  return detail.id;
}

async function deleteProfile(serviceUrl: string, id: string): Promise<void> {
  try {
    await fetch(`${serviceUrl}/api/v1/profiles/${id}`, { method: "DELETE" });
  } catch (err) {
    console.warn(`cleanup: failed to delete ${id}:`, err);
  }
}

/** Resolve a profile from --profile-<slot> (persistent) or --seed-<slot>. */
async function resolveProfile(
  args: string[],
  slot: "a" | "b",
  serviceUrl: string,
  required: boolean,
): Promise<ResolvedProfile | undefined> {
  const id = getFlag(args, `profile-${slot}`);
  if (id) {
    return { id, ephemeral: false };
  }
  const seed = getFlag(args, `seed-${slot}`);
  if (seed) {
    const createdId = await createProfileFromSeed(
      serviceUrl,
      seed,
      `fp-regression-${slot}`,
    );
    console.log(`created ephemeral profile ${slot}: ${createdId} (seed=${seed})`);
    return { id: createdId, seed, ephemeral: true };
  }
  if (required) {
    throw new Error(
      `profile ${slot} required: pass --profile-${slot} <id> or --seed-${slot} <seed>`,
    );
  }
  return undefined;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const serviceUrl = getFlag(args, "service-url") ?? DEFAULT_SERVICE_URL;
  const suite = (getFlag(args, "suite") ?? "canvas-audio-webrtc") as Suite;
  const timeoutMs = Number.parseInt(getFlag(args, "timeout-ms") ?? "60000", 10);
  const runs = Math.max(2, Number.parseInt(getFlag(args, "runs") ?? "2", 10));
  const headless = !hasFlag(args, "headful");
  const keepCreated = hasFlag(args, "keep-created");
  const stockChromium =
    getFlag(args, "stock-chromium") ?? process.env.INTENT_BASE_CHROMIUM_PATH;

  const outDir =
    getFlag(args, "output") ??
    path.join(artifactsDir(import.meta.url), "regression", timestamp());
  mkdirSync(outDir, { recursive: true });

  const created: ResolvedProfile[] = [];
  try {
    const profileA = (await resolveProfile(args, "a", serviceUrl, true))!;
    const profileB = await resolveProfile(args, "b", serviceUrl, false);
    if (profileA.ephemeral) created.push(profileA);
    if (profileB?.ephemeral) created.push(profileB);
    if (profileB && profileB.id === profileA.id) {
      throw new Error("profile A and B must be different profiles");
    }

    const common = {
      serviceUrl,
      suite,
      timeoutMs,
      screenshot: true,
      keepOpen: false,
      urls: [] as string[],
      presets: [] as string[],
    };

    // 1. Stock baseline (no persona).
    console.log(
      `[stock] baseline ->`,
      stockChromium ? `${stockChromium} (patched, no persona)` : "bundled chromium",
    );
    const { report: stockReport } = await runDetection(
      { profileId: "stock", outputDir: path.join(outDir, "stock"), ...common },
      { launch: stockLauncher(headless, stockChromium) },
    );
    const stock = sampleOf(stockReport);

    // 2. Profile A across `runs` cold relaunches (restart stability).
    const aRuns: HashSample[] = [];
    for (let i = 1; i <= runs; i += 1) {
      console.log(`[A ${i}/${runs}] cold-launch ->`, path.join(outDir, "a", `run-${i}`));
      const { report } = await runDetection({
        profileId: profileA.id,
        outputDir: path.join(outDir, "a", `run-${i}`),
        ...common,
      });
      aRuns.push(sampleOf(report));
    }
    const a = aRuns[0];

    // 3. Profile B (single run) for cross-seed variance, when provided.
    let b: HashSample | undefined;
    if (profileB) {
      console.log(`[B] cold-launch ->`, path.join(outDir, "b"));
      const { report } = await runDetection({
        profileId: profileB.id,
        outputDir: path.join(outDir, "b"),
        ...common,
      });
      b = sampleOf(report);
    }

    // ---- Gates ------------------------------------------------------------
    const seedDerivedPresent = !!a.canvasHash && !!a.audioHash;

    const restartStable =
      aRuns.every((s) => s.canvasHash === a.canvasHash) &&
      aRuns.every((s) => s.audioHash === a.audioHash);

    const canvasNotStock =
      !!a.canvasHash && !!stock.canvasHash && a.canvasHash !== stock.canvasHash;
    const audioNotStock =
      !!a.audioHash && !!stock.audioHash && a.audioHash !== stock.audioHash;
    const notStock = canvasNotStock && audioNotStock;

    // Cross-seed is only asserted when a second profile is supplied.
    const crossSeedCanvas = b ? !!a.canvasHash && a.canvasHash !== b.canvasHash : undefined;
    const crossSeedAudio = b ? !!a.audioHash && a.audioHash !== b.audioHash : undefined;
    const crossSeedVaries = b ? !!crossSeedCanvas && !!crossSeedAudio : undefined;

    const noWebrtcLeak = a.webrtcLocalIpLeak !== true;

    const gates = {
      seedDerivedPresent,
      restartStable,
      canvasNotStock,
      audioNotStock,
      notStock,
      crossSeedCanvas,
      crossSeedAudio,
      crossSeedVaries,
      noWebrtcLeak,
    };

    const passed =
      seedDerivedPresent &&
      restartStable &&
      notStock &&
      noWebrtcLeak &&
      (crossSeedVaries === undefined || crossSeedVaries === true);

    const result = {
      suite,
      runs,
      serviceUrl,
      stockChromium: stockChromium ?? null,
      crossSeedChecked: !!b,
      profileA: { id: profileA.id, seed: profileA.seed ?? null },
      profileB: profileB ? { id: profileB.id, seed: profileB.seed ?? null } : null,
      stock,
      a,
      aRuns,
      b: b ?? null,
      gates,
      passed,
      checkedAt: new Date().toISOString(),
    };

    const outPath = path.join(outDir, "result.json");
    writeFileSync(outPath, JSON.stringify(result, null, 2), "utf8");
    console.log("wrote", outPath);
    console.log(JSON.stringify(result, null, 2));

    if (!result.crossSeedChecked) {
      console.warn(
        "NOTE: cross-seed variance gate SKIPPED (no second profile/seed). " +
          "Pass --profile-b/--seed-b for the strongest F-002 guard.",
      );
    }

    if (!passed) {
      process.exitCode = 2;
    }
  } finally {
    if (!keepCreated) {
      for (const p of created) {
        console.log(`cleanup: deleting ephemeral profile ${p.id}`);
        await deleteProfile(serviceUrl, p.id);
      }
    } else if (created.length > 0) {
      console.log("kept ephemeral profiles:", created.map((p) => p.id).join(", "));
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
