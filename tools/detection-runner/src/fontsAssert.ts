/**
 * Fonts probe assertions for detection-runner (subset of verify_fonts.mjs gates).
 */

export interface FontProbePersona {
  uaMetadata?: { platformVersion?: string };
  fontProfileId?: string;
}

export interface FontGateResult {
  name: string;
  ok: boolean;
  actual: unknown;
  expected: unknown;
}

function resolveFontProfile(persona: FontProbePersona) {
  const pv = persona.uaMetadata?.platformVersion ?? "10.0.0";
  const major = Number.parseInt(pv.split(".")[0] ?? "10", 10);
  const id =
    persona.fontProfileId ??
    (Number.isFinite(major) && major >= 13 ? "win-11" : "win-10");
  return { id, platformVersion: pv };
}

/** Assert extended fonts probe payload (single run; stability gates skipped). */
export function assertFonts(
  data: unknown,
  persona: FontProbePersona,
): { pass: boolean; gates: FontGateResult[] } {
  const probe = data as {
    uaData?: { platformVersion?: string };
    versionMarkers?: Record<string, { check?: boolean }>;
    denyProbe?: Record<string, { check?: boolean }>;
    derived?: {
      lpvMismatch?: boolean;
      creepjs?: { inferredWindows?: string };
    };
    queryLocalFonts?: { error?: string; families?: string[] };
  };

  const profile = resolveFontProfile(persona);
  const fluent = probe.versionMarkers?.["Segoe Fluent Icons"];
  const mdl2 = probe.versionMarkers?.["Segoe MDL2 Assets"];
  const platformVersionOk =
    probe.uaData?.platformVersion === profile.platformVersion;
  const inferredOk = probe.derived?.lpvMismatch !== true;
  const versionMarkersOk =
    profile.id === "win-11"
      ? fluent?.check === true
      : fluent?.check === false && mdl2?.check === true;
  const lfaFamilies = probe.queryLocalFonts?.families ?? [];
  const lfaOk =
    probe.queryLocalFonts?.error == null &&
    lfaFamilies.length > 0 &&
    lfaFamilies.length <= 15;

  const gates: FontGateResult[] = [
    {
      name: "versionMarkersMatchProfile",
      ok: versionMarkersOk,
      actual: { profile: profile.id, fluentIcons: fluent, mdl2 },
      expected: profile.id,
    },
    {
      name: "platformVersionMatchesProfile",
      ok: platformVersionOk,
      actual: probe.uaData?.platformVersion,
      expected: profile.platformVersion,
    },
    {
      name: "inferredOsMatchesPlatformVersion",
      ok: inferredOk,
      actual: probe.derived?.creepjs?.inferredWindows,
      expected: "aligned",
    },
    {
      name: "lfaSubsetOfAllowlist",
      ok: lfaOk,
      actual: lfaFamilies.length,
      expected: "<= 15",
    },
    {
      name: "noLpvLie",
      ok: platformVersionOk && inferredOk,
      actual: probe.derived?.lpvMismatch,
      expected: false,
    },
  ];

  return { pass: gates.every((g) => g.ok), gates };
}
