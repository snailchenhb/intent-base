/** CLI error formatting for the detection runner. */

export class CliError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "CliError";
    this.code = code;
  }
}

interface CodedError {
  code?: unknown;
  message?: unknown;
}

/** Print a one-line, machine-parseable error to stderr. */
export function printCliError(error: unknown): void {
  const coded = error as CodedError;
  const code =
    typeof coded?.code === "string" && coded.code ? coded.code : "RUNNER_ERROR";
  const message =
    error instanceof Error ? error.message : String(error ?? "unknown error");
  process.stderr.write(`error[${code}]: ${message}\n`);
}
