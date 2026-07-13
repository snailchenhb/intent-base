/**
 * Hardware-deep probe assertions for detection-runner reports.
 */

export interface PersonaHardware {
  hardwareConcurrency: number;
  deviceMemory: number;
}

export interface HardwareGateResult {
  name: string;
  ok: boolean;
  actual: unknown;
  expected: unknown;
}

const INFER_TIER4_MAX = 1_800_000_000;
const INFER_TIER8_MAX = 3_500_000_000;

export function inferMemoryTierGb(jsHeapSizeLimit: number | null | undefined): number | null {
  if (jsHeapSizeLimit == null || jsHeapSizeLimit <= 0) return null;
  if (jsHeapSizeLimit < INFER_TIER4_MAX) return 4;
  if (jsHeapSizeLimit < INFER_TIER8_MAX) return 8;
  return 16;
}

export function heapTierMatchesDeviceMemory(
  jsHeapSizeLimit: number | null | undefined,
  deviceMemoryGb: number,
): boolean | null {
  const tier = inferMemoryTierGb(jsHeapSizeLimit);
  if (tier == null) return null;
  return tier === deviceMemoryGb;
}

function scopeOk(scope: unknown): scope is Record<string, unknown> {
  return (
    typeof scope === "object" &&
    scope != null &&
    !("error" in scope && (scope as { error?: unknown }).error)
  );
}

/** Assert hardware-deep-probe __intentBaseCollect payload against persona. */
export function assertHardwareDeep(
  data: unknown,
  persona: PersonaHardware,
): { pass: boolean; gates: HardwareGateResult[] } {
  const probe = data as {
    main?: { hardwareConcurrency?: number; deviceMemory?: number; performanceMemory?: { jsHeapSizeLimit?: number } };
    derived?: Record<string, unknown>;
  };
  const d = probe.derived ?? {};
  const limit = probe.main?.performanceMemory?.jsHeapSizeLimit ?? null;
  const mainThreadOnly = d.performanceMemoryMainThreadOnly === true;

  const gates: HardwareGateResult[] = [
    {
      name: "mainHcMatchesPersona",
      ok: probe.main?.hardwareConcurrency === persona.hardwareConcurrency,
      actual: probe.main?.hardwareConcurrency,
      expected: persona.hardwareConcurrency,
    },
    {
      name: "mainMemMatchesPersona",
      ok: probe.main?.deviceMemory === persona.deviceMemory,
      actual: probe.main?.deviceMemory,
      expected: persona.deviceMemory,
    },
    {
      name: "dedicatedWorkerHcMemMatch",
      ok: d.dedicatedWorkerHcMemMatch === true,
      actual: d.dedicatedWorkerHcMemMatch,
      expected: true,
    },
    {
      name: "heapTierMatchesPersona",
      ok: heapTierMatchesDeviceMemory(limit, persona.deviceMemory) === true,
      actual: inferMemoryTierGb(limit),
      expected: persona.deviceMemory,
    },
    {
      name: "allScopesHeapLimitMatch",
      ok: d.allScopesHeapMatch === true || mainThreadOnly,
      actual: {
        allScopesHeapMatch: d.allScopesHeapMatch,
        performanceMemoryMainThreadOnly: mainThreadOnly,
      },
      expected: true,
    },
  ];

  return { pass: gates.every((g) => g.ok), gates };
}
