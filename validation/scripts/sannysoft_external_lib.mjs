/**
 * bot.sannysoft.com archived HTML parser.
 */

export function parseSannysoftExternal(html) {
  if (!html) {
    return { failedResultCells: 0, webdriverFailed: null };
  }
  const failedResultCells = (html.match(/class="result failed"/g) ?? []).length;
  const failedCells = (html.match(/\bclass="[^"]*\bfailed\b[^"]*"/g) ?? []).length;
  const webdriverFailed = /id="webdriver-result"[^>]*class="[^"]*\bfailed\b/i.test(
    html,
  );
  return { failedResultCells, failedCells, webdriverFailed };
}

export function buildSannysoftExternalGates(parsed) {
  return [
    {
      name: "noFailedResultCells",
      ok: (parsed.failedResultCells ?? 0) === 0,
      actual: parsed.failedResultCells ?? 0,
      expected: 0,
    },
    {
      name: "webdriverPassed",
      ok: parsed.webdriverFailed !== true,
      actual: parsed.webdriverFailed ?? null,
      expected: false,
    },
  ];
}
