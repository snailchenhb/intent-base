/**
 * P0 hard-metric: WebRTC does not leak a real local/private IP.
 *
 * Beyond the boolean the detection page already reports, this records every ICE
 * candidate string and classifies the address tokens so the evidence shows
 * *why* the run passed or failed:
 *   - private/loopback/link-local literals (RFC1918 / 127.x / 169.254 / fc00::/7
 *     / fe80::) => a real leak.
 *   - `<uuid>.local` mDNS hostnames => Chrome's privacy-preserving masking, NOT
 *     a leak.
 *   - anything else (routable public IP from the proxy/egress) => not a local
 *     leak.
 *
 * Usage:
 *   node dist/verify_webrtc.js --profile <id>
 *       [--service-url <url>] [--timeout-ms 60000] [--output <dir>]
 */

import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { runDetection } from "@intent-base/detection-runner";
import type { DetectionReport } from "@intent-base/detection-runner/report";

import { artifactsDir, getFlag, requireProfileId, timestamp } from "./_util.js";

/** Mirror of the detection page's isPrivateIp (RFC1918 / loopback / link-local). */
function isPrivateIp(token: string): boolean {
  const v4 = token.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/);
  if (v4) {
    const o = v4.slice(1).map(Number);
    if (o.some((n) => n > 255)) return false;
    if (o[0] === 10 || o[0] === 127) return true;
    if (o[0] === 172 && o[1] >= 16 && o[1] <= 31) return true;
    if (o[0] === 192 && o[1] === 168) return true;
    if (o[0] === 169 && o[1] === 254) return true;
    return false;
  }
  if (token.includes(":")) {
    const t = token.toLowerCase();
    if (t === "::1") return true;
    if (/^fe[89ab]/.test(t)) return true;
    if (/^f[cd]/.test(t)) return true;
  }
  return false;
}

const IPV4 = /^\d{1,3}(\.\d{1,3}){3}$/;

interface CandidateAudit {
  raw: string;
  addressTokens: string[];
  privateIps: string[];
  publicIps: string[];
  mdnsMasked: boolean;
  leaksPrivateIp: boolean;
}

function auditCandidate(raw: string): CandidateAudit {
  const tokens = raw.split(/\s+/);
  const privateIps: string[] = [];
  const publicIps: string[] = [];
  let mdnsMasked = false;
  const addressTokens: string[] = [];

  for (const token of tokens) {
    if (/\.local$/i.test(token)) {
      mdnsMasked = true;
      addressTokens.push(token);
      continue;
    }
    const looksLikeIp = IPV4.test(token) || token.includes(":");
    if (!looksLikeIp) continue;
    addressTokens.push(token);
    if (isPrivateIp(token)) privateIps.push(token);
    else if (IPV4.test(token) || /^[0-9a-f:]+$/i.test(token)) publicIps.push(token);
  }

  return {
    raw,
    addressTokens,
    privateIps,
    publicIps,
    mdnsMasked,
    leaksPrivateIp: privateIps.length > 0,
  };
}

function webrtcCandidates(report: DetectionReport): string[] {
  for (const target of report.targets) {
    const data =
      target.data && typeof target.data === "object"
        ? (target.data as Record<string, unknown>)
        : undefined;
    const webrtc =
      data?.webrtc && typeof data.webrtc === "object"
        ? (data.webrtc as Record<string, unknown>)
        : undefined;
    if (webrtc && Array.isArray(webrtc.candidates)) {
      return (webrtc.candidates as unknown[]).map((c) => String(c));
    }
  }
  return [];
}

async function main(): Promise<void> {
  const args = process.argv.slice(2);
  const profileId = requireProfileId(args);
  const serviceUrl = getFlag(args, "service-url");
  const timeoutMs = Number.parseInt(getFlag(args, "timeout-ms") ?? "60000", 10);

  const outDir =
    getFlag(args, "output") ??
    path.join(artifactsDir(import.meta.url), "webrtc", timestamp());
  mkdirSync(outDir, { recursive: true });

  console.log("running canvas-audio-webrtc detection ->", outDir);
  const { report } = await runDetection({
    profileId,
    serviceUrl,
    outputDir: path.join(outDir, "detection"),
    suite: "canvas-audio-webrtc",
    timeoutMs,
    screenshot: true,
    keepOpen: false,
    urls: [],
    presets: [],
  });

  const candidates = webrtcCandidates(report).map(auditCandidate);
  const localIpLeak = candidates.some((c) => c.leaksPrivateIp);

  const result = {
    profileId,
    candidateCount: candidates.length,
    candidates,
    summaryLeakFlag: report.summary.webrtcLocalIpLeak ?? null,
    localIpLeak,
    // No candidates at all is the strongest non-leak state (WebRTC surfaced no
    // host addresses); mDNS-masked candidates are also acceptable.
    pass: !localIpLeak,
    checkedAt: new Date().toISOString(),
  };

  const outPath = path.join(outDir, "result.json");
  writeFileSync(outPath, JSON.stringify(result, null, 2), "utf8");
  console.log("wrote", outPath);
  console.log(JSON.stringify(result, null, 2));

  if (!result.pass) {
    process.exitCode = 2;
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
