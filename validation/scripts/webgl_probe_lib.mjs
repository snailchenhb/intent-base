/** WebGL deep probe gate builders (PR7.4). */

export function resolveWebglProfileId(persona) {
  if (persona.webglParamsProfile) return persona.webglParamsProfile;
  const r = persona.webglRenderer ?? "";
  if (r.includes("Metal Renderer: Apple") || (r.includes("Apple") && r.includes("Metal"))) {
    return "mac-metal";
  }
  if (r.includes("Intel")) return "win-d3d11-integrated";
  return "win-d3d11-discrete";
}

function unmaskedMatch(scope, persona) {
  if (!scope || scope.error) return false;
  return (
    scope.unmaskedVendor === persona.webglVendor &&
    scope.unmaskedRenderer === persona.webglRenderer
  );
}

export function buildWebglGates(probe, persona, expect) {
  const ext = probe.mainWebgl1?.extensionsFull ?? [];
  const sp = probe.mainWebgl1?.shaderPrecision?.vertexHighFloat;

  const gates = [
    {
      name: "derived.noJsException",
      ok: probe.derived?.noJsException === true,
      actual: probe.derived?.noJsException,
      expected: true,
    },
    {
      name: "derived.mainHasUnmasked",
      ok: probe.derived?.mainHasUnmasked === true,
      actual: probe.derived?.mainHasUnmasked,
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
      name: "derived.webgl1Webgl2UnmaskedMatch",
      ok:
        probe.derived?.webgl1Webgl2UnmaskedMatch === true ||
        probe.derived?.webgl1Webgl2UnmaskedMatch === null,
      actual: probe.derived?.webgl1Webgl2UnmaskedMatch,
      expected: "true or null",
    },
    {
      name: "derived.mainWorkerUnmaskedMatch",
      ok: probe.derived?.mainWorkerUnmaskedMatch === true,
      actual: probe.derived?.mainWorkerUnmaskedMatch,
      expected: true,
    },
    {
      name: "derived.extensionsCountInRange",
      ok:
        probe.mainWebgl1?.extensionCount >= expect.extensionCountMin &&
        probe.mainWebgl1?.extensionCount <= expect.extensionCountMax,
      actual: probe.mainWebgl1?.extensionCount,
      expected: `${expect.extensionCountMin}..${expect.extensionCountMax}`,
    },
    {
      name: "derived.keyExtensionsPresent",
      ok: expect.requiredExtensions.every((e) => ext.includes(e)),
      actual: ext.filter((e) => expect.requiredExtensions.includes(e)),
      expected: expect.requiredExtensions,
    },
    {
      name: "derived.maxTextureSizeMatchesProfile",
      ok: probe.mainWebgl1?.maxTextureSize === expect.maxTextureSize,
      actual: probe.mainWebgl1?.maxTextureSize,
      expected: expect.maxTextureSize,
    },
    {
      name: "derived.shaderPrecisionMatchesProfile",
      ok: sp?.precision === expect.shaderPrecisionVertexHighFloat,
      actual: sp?.precision,
      expected: expect.shaderPrecisionVertexHighFloat,
    },
    {
      name: "derived.hasRenderSceneHash",
      ok: probe.derived?.hasRenderSceneHash === true,
      actual: probe.mainWebgl1?.renderSceneHash,
      expected: "64-char hex",
    },
    {
      name: "derived.mainWorkerRenderHashMatch",
      ok:
        probe.derived?.mainWorkerRenderHashMatch === true ||
        probe.derived?.mainWorkerRenderHashMatch === null,
      actual: probe.derived?.mainWorkerRenderHashMatch,
      expected: "true or null",
    },
    {
      name: "derived.getParameterNative",
      ok: probe.derived?.getParameterNative === true,
      actual: probe.derived?.getParameterNative,
      expected: true,
    },
    {
      name: "derived.parameterConsistent",
      ok: probe.derived?.parameterConsistent === true,
      actual: probe.derived?.parameterConsistent,
      expected: true,
    },
  ];

  if (probe.derived?.creepjsFirewallClean != null) {
    gates.push({
      name: "derived.creepjsFirewallClean",
      ok: probe.derived.creepjsFirewallClean === true,
      actual: probe.derived?.creepjsFirewall,
      expected: "brandOk && capabilitiesOk",
    });
  }

  if (expect.forbiddenExtensions?.length) {
    gates.push({
      name: "derived.forbiddenExtensionsAbsent",
      ok: expect.forbiddenExtensions.every((e) => !ext.includes(e)),
      actual: ext.filter((e) => expect.forbiddenExtensions.includes(e)),
      expected: [],
    });
  }

  return gates;
}
