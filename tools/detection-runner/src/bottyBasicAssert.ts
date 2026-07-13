/**
 * botty-basic suite probe assertions (PR7.2).
 */

export interface BottyGateResult {
  name: string;
  ok: boolean;
  actual: unknown;
  expected: unknown;
}

export function assertBottyBasic(data: unknown): {
  pass: boolean;
  gates: BottyGateResult[];
} {
  const probe = data as {
    stackLimit?: number;
    stackLimitA?: number;
    chromeFrame?: { w?: number; h?: number };
    media?: { total?: number; withDeviceId?: number };
    derived?: {
      stackLimitPlausible?: boolean;
      windowDimensionsPlausible?: boolean;
      mediaDeviceIdsPresent?: boolean;
      mediaHostNoIds?: boolean;
    };
  };
  const d = probe.derived ?? {};

  const mediaOk =
    d.mediaDeviceIdsPresent === true || d.mediaHostNoIds === true;

  const gates: BottyGateResult[] = [
    {
      name: "stackLimitPlausible",
      ok: d.stackLimitPlausible === true,
      actual: probe.stackLimit ?? probe.stackLimitA,
      expected: "5000..50000",
    },
    {
      name: "windowDimensionsPlausible",
      ok: d.windowDimensionsPlausible === true,
      actual: probe.chromeFrame,
      expected: "chrome frame < 400px",
    },
    {
      name: "mediaDeviceIdsPresent",
      ok: mediaOk,
      actual: probe.media,
      expected: "deviceIds present or host-no-ids",
    },
  ];

  return { pass: gates.every((g) => g.ok), gates };
}
