/** Load persona.json for a profile from the intent-base runtime tree. */

import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export interface Persona {
  hardwareConcurrency: number;
  deviceMemory: number;
  timezoneId: string;
  languages: string[];
  webglVendor: string;
  webglRenderer: string;
  webglParamsProfile?: string;
  uaMetadata?: { platformVersion?: string };
  fontProfileId?: string;
  screen?: {
    width: number;
    height: number;
    deviceScaleFactor: number;
    taskbarReservedHeight?: number;
  };
}

function intentBaseRoot(): string {
  const here = path.dirname(fileURLToPath(import.meta.url));
  // dist/src/*.js -> intent-base root (three levels up)
  return path.resolve(here, "../../..");
}

export function personaPath(profileId: string): string {
  return path.join(intentBaseRoot(), "runtime/profiles", profileId, "persona.json");
}

export function loadPersona(profileId: string): Persona | null {
  try {
    return JSON.parse(readFileSync(personaPath(profileId), "utf8")) as Persona;
  } catch {
    return null;
  }
}
