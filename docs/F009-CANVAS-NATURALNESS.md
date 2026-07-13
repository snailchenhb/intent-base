# F-009 Canvas Naturalness (PR2)

> PR2 parameterizes draw-time canvas dither so CreepJS `canvas2d.mods` and
> BrowserScan tampering heuristics see driver-like variance instead of uniform
> readback noise.

## Presets

Single source: `chromium/src/intentbase/renderer/privacy/data/canvas_dither_presets.json`

| id | density | delta weights (-1/0/+1) | edge_bias |
|----|---------|-------------------------|-----------|
| `natural-v1` | 12% | 8% / 84% / 8% | yes (threshold 28) |
| `legacy-uniform` | 100% | 33.3% each | no |

Persona field: `canvasDitherPreset` (optional; defaults to `natural-v1` on generate/migrate).

## Tuning guide

1. Run `canvas_dither_ab.mjs --profile <id> --presets natural-v1,legacy-uniform`.
2. Prefer presets where `creepjsModsTriggered === false` and `restartStable === true`.
3. Confirm `verify-regression` still passes (canvas hash ≠ stock, stable across cold launch).
4. Lower `density` if LSB histogram still looks artificial; raise slightly if hash collides with stock.

## fingerprint-chromium 142+ contrast

fingerprint-chromium moved canvas spoofing into the draw pipeline with seed-driven,
non-uniform perturbation. PR2 follows the same principle: **never patch at readback**;
avoid uniform per-pixel ±1 which CreepJS `mods` and BrowserScan classify as tampering.

## Code map

| Layer | File |
|-------|------|
| Preset table | `canvas_dither_presets.json` + codegen |
| Resolver | `intentbase_canvas_dither_config.{h,cc}` |
| Algorithm | `intentbase_canvas_dither.cc`, `intentbase_noise.cc` |
| Persona | `canvasDitherPreset` in schema / Rust / mojo |
| Verify | `canvas-tampering-probe.html`, `verify_canvas_tampering.mjs`, `canvas_dither_ab.mjs` |

## Verification (2026-07-11)

| Gate | Result | Evidence |
|------|--------|----------|
| `verify_canvas_tampering.mjs` | 7/7 | `creepjsModsTriggered: false`, worker match, readback stable |
| `verify-regression` | 6/6 | `validation/scripts/validation/artifacts/regression-pr2/result.json` |
| `canvas_dither_ab.mjs` | `natural-v1` recommended | `legacy-uniform` mods=true (control) |
| `cargo test -p profile-service` | 120/120 | preset validator + migrate |

External BrowserScan / CreepJS Canvas section retest pending (geo-aligned proxy).
