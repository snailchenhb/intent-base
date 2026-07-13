/**
 * FingerprintJS-style visitorId + gates (PR7.1).
 */

function x64Add(m, n) {
  const m0 = m[0] >>> 16,
    m1 = m[0] & 0xffff,
    m2 = m[1] >>> 16,
    m3 = m[1] & 0xffff;
  const n0 = n[0] >>> 16,
    n1 = n[0] & 0xffff,
    n2 = n[1] >>> 16,
    n3 = n[1] & 0xffff;
  let o0 = 0,
    o1 = 0,
    o2 = 0,
    o3 = 0;
  o3 += m3 + n3;
  o2 += o3 >>> 16;
  o3 &= 0xffff;
  o2 += m2 + n2;
  o1 += o2 >>> 16;
  o2 &= 0xffff;
  o1 += m1 + n1;
  o0 += o1 >>> 16;
  o1 &= 0xffff;
  o0 += m0 + n0;
  o0 &= 0xffff;
  return [(o0 << 16) | o1, (o2 << 16) | o3];
}

function x64Multiply(m, n) {
  const m0 = m[0] >>> 16,
    m1 = m[0] & 0xffff,
    m2 = m[1] >>> 16,
    m3 = m[1] & 0xffff;
  const n0 = n[0] >>> 16,
    n1 = n[0] & 0xffff,
    n2 = n[1] >>> 16,
    n3 = n[1] & 0xffff;
  let o0 = 0,
    o1 = 0,
    o2 = 0,
    o3 = 0;
  o3 += m3 * n3;
  o2 += o3 >>> 16;
  o3 &= 0xffff;
  o2 += m2 * n3;
  o1 += o2 >>> 16;
  o2 &= 0xffff;
  o2 += m3 * n2;
  o1 += o2 >>> 16;
  o2 &= 0xffff;
  o1 += m1 * n3;
  o0 += o1 >>> 16;
  o1 &= 0xffff;
  o1 += m2 * n2;
  o0 += o1 >>> 16;
  o1 &= 0xffff;
  o1 += m3 * n1;
  o0 += o1 >>> 16;
  o1 &= 0xffff;
  o0 += m0 * n3 + m1 * n2 + m2 * n1 + m3 * n0;
  o0 &= 0xffff;
  return [(o0 << 16) | o1, (o2 << 16) | o3];
}

function x64Rotl(m, n) {
  n %= 64;
  if (n === 32) return [m[1], m[0]];
  if (n < 32) {
    return [(m[0] << n) | (m[1] >>> (32 - n)), (m[1] << n) | (m[0] >>> (32 - n))];
  }
  n -= 32;
  return [(m[1] << n) | (m[0] >>> (32 - n)), (m[0] << n) | (m[1] >>> (32 - n))];
}

function x64Shiftl(m, n) {
  n %= 64;
  if (n === 0) return m;
  if (n < 32) return [(m[0] << n) | (m[1] >>> (32 - n)), m[1] << n];
  return [m[1] << (n - 32), 0];
}

function x64Xor(m, n) {
  return [m[0] ^ n[0], m[1] ^ n[1]];
}

function x64Fmix(h) {
  h = x64Xor(h, [0, h[0] >>> 1]);
  h = x64Multiply(h, [0xff51afd7, 0xed558ccd]);
  h = x64Xor(h, [0, h[0] >>> 1]);
  h = x64Multiply(h, [0xc4ceb9fe, 0x1a85ec53]);
  h = x64Xor(h, [0, h[0] >>> 1]);
  return h;
}

