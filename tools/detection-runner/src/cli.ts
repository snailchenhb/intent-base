/** Argument parsing and command dispatch for `intent-detect`. */

import { CliError } from "./errors.js";
import { PRESET_NAMES } from "./presets/registry.js";
import { runDetection, type RunOptions } from "./runner.js";
import { targetCollectionFailed } from "./collect.js";
import type { Suite } from "./pages.js";

const DEFAULT_SERVICE_URL = "http://127.0.0.1:17390";
const DEFAULT_TIMEOUT_MS = 60000;
const VALID_SUITES: Suite[] = [
  "basic",
  "canvas-audio-webrtc",
  "canvas-tampering",
  "worker-webgl",
  "fonts",
  "hardware-deep",
  "screen-media",
  "client-hints",
  "locale",
  "webgl-deep",
  "fingerprintjs-local",
  "botty-basic",
  "creepjs-stable",
  "p1-local",
  "all",
];

export interface ParsedRunArgs {
  options: RunOptions;
  json: boolean;
}

function takeValue(
  args: string[],
  index: number,
  flag: string,
): { value: string; next: number } {
  const value = args[index + 1];
  if (value === undefined || value.startsWith("--")) {
    throw new CliError("CLI_ARG_INVALID", `missing value for ${flag}`);
  }
  return { value, next: index + 2 };
}

/** Parse the argument list following `intent-detect run`. */
export function parseRunArgs(args: string[]): ParsedRunArgs {
  let profileId: string | undefined;
  let serviceUrl =
    process.env.INTENT_BASE_SERVICE_URL ?? DEFAULT_SERVICE_URL;
  let outputDir: string | undefined;
  let suite: Suite = "all";
  const urls: string[] = [];
  const presets: string[] = [];
  let timeoutMs = DEFAULT_TIMEOUT_MS;
  let screenshot = true;
  let diffAgainst: string | undefined;
  let keepOpen = false;
  let json = false;

  let i = 0;
  while (i < args.length) {
    const flag = args[i];
    switch (flag) {
      case "--profile": {
        const { value, next } = takeValue(args, i, flag);
        profileId = value;
        i = next;
        break;
      }
      case "--service-url": {
        const { value, next } = takeValue(args, i, flag);
        serviceUrl = value;
        i = next;
        break;
      }
      case "--output": {
        const { value, next } = takeValue(args, i, flag);
        outputDir = value;
        i = next;
        break;
      }
      case "--suite": {
        const { value, next } = takeValue(args, i, flag);
        if (!VALID_SUITES.includes(value as Suite)) {
          throw new CliError(
            "CLI_ARG_INVALID",
            `invalid --suite: ${value} (expected ${VALID_SUITES.join(" | ")})`,
          );
        }
        suite = value as Suite;
        i = next;
        break;
      }
      case "--url": {
        const { value, next } = takeValue(args, i, flag);
        urls.push(value);
        i = next;
        break;
      }
      case "--preset": {
        const { value, next } = takeValue(args, i, flag);
        if (!PRESET_NAMES.includes(value)) {
          throw new CliError(
            "CLI_ARG_INVALID",
            `invalid --preset: ${value} (expected ${PRESET_NAMES.join(" | ")})`,
          );
        }
        if (!presets.includes(value)) presets.push(value);
        i = next;
        break;
      }
      case "--timeout-ms": {
        const { value, next } = takeValue(args, i, flag);
        const parsed = Number.parseInt(value, 10);
        if (!Number.isFinite(parsed) || parsed <= 0) {
          throw new CliError(
            "CLI_ARG_INVALID",
            `invalid --timeout-ms: ${value}`,
          );
        }
        timeoutMs = parsed;
        i = next;
        break;
      }
      case "--diff-against": {
        const { value, next } = takeValue(args, i, flag);
        diffAgainst = value;
        i = next;
        break;
      }
      case "--screenshot":
        screenshot = true;
        i += 1;
        break;
      case "--no-screenshot":
        screenshot = false;
        i += 1;
        break;
      case "--keep-open":
        keepOpen = true;
        i += 1;
        break;
      case "--json":
        json = true;
        i += 1;
        break;
      default:
        throw new CliError("CLI_ARG_INVALID", `unknown argument: ${flag}`);
    }
  }

  if (!profileId) {
    throw new CliError("CLI_ARG_INVALID", "--profile <profile_id> is required");
  }

  return {
    options: {
      profileId,
      serviceUrl,
      outputDir,
      suite,
      urls,
      presets,
      timeoutMs,
      screenshot,
      diffAgainst,
      keepOpen,
    },
    json,
  };
}

const USAGE = `intent-detect run --profile <profile_id> [options]

Options:
  --profile <id>               required: the Profile to launch
  --service-url <url>          Profile Service base URL (env INTENT_BASE_SERVICE_URL)
  --output <dir>               output dir (default reports/<profile>/<timestamp>)
  --suite <name>               basic | canvas-audio-webrtc | canvas-tampering |
                               worker-webgl | fonts | hardware-deep | screen-media |
                               client-hints | locale | webgl-deep | p1-local | all
  --url <url>                  extra external detection URL (repeatable)
  --preset <name>              external-site preset: p0-external | p1-external (repeatable)
  --timeout-ms <ms>            per-target timeout (default 60000)
  --no-screenshot              disable screenshots
  --diff-against <report.json> diff this run against a prior report.json
  --keep-open                  keep the CDP browser connection open after the run
  --json                       print only the report path + summary as JSON
`;

export async function runCli(argv: string[]): Promise<void> {
  // argv is the full process.argv; drop node + script. Also drop any bare `--`
  // separator tokens: pnpm forwards the `--` used to pass args through to the
  // script, and this CLI takes only `--flag` arguments (no positionals), so a
  // stray `--` is never meaningful and would otherwise be read as the command.
  const args = argv.slice(2).filter((arg) => arg !== "--");
  const command = args[0];

  if (!command || command === "--help" || command === "-h") {
    process.stdout.write(USAGE);
    return;
  }
  if (command !== "run") {
    throw new CliError("CLI_ARG_INVALID", `unknown command: ${command}`);
  }

  const { options, json } = parseRunArgs(args.slice(1));
  const result = await runDetection(options);

  if (json) {
    process.stdout.write(
      JSON.stringify(
        {
          reportPath: result.reportPath,
          summary: result.report.summary,
          diff: result.diff ?? null,
        },
        null,
        2,
      ) + "\n",
    );
    return;
  }

  process.stdout.write(`report:   ${result.reportPath}\n`);
  process.stdout.write(`root:     ${result.report.artifacts.rootDir}\n`);
  const failed = result.report.targets.filter(targetCollectionFailed).length;
  const ok = result.report.targets.length - failed;
  process.stdout.write(
    `targets:  ${result.report.targets.length} (${ok} ok, ${failed} failed)\n`,
  );
  if (result.diffPath) {
    process.stdout.write(
      `diff:     ${result.diffPath} (changed: ${result.diff?.changed})\n`,
    );
  }
}
