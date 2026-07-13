/**
 * F-011 Client Hints / version chain verification.
 */
import { chromium } from "playwright";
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
  if (!res.ok) throw new Error(`${init?.method ?? "GET"} ${path} -> ${res.status}: ${body}`);
  return body ? JSON.parse(body) : null;
}

function startStaticServer(pagesDir) {
  return new Promise((resolve) => {
    const server = createServer((req, res) => {
      const name = (req.url ?? "/").replace(/^\//, "") || "client-hints-probe.html";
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
    server.listen(0, "127.0.0.1", () => {
      const port = server.address().port;
      resolve({ server, baseUrl: `http://127.0.0.1:${port}` });
    });
  });
}

function secChUaMajor(value) {
  if (!value) return null;
  const m = value.match(/(?:Chromium|Chrome)";v="(\d+)/);
  return m ? Number.parseInt(m[1], 10) : null;
}

function resolvePersonaUaFullVersion(persona) {
  const uam = persona.uaMetadata ?? {};
  if (uam.uaFullVersion) return uam.uaFullVersion;
  const chrome = (uam.fullVersionList ?? []).find(
    (b) => b.brand === "Google Chrome",
  );
  return chrome?.version ?? null;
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
  const { server, baseUrl } = await startStaticServer(pagesDir);

  let launched = false;
  try {
    const launch = await api(`/api/v1/profiles/${PROFILE_ID}/launch`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    });
    launched = true;

    const browser = await chromium.connectOverCDP(launch.cdpEndpoint);
    const page =
      browser.contexts()[0]?.pages()[0] ??
      (await browser.contexts()[0].newPage());

    await page.goto(`${baseUrl}/client-hints-probe.html`, {
      waitUntil: "load",
      timeout: 60000,
    });
    const hints = await page.evaluate(() => window.__intentBaseCollect());

    await page.goto("https://httpbin.org/headers", {
      waitUntil: "load",
      timeout: 60000,
    });
    const headersJson = await page.evaluate(() => {
      const pre = document.querySelector("pre");
      return pre ? JSON.parse(pre.textContent) : null;
    });
    const secChUa = headersJson?.headers?.["Sec-Ch-Ua"] ?? null;
    const httpMajor = secChUaMajor(secChUa);

    const expectedMajor = hints.derived?.uaChromeMajor;
    const personaUaFullVersion = resolvePersonaUaFullVersion(persona);
    const results = [
      {
        name: "derived.uaHintsMajorMatch",
        ok: hints.derived?.uaHintsMajorMatch === true,
        actual: hints.derived?.uaHintsMajorMatch,
        expected: true,
      },
      {
        name: "derived.uaFullVersionMatchesList",
        ok: hints.derived?.uaFullVersionMatchesList === true,
        actual: hints.derived?.uaFullVersionMatchesList,
        expected: true,
      },
      {
        name: "HTTP Sec-CH-UA major",
        ok: httpMajor !== null && httpMajor === expectedMajor,
        actual: { secChUa, httpMajor },
        expected: expectedMajor,
      },
      {
        name: "persona uaFullVersion present",
        ok: Boolean(personaUaFullVersion),
        actual: personaUaFullVersion,
        expected: "non-empty",
      },
    ];

    const report = {
      profileId: PROFILE_ID,
      personaUa: persona.ua,
      personaUaFullVersion,
      hints,
      httpHeaders: headersJson?.headers ?? null,
      results,
      pass: results.every((r) => r.ok),
      checkedAt: new Date().toISOString(),
    };

    console.log(JSON.stringify(report, null, 2));
    process.exitCode = report.pass ? 0 : 2;
  } finally {
    server.close();
    if (launched) {
      try {
        await api(`/api/v1/profiles/${PROFILE_ID}/stop`, { method: "POST" });
      } catch {}
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
