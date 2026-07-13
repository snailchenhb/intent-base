/**
 * F-009 PR2 audit: capture canvas tampering probe baseline for persona profile.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const __dirname = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = join(__dirname, "../..");
const PROFILE_ID =
  process.env.INTENT_BASE_PROFILE_ID ??
  process.argv.find((a, i) => process.argv[i - 1] === "--profile") ??
  "profile_4cd650c103ec46dd90debdb0866fb867";
const OUTPUT =
  process.argv.find((a, i) => process.argv[i - 1] === "--output") ??
  join(REPO_ROOT, "validation/artifacts/f009-pr2-audit");
const outDir = OUTPUT.startsWith("/") || /^[A-Za-z]:/.test(OUTPUT)
  ? OUTPUT
  : join(REPO_ROOT, OUTPUT);

mkdirSync(outDir, { recursive: true });

const verify = spawnSync(
  process.execPath,
  [join(__dirname, "verify_canvas_tampering.mjs")],
  {
    env: {
      ...process.env,
      INTENT_BASE_PROFILE_ID: PROFILE_ID,
    },
    encoding: "utf8",
  },
);

writeFileSync(
  join(outDir, "persona-current.json"),
  verify.stdout || verify.stderr || "{}",
);

const pass = verify.status === 0;
const summary = {
  profileId: PROFILE_ID,
  verifyExitCode: verify.status ?? 1,
  pass,
  outputPath: join(outDir, "persona-current.json"),
  checkedAt: new Date().toISOString(),
};
writeFileSync(join(outDir, "summary.json"), `${JSON.stringify(summary, null, 2)}\n`);
console.log(JSON.stringify(summary, null, 2));
process.exit(pass ? 0 : 2);
