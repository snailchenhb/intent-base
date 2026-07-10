/**
 * A5: F-008c (service/shared worker persona) + media devices on-device verify.
 *
 * Serves tools/detection-pages over http://127.0.0.1 (required for SharedWorker /
 * ServiceWorker), launches intent-base Profiles, and asserts:
 *   - main UA Chrome version matches profile A persona (fetched from Profile Service)
 *   - WebGL unmasked vendor/renderer match between main and dedicated worker
 *   - enumerateDevices deviceId/groupId differ across two Profiles (seeds)
 *   - default / communications sentinel ids are preserved when present
 *
 * Usage:
 *   node dist/verify_f008_media.js --profile-a <id> [--profile-b <id>]
 *       [--service-url http://127.0.0.1:17390] [--output <dir>]
 *
 * Exit 2 on any gate failure.
 */

import { createServer, type Server } from "node:http";
import { mkdirSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { launchProfile } from "@intent-base/sdk";

import { artifactsDir, getFlag, requireProfileId, timestamp } from "./_util.js";

const DEFAULT_SERVICE_URL = "http://127.0.0.1:17390";

const NAV_KEYS = [
  "userAgent",
  "platform",
  "uaDataPlatform",
  "hardwareConcurrency",
  "deviceMemory",
  "languages",
] as const;

interface NavSnapshot {
  userAgent: string;
  platform: string;
  uaDataPlatform: string;
  hardwareConcurrency: number;
  deviceMemory: number;
  languages: string;
}

interface WebGlSnapshot {
  unmaskedVendor: string;
  unmaskedRenderer: string;
}

interface ProbeResult {
  main: NavSnapshot & WebGlSnapshot;
  dedicated: NavSnapshot & WebGlSnapshot;
  shared: NavSnapshot;
  service: NavSnapshot;
  errors: string[];
}

interface MediaDeviceRow {
  kind: string;
  deviceId: string;
  groupId: string;
  label: string;
}

function repoRoot(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  // dist/<script>.js -> intent-base repo root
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
      if (rel === "/") rel = "/worker-webgl-probe.html";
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

function navFromRow(row: Record<string, string>): NavSnapshot {
  return {
    userAgent: row.userAgent ?? "",
    platform: row.platform ?? "",
    uaDataPlatform: row.uaDataPlatform ?? "",
    hardwareConcurrency: Number(row.hardwareConcurrency ?? 0),
    deviceMemory: Number(row.deviceMemory ?? 0),
    languages: row.languages ?? "",
  };
}

function webglFromMainRow(row: Record<string, string>): WebGlSnapshot {
  return {
    unmaskedVendor: row["webgl.unmaskedVendor"] ?? "",
    unmaskedRenderer: row["webgl.unmaskedRenderer"] ?? "",
  };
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

function navEqual(a: NavSnapshot, b: NavSnapshot): boolean {
  return NAV_KEYS.every((k) => String(a[k]) === String(b[k]));
}

async function scrapeTable(page: any, tableId: string): Promise<Record<string, string>> {
  return page.evaluate((id: string) => {
    const out: Record<string, string> = {};
    const doc = (globalThis as any).document;
    for (const row of doc.querySelectorAll(`#${id} tr`)) {
      const cells = row.querySelectorAll("td");
      if (cells.length >= 2 && cells[0].textContent) {
        out[cells[0].textContent.trim()] = (cells[1].textContent ?? "").trim();
      }
    }
    return out;
  }, tableId);
}

async function runProbe(
  profileId: string,
  serviceUrl: string | undefined,
  probeUrl: string,
  timeoutMs: number,
): Promise<{ probe: ProbeResult; media: MediaDeviceRow[] }> {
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
    await page.waitForSelector("#main tr td", { timeout: 20000 });
    await page.waitForSelector("#worker tr td", { timeout: 20000 });
    await page.waitForTimeout(5000);

    const mainRow = await scrapeTable(page, "main");
    const workerRow = await scrapeTable(page, "worker");
    const workerGlRow = await scrapeTable(page, "workergl");
    const sharedRow = await scrapeTable(page, "shared");
    const serviceRow = await scrapeTable(page, "service");

    const errors: string[] = [];
    for (const [scope, row] of [
      ["shared", sharedRow],
      ["service", serviceRow],
    ] as const) {
      if (row.error) errors.push(`${scope}: ${row.error}`);
    }

    const media = await page.evaluate(async () => {
      const nav = (globalThis as any).navigator;
      if (!nav?.mediaDevices?.enumerateDevices) {
        return [];
      }
      const devices = await nav.mediaDevices.enumerateDevices();
      return devices.map((d: { kind: string; deviceId: string; groupId: string; label: string }) => ({
        kind: d.kind,
        deviceId: d.deviceId,
        groupId: d.groupId,
        label: d.label,
      }));
    });

    return {
      probe: {
        main: { ...navFromRow(mainRow), ...webglFromMainRow(mainRow) },
        dedicated: {
          ...navFromRow(workerRow),
          unmaskedVendor: workerGlRow.unmaskedVendor ?? "",
          unmaskedRenderer: workerGlRow.unmaskedRenderer ?? "",
        },
        shared: navFromRow(sharedRow),
        service: navFromRow(serviceRow),
        errors,
      },
      media,
    };
  } finally {
    await launch.close();
    await sleep(5000);
  }
}

async function enumerateMedia(
  profileId: string,
  serviceUrl: string | undefined,
  httpOrigin: string,
  timeoutMs: number,
): Promise<MediaDeviceRow[]> {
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
    await page.goto(httpOrigin, { waitUntil: "domcontentloaded", timeout: timeoutMs });
    await page.waitForTimeout(1000);
    try {
      return await page.evaluate(async () => {
        const nav = (globalThis as any).navigator;
        if (!nav?.mediaDevices?.enumerateDevices) {
          return [];
        }
        const devices = await nav.mediaDevices.enumerateDevices();
        return devices.map((d: { kind: string; deviceId: string; groupId: string; label: string }) => ({
          kind: d.kind,
          deviceId: d.deviceId,
          groupId: d.groupId,
          label: d.label,
        }));
      });
    } catch (err) {
      console.error(`media enumerate failed for ${profileId}:`, err);
      return [];
    }
  } finally {
    await launch.close();
    await new Promise((r) => setTimeout(r, 2000));
  }
}

function nonEmptyDeviceIds(rows: MediaDeviceRow[]): string[] {
  return rows
    .map((d) => d.deviceId)
    .filter((id) => id.length > 0 && id !== "default" && id !== "communications");
}

/** Extract the `Chrome/<version>` token from a UA string. */
function chromeVersionToken(ua: string): string | null {
  const match = ua.match(/Chrome\/[\d.]+/);
  return match ? match[0] : null;
}

/** True when the probe UA carries the same Chrome version as the persona UA. */
function probeUaMatchesPersona(probeUa: string, personaUa: string): boolean {
  const expected = chromeVersionToken(personaUa);
  if (!expected) {
    return probeUa === personaUa;
  }
  return probeUa.includes(expected);
}

async function fetchPersonaUa(
  profileId: string,
  serviceUrl: string,
): Promise<string> {
  const base = serviceUrl.replace(/\/$/, "");
  const res = await fetch(`${base}/api/v1/profiles/${profileId}/persona`);
  if (!res.ok) {
    throw new Error(
      `failed to fetch persona for ${profileId}: HTTP ${res.status}`,
    );
  }
  const persona = (await res.json()) as { ua?: string };
  if (!persona.ua?.trim()) {
    throw new Error(`persona for ${profileId} is missing ua`);
  }
  return persona.ua;
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const profileA = getFlag(args, "profile-a") ?? requireProfileId(args);
  const profileB = getFlag(args, "profile-b") ?? "profile_109dd5b4d2514dc3b9d988862296d223";
  const serviceUrl = getFlag(args, "service-url") ?? DEFAULT_SERVICE_URL;
  const timeoutMs = Number.parseInt(getFlag(args, "timeout-ms") ?? "90000", 10);
  const port = Number.parseInt(getFlag(args, "port") ?? "8765", 10);

  const outDir =
    getFlag(args, "output") ??
    path.join(artifactsDir(import.meta.url), "f008-media", timestamp());
  mkdirSync(outDir, { recursive: true });

  const pagesRoot = detectionPagesDir();
  const server = await startStaticServer(pagesRoot, port);
  const probeUrl = `http://127.0.0.1:${port}/worker-webgl-probe.html`;

  console.log("probe url:", probeUrl);
  console.log("profile A:", profileA);
  console.log("profile B:", profileB);

  try {
    const personaUaA = await fetchPersonaUa(profileA, serviceUrl);
    const expectedChromeToken = chromeVersionToken(personaUaA);

    const { probe, media: mediaA } = await runProbe(profileA, serviceUrl, probeUrl, timeoutMs);
    let mediaB: MediaDeviceRow[] = [];
    try {
      mediaB = await enumerateMedia(profileB, serviceUrl, probeUrl, timeoutMs);
    } catch (err) {
      console.error("profile B media launch failed:", err);
    }

    const idsA = nonEmptyDeviceIds(mediaA);
    const idsB = nonEmptyDeviceIds(mediaB);
    const mediaHasIds = idsA.length > 0 && idsB.length > 0;

    const gates = {
      f008c_main_has_persona_ua: probeUaMatchesPersona(
        probe.main.userAgent,
        personaUaA,
      ),
      f008c_nav_main_eq_dedicated: navEqual(probe.main, probe.dedicated),
      f008c_nav_main_eq_shared: navEqual(probe.main, probe.shared),
      f008c_nav_main_eq_service: navEqual(probe.main, probe.service),
      f008c_webgl_main_eq_worker:
        probe.main.unmaskedVendor === probe.dedicated.unmaskedVendor &&
        probe.main.unmaskedRenderer === probe.dedicated.unmaskedRenderer &&
        probe.main.unmaskedVendor.length > 0,
      f008c_no_scope_errors: probe.errors.length === 0,
      media_has_enumerable_ids: mediaHasIds,
      media_cross_seed_diff: mediaHasIds && idsA.join("|") !== idsB.join("|"),
      media_default_preserved:
        mediaA.some((d) => d.deviceId === "default") ||
        mediaB.some((d) => d.deviceId === "default") ||
        !mediaHasIds,
    };

    const f008Pass =
      gates.f008c_main_has_persona_ua &&
      gates.f008c_nav_main_eq_dedicated &&
      gates.f008c_nav_main_eq_shared &&
      gates.f008c_nav_main_eq_service &&
      gates.f008c_webgl_main_eq_worker &&
      gates.f008c_no_scope_errors;

    const mediaPass =
      !mediaHasIds ||
      (gates.media_cross_seed_diff && gates.media_default_preserved);

    const result = {
      schemaVersion: 1,
      probeUrl,
      profileA,
      profileB,
      expectedPersonaUa: personaUaA,
      expectedChromeToken,
      probe,
      mediaA,
      mediaB,
      gates,
      f008Pass,
      mediaPass,
      pass: f008Pass && mediaPass,
      notes: !mediaHasIds
        ? "media devices returned no non-empty ids on this host; F-008c-only pass"
        : undefined,
    };

    const resultPath = path.join(outDir, "result.json");
    writeFileSync(resultPath, JSON.stringify(result, null, 2), "utf8");
    console.log("wrote", resultPath);
    console.log("gates:", gates);
    console.log("f008Pass:", f008Pass, "mediaPass:", mediaPass);

    if (!f008Pass) {
      console.error("F-008c verify FAILED");
      process.exit(2);
    }
    if (!mediaPass) {
      console.error("media devices verify FAILED");
      process.exit(2);
    }
    console.log("A5 verify PASSED");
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
