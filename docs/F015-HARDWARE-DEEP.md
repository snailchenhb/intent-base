# F-015 Hardware Deep Check (PR3)

> PR3 parameterizes `performance.memory.jsHeapSizeLimit` via a canonical tier table
> and extends probes/gates for worker scopes and Botty vectors.

## Tier table

Single source: `chromium/src/intentbase/renderer/fingerprint/data/performance_memory_tiers.json`

| deviceMemory (GB) | jsHeapSizeLimit (typical) |
|-------------------|---------------------------|
| 4 | 1_130_000_000 |
| 8 | 2_170_000_000 |
| 16 | 4_290_000_000 |

Codegen: `tools/codegen_performance_memory_tiers.py` → C++ + `validation/scripts/_performance_memory_tiers.mjs`.

## Kernel

| Layer | File |
|-------|------|
| Tier table | `performance_memory_tiers_generated.*` |
| Override | `intentbase_performance_memory.{h,cc}` |
| Upstream hook | `memory_info.cc` → `PersonaJsHeapSizeLimit` (stage9) |
| Navigator hc/mem | stage6 (unchanged) |

When host tier ≠ persona `deviceMemory`, return canonical tier limit (not proportional scale).

## Verify

```powershell
node validation/scripts/verify_hardware_deep.mjs --profile <id> --host-cores 16 --host-ram-gb 32
node validation/scripts/verify_hardware_deep.mjs --profile <id> --full-botty  # + stack/FPS/perf_memory
```

Core gates (9): main hc/mem, dedicated/shared/service worker match, heap tier, all-scope heap limit (or main-thread-only), reload stability.

**Chrome note**: `performance.memory` is only exposed on the **main window**, not in dedicated/shared/service workers. Gates 7–8 treat `performanceMemoryMainThreadOnly` as pass when worker scopes report `performanceMemory: null`.

## Probes

| Page | Purpose |
|------|---------|
| `hardware-deep-probe.html` | 4 scopes + derived |
| `botty-basic-probe.html` | stackLimit, FPS |
| `botty-perf-memory-probe.html` | 100×100ms curve shape |

Pass persona via `?hc=&mem=` on hardware-deep URL (verify script adds automatically).
