/**
 * Apply suite-specific persona assertions after local probe collection.
 */

import { assertBottyBasic } from "./bottyBasicAssert.js";
import { assertCreepjsStable } from "./creepjsStableAssert.js";
import { assertFingerprintjsLocal } from "./fingerprintjsAssert.js";
import { assertFonts } from "./fontsAssert.js";
import { assertHardwareDeep } from "./hardwareDeepAssert.js";
import type { Persona } from "./persona.js";
import type { GateResult } from "./report.js";
import { assertScreenMedia } from "./screenMediaAssert.js";
import { assertWebglDeep } from "./webglDeepAssert.js";
import type { LocalSuite } from "./pages.js";

export function applyTargetAsserts(
  targetId: string,
  data: unknown,
  persona: Persona,
): GateResult[] {
  if (!data || typeof data !== "object") return [];

  switch (targetId as LocalSuite) {
    case "fonts":
      return assertFonts(data, persona).gates;
    case "hardware-deep":
      return assertHardwareDeep(data, {
        hardwareConcurrency: persona.hardwareConcurrency,
        deviceMemory: persona.deviceMemory,
      }).gates;
    case "screen-media":
      if (!persona.screen) return [];
      return assertScreenMedia(data, { screen: persona.screen }).gates;
    case "fingerprintjs-local":
      return assertFingerprintjsLocal(data, persona).gates;
    case "creepjs-stable":
      return assertCreepjsStable(data).gates;
    case "botty-basic":
      return assertBottyBasic(data).gates;
    case "webgl-deep":
      return assertWebglDeep(data, persona).gates;
    default:
      return [];
  }
}

export function enrichProbeData(
  targetId: string,
  data: unknown,
  persona: Persona | null,
): unknown {
  if (!data || !persona || typeof data !== "object") return data;
  const gates = applyTargetAsserts(targetId, data, persona);
  if (!gates.length) return data;

  const record = data as Record<string, unknown>;
  const derived =
    record.derived && typeof record.derived === "object"
      ? (record.derived as Record<string, unknown>)
      : {};
  return { ...record, derived: { ...derived, gates } };
}
