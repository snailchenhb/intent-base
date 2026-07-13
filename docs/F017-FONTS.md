# F-017 Fonts / FontCache / lpv (PR5)

> PR5 delivers persona-bound Windows font profiles with cross-vector consistency
> between `measureText`, `FontFace.load`, and `queryLocalFonts`.

## Font profiles

| Profile | `fontProfileId` | `platformVersion` | version markers |
|---------|-----------------|-------------------|-----------------|
| Windows 10 | `win-10` | `10.0.0` | MDL2, Bahnschrift; **no** Fluent Icons |
| Windows 11 | `win-11` | `15.0.0` | **Segoe Fluent Icons** required |

Data: `chromium/src/intentbase/renderer/fingerprint/data/fonts_win{10,11}.json`  
Codegen: `intentbase/tools/codegen_font_profiles.py` → `fonts_profiles_generated.{h,cc}`  
Override: `intentbase_fonts_override.cc` — profile from `fontProfileId` or UA-CH major

Generator: ~70/30 Win10/Win11 via `pick_font_profile(base[5])` in `persona/fonts.rs`.

## Kernel hooks (Stage 8 + PR5.3)

| Path | Role |
|------|------|
| `font_cache.cc` | deny `kLocalUniqueFace` for non-allowlist families |
| `font_face_set.cc` | `fonts.check()` allowlist when text empty |
| `font_access.cc` | LFA enumeration filtered via FontCache (Stage 8) |

## Local verification

```powershell
# L1 hard gates (11 items, 2× cold launch)
node validation/scripts/verify_fonts.mjs --profile <id>

# PR5.0 audit (H1–H5 hypotheses)
node validation/scripts/run_fonts_pr5_audit.mjs --profile <id>

# Local + CreepJS + FingerprintJS archive
node validation/scripts/collect_fonts_external.mjs --profile <id>
```

### Gate list (`verify_fonts.mjs`)

0. `probeCollected`
1. `allowlistStablePerSeed`
2. `measureWidthsStable`
3. `denyFamiliesUnavailable`
4. `versionMarkersMatchProfile`
5. `platformVersionMatchesProfile`
6. `inferredOsMatchesPlatformVersion`
7. `lfaSubsetOfAllowlist`
8. `crossVectorConsistent`
9. `fingerprintjsProbeStable`
10. `noLpvLie`

Shared probe logic: `validation/scripts/fonts_probe_lib.mjs`  
Detection-runner subset: `tools/detection-runner/src/fontsAssert.ts`

## Win11 profile smoke test

Create an ephemeral profile whose hash byte maps to Win11:

```powershell
# seeds where sha256("intent-base:persona:v1:{seed}")[5] % 10 < 3
# Example: f017-win11-2
curl -X POST http://127.0.0.1:17390/api/v1/profiles -H "content-type: application/json" -d "{\"name\":\"f017-win11\",\"seed\":\"f017-win11-2\"}"
node validation/scripts/verify_fonts.mjs --profile <new-id>
```

Expect: Fluent Icons `check: true`, `platformVersion: 15.0.0`, `noLpvLie` pass.

## External acceptance (manual)

After `collect_fonts_external.mjs`, review `fonts-external-review.md`:

| Site | Check |
|------|-------|
| CreepJS | Fonts block not red; worker lpv aligned |
| FingerprintJS demo | fonts component stable; no load errors |

Geo/proxy tells (BrowserScan timezone) are out of scope for F-017.

## References

- [F017-PR5-AUDIT.md](./F017-PR5-AUDIT.md) — PR5.0 root-cause audit
- [Intent-base-v1.2.0-PR5-实施方案.md](../Intent-base-v1.2.0-PR5-实施方案.md)
- Stage 8: `intentbase/patches/stage8/README.md`
