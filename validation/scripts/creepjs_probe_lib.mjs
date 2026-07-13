/**
 * CreepJS stable probe gates (PR7.3).
 */

export function buildCreepjsStableGates(probeA, probeB) {
  const gates = [
    {
      name: "creepHashStable",
      ok: probeB ? probeA?.creepHash === probeB?.creepHash : true,
      actual: { first: probeA?.creepHash, second: probeB?.creepHash },
      expected: "equal",
    },
    {
      name: "botHashAllClear",
      ok: probeA?.derived?.botHashAllClear === true,
      actual: probeA?.bot?.pattern,
      expected: "0000000",
    },
    {
      name: "lpvFalse",
      ok: probeA?.bot?.bits?.lpv === "0",
      actual: probeA?.bot?.bits?.lpv,
      expected: "0",
    },
    {
      name: "lwsFalse",
      ok: probeA?.bot?.bits?.lws === "0",
      actual: probeA?.bot?.bits?.lws,
      expected: "0",
    },
    {
      name: "wsbFalse",
      ok: probeA?.bot?.bits?.wsb === "0",
      actual: probeA?.bot?.bits?.wsb,
      expected: "0",
    },
    {
      name: "workerHcMemMatch",
      ok: probeA?.derived?.workerHcMemMatch === true,
      actual: probeA?.derived?.workerHcMemMatch,
      expected: true,
    },
  ];
  return gates;
}
