/**
 * F-014 WebGL / GPU identity verification.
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
  if (!res.ok) {
    throw new Error(`${init?.method ?? "GET"} ${path} -> ${res.status}: ${body}`);
  }
  return body ? JSON.parse(body) : null;
}

function startStaticServer(pagesDir) {
  return new Promise((resolve) => {
    const server = createServer((req, res) => {
      const name = (req.url ?? "/").replace(/^\//, "") || "webgl-deep-probe.html";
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

function unmaskedMatch(scope, persona) {
  if (!scope || scope.error) return false;
  return (
    scope.unmaskedVendor === persona.webglVendor &&
    scope.unmaskedRenderer === persona.webglRenderer
  );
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

  try {
    await api(`/api/v1/profiles/${PROFILE_ID}/stop`, { method: "POST" });
  } catch {}
  await new Promise((resolve) => setTimeout(resolve, 500));

  const { server, baseUrl } = await startStaticServer(pagesDir);

  let browser;
  try {
    const launch = await api(`/api/v1/profiles/${PROFILE_ID}/launch`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    });
    browser = await chromium.connectOverCDP(launch.cdpEndpoint, {
      viewport: null,
      noDefaults: true,
      timeout: 120000,
    });
    const context = browser.contexts()[0] ?? (await browser.newContext());
    const page = context.pages()[0] ?? (await context.newPage());

    await page.goto(`${baseUrl}/webgl-deep-probe.html`, {
      waitUntil: "load",
      timeout: 60000,
    });
    const probe = await page.evaluate(() => window.__intentBaseCollect());

    const results = [
      {
        name: "derived.noJsException",
        ok: probe.derived?.noJsException === true,
        actual: probe.derived?.noJsException,
        expected: true,
      },
      {
        name: "derived.mainHasUnmasked",
        ok: probe.derived?.mainHasUnmasked === true,
        actual: probe.derived?.mainHasUnmasked,
        expected: true,
      },
      {
        name: "main webgl1 persona unmasked vendor",
        ok: unmaskedMatch(probe.mainWebgl1, persona),
        actual: probe.mainWebgl1?.unmaskedVendor,
        expected: persona.webglVendor,
      },
      {
        name: "main webgl1 persona unmasked renderer",
        ok: probe.mainWebgl1?.unmaskedRenderer === persona.webglRenderer,
        actual: probe.mainWebgl1?.unmaskedRenderer,
        expected: persona.webglRenderer,
      },
      {
        name: "derived.webgl1Webgl2UnmaskedMatch",
        ok:
          probe.derived?.webgl1Webgl2UnmaskedMatch === true ||
          probe.derived?.webgl1Webgl2UnmaskedMatch === null,
        actual: probe.derived?.webgl1Webgl2UnmaskedMatch,
        expected: "true or null (webgl2 unavailable)",
      },
      {
        name: "derived.mainWorkerUnmaskedMatch",
        ok: probe.derived?.mainWorkerUnmaskedMatch === true,
        actual: probe.derived?.mainWorkerUnmaskedMatch,
        expected: true,
      },
    ];

    const report = {
      profileId: PROFILE_ID,
      personaWebglVendor: persona.webglVendor,
      personaWebglRenderer: persona.webglRenderer,
      probe,
      results,
      pass: results.every((r) => r.ok),
      checkedAt: new Date().toISOString(),
    };

    console.log(JSON.stringify(report, null, 2));
    process.exitCode = report.pass ? 0 : 2;
  } finally {
    server.close();
    if (browser) {
      try {
        await browser.close();
      } catch {}
    }
    try {
      await api(`/api/v1/profiles/${PROFILE_ID}/stop`, { method: "POST" });
    } catch {}
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
