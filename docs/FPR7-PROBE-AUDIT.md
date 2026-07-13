# F-PR7 Probe Suite Audit

> Date: 2026-07-12  
> Scope: PR7.0 baseline — local probe gaps vs fingerprintjs / creepjs / botty docs

## Hypothesis ruling

| ID | Hypothesis | Verdict | PR7 response |
|----|------------|---------|--------------|
| **H1** | FJ visitorId unstable across launch | **Open** | `verify_fingerprintjs_local.mjs` 2× collect |
| **H2** | CreepJS bot hash non-zero on clean profile | **Open** | `creepjs-stable-probe` target `0000000` |
| **H3** | Botty perf_memory curve distinguishes automation | **Partial** | spike gate `< 25` |
| **H4** | WebGL extension lie uncovered | **Confirmed** | PR7.4 `getParameterNative` gate |
| **H5** | botty probes not in detection-runner | **Confirmed** | PR7.2 `botty-basic` suite |

## Delivered probes (PR7)

| Suite | Probe HTML | L1 verify |
|-------|------------|-----------|
| `fingerprintjs-local` | `fingerprintjs-local-probe.html` | `verify_fingerprintjs_local.mjs` |
| `creepjs-stable` | `creepjs-stable-probe.html` | `verify_creepjs_stable.mjs` |
| `botty-basic` | `botty-suite-probe.html` + media/perf pages | `verify_botty_basic.mjs` |
| `webgl-deep` | extended lie scan | `verify_webgl.mjs` (+2 gates) |

## Validation

```powershell
cd chromium/fingerprint/intent-base
pnpm --filter @intent-base/detection-runner run build
node validation/scripts/verify_fingerprintjs_local.mjs --profile <id>
node validation/scripts/verify_creepjs_stable.mjs --profile <id>
node validation/scripts/verify_botty_basic.mjs --profile <id> --skip-perf
node validation/scripts/verify_webgl.mjs --profile <id>
```

Reference: [Intent-base-v1.2.0-PR7-实施方案.md](../Intent-base-v1.2.0-PR7-实施方案.md)
