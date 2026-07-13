/**
 * creepjs-stable probe assertions (PR7.3).
 */

export interface CreepjsGateResult {
  name: string;
  ok: boolean;
  actual: unknown;
  expected: unknown;
}

export function assertCreepjsStable(data: unknown): {
  pass: boolean;
  gates: CreepjsGateResult[];
} {
  const probe = data as {
    creepHash?: string;
    bot?: { pattern?: string; bits?: Record<string, string> };
    derived?: {
      botHashAllClear?: boolean;
      workerHcMemMatch?: boolean;
    };
  };

  const gates: CreepjsGateResult[] = [
    {
      name: "creepHashPresent",
      ok: typeof probe.creepHash === "string" && probe.creepHash.length === 64,
      actual: probe.creepHash?.length,
      expected: 64,
    },
    {
      name: "botHashAllClear",
      ok: probe.derived?.botHashAllClear === true,
      actual: probe.bot?.pattern,
      expected: "0000000",
    },
    {
      name: "lpvFalse",
      ok: probe.bot?.bits?.lpv === "0",
      actual: probe.bot?.bits?.lpv,
      expected: "0",
    },
    {
      name: "lwsFalse",
      ok: probe.bot?.bits?.lws === "0",
      actual: probe.bot?.bits?.lws,
      expected: "0",
    },
    {
      name: "wsbFalse",
      ok: probe.bot?.bits?.wsb === "0",
      actual: probe.bot?.bits?.wsb,
      expected: "0",
    },
    {
      name: "workerHcMemMatch",
      ok: probe.derived?.workerHcMemMatch === true,
      actual: probe.derived?.workerHcMemMatch,
      expected: true,
    },
  ];

  return { pass: gates.every((g) => g.ok), gates };
}
