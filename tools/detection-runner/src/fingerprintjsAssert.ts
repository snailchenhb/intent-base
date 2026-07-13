/**
 * fingerprintjs-local probe assertions (PR7.1).
 */

import type { Persona } from "./persona.js";

export interface FingerprintjsGateResult {
  name: string;
  ok: boolean;
  actual: unknown;
  expected: unknown;
}

export function assertFingerprintjsLocal(
  data: unknown,
  persona: Persona,
): { pass: boolean; gates: FingerprintjsGateResult[] } {
  const probe = data as {
    okCount?: number;
    components?: {
      hardwareConcurrency?: number;
      deviceMemory?: number;
      timezone?: string;
      languages?: string[];
      webGlBasics?: {
        vendorUnmasked?: string;
        rendererUnmasked?: string;
      };
    };
  };
  const c = probe.components ?? {};
  const wgl = c.webGlBasics ?? {};

  const gates: FingerprintjsGateResult[] = [
    {
      name: "componentsCount",
      ok: (probe.okCount ?? 0) >= 8,
      actual: probe.okCount,
      expected: ">= 8",
    },
    {
      name: "hardwareConcurrencyMatch",
      ok: c.hardwareConcurrency === persona.hardwareConcurrency,
      actual: c.hardwareConcurrency,
      expected: persona.hardwareConcurrency,
    },
    {
      name: "deviceMemoryMatch",
      ok: c.deviceMemory === persona.deviceMemory,
      actual: c.deviceMemory,
      expected: persona.deviceMemory,
    },
    {
      name: "timezoneMatch",
      ok: c.timezone === persona.timezoneId,
      actual: c.timezone,
      expected: persona.timezoneId,
    },
    {
      name: "languagesMatch",
      ok: JSON.stringify(c.languages) === JSON.stringify(persona.languages),
      actual: c.languages,
      expected: persona.languages,
    },
    {
      name: "webglBasicsMatchPersona",
      ok:
        wgl.vendorUnmasked === persona.webglVendor &&
        wgl.rendererUnmasked === persona.webglRenderer,
      actual: {
        vendor: wgl.vendorUnmasked,
        renderer: wgl.rendererUnmasked,
      },
      expected: {
        vendor: persona.webglVendor,
        renderer: persona.webglRenderer,
      },
    },
  ];

  return { pass: gates.every((g) => g.ok), gates };
}
