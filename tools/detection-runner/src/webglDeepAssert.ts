/**
 * webgl-deep probe assertions (PR7.4).
 */

import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import type { Persona } from "./persona.js";

export interface WebglGateResult {
  name: string;
  ok: boolean;
  actual: unknown;
  expected: unknown;
}

interface WebglExpect {
  maxTextureSize: number;
  extensionCountMin: number;
  extensionCountMax: number;
  requiredExtensions: string[];
  forbiddenExtensions?: string[];
  shaderPrecisionVertexHighFloat: number;
}

function resolveWebglProfileId(persona: Persona): string {
  if (persona.webglParamsProfile) return persona.webglParamsProfile;
  const r = persona.webglRenderer ?? "";
  if (r.includes("Metal Renderer: Apple") || (r.includes("Apple") && r.includes("Metal"))) {
    return "mac-metal";
  }
  if (r.includes("Intel")) return "win-d3d11-integrated";
  return "win-d3d11-discrete";
}

function loadExpectations(): Record<string, WebglExpect> {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const file = path.resolve(
    here,
    "../../../detection-pages/webgl-profile-expectations.json",
  );
  return JSON.parse(readFileSync(file, "utf8")) as Record<string, WebglExpect>;
}

function unmaskedMatch(
  scope: { unmaskedVendor?: string; unmaskedRenderer?: string; error?: string } | undefined,
  persona: Persona,
): boolean {
  if (!scope || scope.error) return false;
  return (
    scope.unmaskedVendor === persona.webglVendor &&
    scope.unmaskedRenderer === persona.webglRenderer
  );
}

export function assertWebglDeep(
  data: unknown,
  persona: Persona,
): { pass: boolean; gates: WebglGateResult[] } {
  const probe = data as {
    mainWebgl1?: {
      extensionsFull?: string[];
      extensionCount?: number;
      maxTextureSize?: number;
      unmaskedVendor?: string;
      unmaskedRenderer?: string;
      shaderPrecision?: { vertexHighFloat?: { precision?: number } };
      renderSceneHash?: string;
    };
    derived?: Record<string, unknown>;
  };

  const expectations = loadExpectations();
  const profileKey = resolveWebglProfileId(persona);
  const expect = expectations[profileKey];
  if (!expect) {
    return {
      pass: false,
      gates: [
        {
          name: "webglProfileExpectations",
          ok: false,
          actual: profileKey,
          expected: "known profile key",
        },
      ],
    };
  }

  const ext = probe.mainWebgl1?.extensionsFull ?? [];
  const sp = probe.mainWebgl1?.shaderPrecision?.vertexHighFloat;
  const d = probe.derived ?? {};

  const gates: WebglGateResult[] = [
    {
      name: "mainHasUnmasked",
      ok: d.mainHasUnmasked === true,
      actual: d.mainHasUnmasked,
      expected: true,
    },
    {
      name: "mainWebgl1PersonaUnmaskedVendor",
      ok: unmaskedMatch(probe.mainWebgl1, persona),
      actual: probe.mainWebgl1?.unmaskedVendor,
      expected: persona.webglVendor,
    },
    {
      name: "mainWebgl1PersonaUnmaskedRenderer",
      ok: probe.mainWebgl1?.unmaskedRenderer === persona.webglRenderer,
      actual: probe.mainWebgl1?.unmaskedRenderer,
      expected: persona.webglRenderer,
    },
    {
      name: "mainWorkerUnmaskedMatch",
      ok: d.mainWorkerUnmaskedMatch === true,
      actual: d.mainWorkerUnmaskedMatch,
      expected: true,
    },
    {
      name: "extensionsCountInRange",
      ok:
        (probe.mainWebgl1?.extensionCount ?? 0) >= expect.extensionCountMin &&
        (probe.mainWebgl1?.extensionCount ?? 0) <= expect.extensionCountMax,
      actual: probe.mainWebgl1?.extensionCount,
      expected: `${expect.extensionCountMin}..${expect.extensionCountMax}`,
    },
    {
      name: "keyExtensionsPresent",
      ok: expect.requiredExtensions.every((e) => ext.includes(e)),
      actual: ext.filter((e) => expect.requiredExtensions.includes(e)),
      expected: expect.requiredExtensions,
    },
    {
      name: "maxTextureSizeMatchesProfile",
      ok: probe.mainWebgl1?.maxTextureSize === expect.maxTextureSize,
      actual: probe.mainWebgl1?.maxTextureSize,
      expected: expect.maxTextureSize,
    },
    {
      name: "shaderPrecisionMatchesProfile",
      ok: sp?.precision === expect.shaderPrecisionVertexHighFloat,
      actual: sp?.precision,
      expected: expect.shaderPrecisionVertexHighFloat,
    },
    {
      name: "getParameterNative",
      ok: d.getParameterNative === true,
      actual: d.getParameterNative,
      expected: true,
    },
    {
      name: "parameterConsistent",
      ok: d.parameterConsistent === true,
      actual: d.parameterConsistent,
      expected: true,
    },
  ];

  if (expect.forbiddenExtensions?.length) {
    gates.push({
      name: "forbiddenExtensionsAbsent",
      ok: expect.forbiddenExtensions.every((e) => !ext.includes(e)),
      actual: ext.filter((e) => expect.forbiddenExtensions!.includes(e)),
      expected: [],
    });
  }

  return { pass: gates.every((g) => g.ok), gates };
}
