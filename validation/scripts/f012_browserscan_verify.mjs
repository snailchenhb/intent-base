/**
 * BrowserScan Language section probe for F-012.
 */
import { chromium } from "playwright";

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

function extractField(text, label) {
  const re = new RegExp(`${label}\\s*([\\w\\-.,;:\\/\\s\\(\\)]+)`, "i");
  const m = text.match(re);
  return m ? m[1].trim().split("\n")[0].trim() : null;
}

async function main() {
  let launched = false;
  try {
    const launch = await api(`/api/v1/profiles/${PROFILE_ID}/launch`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    });
    launched = true;

    const browser = await chromium.connectOverCDP(launch.cdpEndpoint);
    const context = browser.contexts()[0] ?? (await browser.newContext());
    const page = context.pages()[0] ?? (await context.newPage());

    await page.goto("https://www.browserscan.net/", {
      waitUntil: "load",
      timeout: 120000,
    });

    await page.waitForFunction(() => {
      const text = document.body?.innerText ?? "";
      return (
        /Languages/i.test(text) &&
        /Accept-Language/i.test(text) &&
        !/\bLanguages\b[^\n]*\n\s*\./.test(text)
      );
    }, { timeout: 120000 });

    const bodyText = await page.evaluate(() => document.body.innerText);
    const languages = extractField(bodyText, "Languages");
    const acceptLanguage = extractField(bodyText, "Accept-Language header");
    const intlApi = extractField(bodyText, "Internationalization API");
    const languageMismatch = /Language mismatch/i.test(bodyText);

    const report = {
      profileId: PROFILE_ID,
      browserscan: { languages, acceptLanguage, intlApi, languageMismatch },
      pass:
        languages === "en-GB, en" &&
        acceptLanguage === "en-GB,en;q=0.9" &&
        intlApi === "en-GB" &&
        !languageMismatch,
      checkedAt: new Date().toISOString(),
    };

    console.log(JSON.stringify(report, null, 2));
    process.exitCode = report.pass ? 0 : 2;
  } finally {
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
