/** Small shared helpers for the validation scripts. */

import path from "node:path";
import { fileURLToPath } from "node:url";

/** Read a `--name value` flag from an argv slice. */
export function getFlag(args: string[], name: string): string | undefined {
  const i = args.indexOf(`--${name}`);
  if (i === -1) return undefined;
  const value = args[i + 1];
  if (value === undefined || value.startsWith("--")) {
    throw new Error(`missing value for --${name}`);
  }
  return value;
}

/** True if a boolean `--name` flag is present. */
export function hasFlag(args: string[], name: string): boolean {
  return args.includes(`--${name}`);
}

/** Filesystem-safe ISO timestamp for output directories. */
export function timestamp(date = new Date()): string {
  return date.toISOString().replace(/[:.]/g, "-");
}

/** Absolute path of `validation/artifacts`, resolved from a compiled module. */
export function artifactsDir(moduleUrl: string): string {
  const here = path.dirname(fileURLToPath(moduleUrl));
  // dist/<script>.js -> validation/artifacts
  return path.resolve(here, "../../artifacts");
}

/** Require a Profile id from `--profile` or INTENT_BASE_PROFILE_ID. */
export function requireProfileId(args: string[]): string {
  const id = getFlag(args, "profile") ?? process.env.INTENT_BASE_PROFILE_ID;
  if (!id) {
    throw new Error(
      "profile id required: pass --profile <id> or set INTENT_BASE_PROFILE_ID",
    );
  }
  return id;
}