export function x64hash128(input, seed = 0) {
  const key = new TextEncoder().encode(input);
  const length = key.length;
  const remainder = length % 16;
  const bytes = length - remainder;
  let h1 = [0, seed];
  let h2 = [0, seed];
  let k1 = [0x87c37b91, 0x114253d5];
  let k2 = [0x4cf5ad43, 0x2745937f];
  let i;
  for (i = 0; i < bytes; i += 16) {
    let k1Part = [0, 0];
    let k2Part = [0, 0];
    k1Part[0] =
      key[i + 4] + (key[i + 5] << 8) + (key[i + 6] << 16) + (key[i + 7] << 24);
    k1Part[1] =
      key[i] + (key[i + 1] << 8) + (key[i + 2] << 16) + (key[i + 3] << 24);
    k2Part[0] =
      key[i + 12] +
      (key[i + 13] << 8) +
      (key[i + 14] << 16) +
      (key[i + 15] << 24);
    k2Part[1] =
      key[i + 8] +
      (key[i + 9] << 8) +
      (key[i + 10] << 16) +
      (key[i + 11] << 24);
    k1Part = x64Multiply(k1Part, k1);
    k1Part = x64Rotl(k1Part, 31);
    k1Part = x64Multiply(k1Part, k2);
    h1 = x64Xor(h1, k1Part);
    h1 = x64Rotl(h1, 27);
    h1 = x64Add(h1, h2);
    h1 = x64Add(x64Multiply(h1, [0, 5]), [0, 0x52dce729]);
    k2Part = x64Multiply(k2Part, k2);
    k2Part = x64Rotl(k2Part, 33);
    k2Part = x64Multiply(k2Part, k1);
    h2 = x64Xor(h2, k2Part);
    h2 = x64Rotl(h2, 31);
    h2 = x64Add(h2, h1);
    h2 = x64Add(x64Multiply(h2, [0, 5]), [0, 0x38495ab5]);
  }
  k1 = [0, 0];
  k2 = [0, 0];
  switch (remainder) {
    case 15:
      k2 = x64Xor(k2, x64Shiftl([0, key[i + 14]], 48));
    case 14:
      k2 = x64Xor(k2, x64Shiftl([0, key[i + 13]], 40));
    case 13:
      k2 = x64Xor(k2, x64Shiftl([0, key[i + 12]], 32));
    case 12:
      k2 = x64Xor(k2, x64Shiftl([0, key[i + 11]], 24));
    case 11:
      k2 = x64Xor(k2, x64Shiftl([0, key[i + 10]], 16));
    case 10:
      k2 = x64Xor(k2, x64Shiftl([0, key[i + 9]], 8));
    case 9:
      k2 = x64Xor(k2, [0, key[i + 8]]);
      k2 = x64Multiply(k2, k2);
      k2 = x64Rotl(k2, 33);
      k2 = x64Multiply(k2, k1);
      h2 = x64Xor(h2, k2);
    case 8:
      k1 = x64Xor(k1, x64Shiftl([0, key[i + 7]], 56));
    case 7:
      k1 = x64Xor(k1, x64Shiftl([0, key[i + 6]], 48));
    case 6:
      k1 = x64Xor(k1, x64Shiftl([0, key[i + 5]], 40));
    case 5:
      k1 = x64Xor(k1, x64Shiftl([0, key[i + 4]], 32));
    case 4:
      k1 = x64Xor(k1, x64Shiftl([0, key[i + 3]], 24));
    case 3:
      k1 = x64Xor(k1, x64Shiftl([0, key[i + 2]], 16));
    case 2:
      k1 = x64Xor(k1, x64Shiftl([0, key[i + 1]], 8));
    case 1:
      k1 = x64Xor(k1, [0, key[i]]);
      k1 = x64Multiply(k1, k1);
      k1 = x64Rotl(k1, 31);
      k1 = x64Multiply(k1, k2);
      h1 = x64Xor(h1, k1);
  }
  h1 = x64Xor(h1, [0, length]);
  h2 = x64Xor(h2, [0, length]);
  h1 = x64Add(h1, h2);
  h2 = x64Add(h2, h1);
  h1 = x64Fmix(h1);
  h2 = x64Fmix(h2);
  h1 = x64Add(h1, h2);
  h2 = x64Add(h2, h1);
  return (
    (h1[0] >>> 0).toString(16).padStart(8, "0") +
    (h1[1] >>> 0).toString(16).padStart(8, "0") +
    (h2[0] >>> 0).toString(16).padStart(8, "0") +
    (h2[1] >>> 0).toString(16).padStart(8, "0")
  );
}

export function canonicalVisitorInput(components) {
  return Object.keys(components)
    .sort()
    .map((k) => `${k}:${JSON.stringify(components[k])}`)
    .join("|");
}

export function visitorIdFromComponents(components) {
  return x64hash128(canonicalVisitorInput(components));
}

export function buildFingerprintjsGates(probeA, probeB, persona) {
  const components = probeA?.components ?? {};
  const visitorId = visitorIdFromComponents(components);
  const visitorIdB = probeB
    ? visitorIdFromComponents(probeB.components ?? {})
    : null;
  const wgl = components.webGlBasics ?? {};

  const gates = [
    {
      name: "visitorIdPresent",
      ok: typeof visitorId === "string" && visitorId.length === 32,
      actual: visitorId,
      expected: "32-char hex",
    },
    {
      name: "visitorIdStable",
      ok: !probeB || visitorId === visitorIdB,
      actual: { a: visitorId, b: visitorIdB },
      expected: "equal",
    },
    {
      name: "componentsCount",
      ok: (probeA?.okCount ?? 0) >= 8,
      actual: probeA?.okCount,
      expected: ">= 8",
    },
    {
      name: "hardwareConcurrencyMatch",
      ok: components.hardwareConcurrency === persona.hardwareConcurrency,
      actual: components.hardwareConcurrency,
      expected: persona.hardwareConcurrency,
    },
    {
      name: "deviceMemoryMatch",
      ok: components.deviceMemory === persona.deviceMemory,
      actual: components.deviceMemory,
      expected: persona.deviceMemory,
    },
    {
      name: "timezoneMatch",
      ok: components.timezone === persona.timezoneId,
      actual: components.timezone,
      expected: persona.timezoneId,
    },
    {
      name: "languagesMatch",
      ok:
        JSON.stringify(components.languages) === JSON.stringify(persona.languages),
      actual: components.languages,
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

  return { gates, visitorId };
}
