import { ApiError } from "./client";

/**
 * Normalise any thrown value into a `CODE: message` style string suitable for
 * display in a toast or error banner. HTTP errors keep their stable code;
 * Tauri command errors arrive as plain strings ("CODE: message").
 */
export function formatError(err: unknown): string {
  if (err instanceof ApiError) {
    return `${err.code}: ${err.message}`;
  }
  if (err instanceof Error) {
    return err.message;
  }
  if (typeof err === "string") {
    return err;
  }
  return String(err);
}

/** Split a `CODE: message` string into its parts for richer rendering. */
export function splitErrorCode(text: string): {
  code: string | null;
  message: string;
} {
  const match = /^([A-Z][A-Z0-9_]+):\s*(.*)$/.exec(text);
  if (match) {
    return { code: match[1], message: match[2] };
  }
  return { code: null, message: text };
}
