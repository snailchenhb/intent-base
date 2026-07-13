/**
 * F-012 Language mismatch verification (one-shot).
 * Launch profile via Profile Service REST, probe locale + Accept-Language + ICU + speech.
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
const EXPECT = {
  languages: ["en-GB", "en"],
  language: "en-GB",
  acceptLanguage: "en-GB,en;q=0.9",
  intlLocale: "en-GB",
  displayNamesEnUs: "American English",
  dateTimeFormatSampleIncludes: "British Summer Time",
  numberFormatSample: "21 million",
  speechDefaultVoicePrimaryLang: "en",
};

function primaryLang(tag) {
  const normalized = String(tag || "").replace(/_/g, "-");
  const dash = normalized.indexOf("-");
  return (dash === -1 ? normalized : normalized.slice(0, dash)).toLowerCase();
}

async function api(path, init) {
  const res = await fetch(`${SERVICE_URL}${path}`, init);
  const body = await res.text();
  if (!res.ok) throw new Error(`${init?.method ?? "GET"} ${path} -> ${res.status}: ${body}`);
  return body ? JSON.parse(body) : null;
}

function startStaticServer(pagesDir) {
  return new Promise((resolve) => {
    const server = createServer((req, res) => {
      const name = (req.url ?? "/").replace(/^\//, "") || "locale-probe.html";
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

function check(name, actual, expected) {
  const ok =
    Array.isArray(expected)
      ? JSON.stringify(actual) === JSON.stringify(expected)
      : actual === expected;
  return { name, expected, actual, ok };
}

function checkIncludes(name, haystack, needle) {
  const ok = typeof haystack === "string" && haystack.includes(needle);
  return { name, expected: `includes ${JSON.stringify(needle)}`, actual: haystack, ok };
}

function checkIntlLocales(name, intl, expectedLocale) {
  const constructors = [
    "collator",
    "dateTimeFormat",
    "displayNames",
    "listFormat",
    "numberFormat",
    "pluralRules",
    "relativeTimeFormat",
  ];
  const actual = constructors.map((key) => intl?.[key]?.locale ?? null);
  const expected = constructors.map(() => expectedLocale);
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  return { name, expected, actual, ok };
}

async function main() {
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
    console.log("launched", { pid: launch.pid, cdp: launch.cdpEndpoint });

    const browser = await chromium.connectOverCDP(launch.cdpEndpoint);
    const context = browser.contexts()[0] ?? (await browser.newContext());
    const page = context.pages()[0] ?? (await context.newPage());

    await page.goto(`${baseUrl}/locale-probe.html`, { waitUntil: "load", timeout: 60000 });
    const locale = await page.evaluate(async () => {
      if (typeof window.__intentBaseCollectAsync === "function") {
        return window.__intentBaseCollectAsync();
      }
      return window.__intentBaseCollect();
    });

    await page.goto("https://httpbin.org/headers", {
      waitUntil: "load",
      timeout: 60000,
    });
    const headersJson = await page.evaluate(() => {
      const pre = document.querySelector("pre");
      return pre ? JSON.parse(pre.textContent) : null;
    });
    const acceptLanguage = headersJson?.headers?.["Accept-Language"] ?? null;

    const speech = locale.speech ?? {};
    const intlPrimary = primaryLang(locale.intl?.dateTimeFormat?.locale);

    const results = [
      check("navigator.languages", locale.navigator.languages, EXPECT.languages),
      check("navigator.language", locale.navigator.language, EXPECT.language),
      checkIntlLocales("Intl.*.resolvedOptions().locale", locale.intl, EXPECT.intlLocale),
      check(
        "Intl.DisplayNames(en-US)",
        locale.intl?.displayNames?.sampleEnUs,
        EXPECT.displayNamesEnUs,
      ),
      checkIncludes(
        "Intl.DateTimeFormat sample",
        locale.intl?.dateTimeFormat?.sample,
        EXPECT.dateTimeFormatSampleIncludes,
      ),
      check(
        "Intl.NumberFormat sample",
        locale.intl?.numberFormat?.sample,
        EXPECT.numberFormatSample,
      ),
      check("Accept-Language (HTTP)", acceptLanguage, EXPECT.acceptLanguage),
      check("speech.localVoiceCount > 0", speech.localVoiceCount > 0, true),
      check("speech.defaultLocalVoiceCount", speech.defaultLocalVoiceCount, 1),
      check(
        "speech.defaultVoicePrimaryLang",
        speech.defaultVoicePrimaryLang,
        EXPECT.speechDefaultVoicePrimaryLang,
      ),
      check(
        "speech.voiceLangMatchesIntl",
        speech.voiceLangMatchesIntl,
        true,
      ),
      check("speech.intlPrimaryLang", intlPrimary, EXPECT.speechDefaultVoicePrimaryLang),
    ];

    const report = {
      profileId: PROFILE_ID,
      personaExpect: EXPECT,
      locale,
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
      } catch (e) {
        console.error("stop failed:", e.message);
      }
    }
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
