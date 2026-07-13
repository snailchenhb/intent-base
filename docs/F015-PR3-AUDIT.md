# F-015 PR3 Audit (H1–H4)

> Date: 2026-07-12  
> Scope: v1.2.0 PR3 baseline before external BrowserScan/CreepJS retest.

## Reproduction profile

```text
persona: hardwareConcurrency=4, deviceMemory=4
host:    logicalCores >> 4, ramGb >> 4
```

## Hypothesis ruling

| ID | Hypothesis | PR3 response | Status |
|----|------------|--------------|--------|
| **H1** | `jsHeapSizeLimit` tier ≠ `deviceMemory` | stage9 + tier table (`intentbase_performance_memory`) | **Mitigated in kernel** — verify via `verify_hardware_deep.mjs` gate 6 |
| **H2** | worker scope hc/mem/heap leak | `hardware-deep-probe` 4 scopes | **Gated** — dedicated/shared/service worker |
| **H3** | BrowserScan private WASM/timing | external HTML archive | **Open** — accepted risk if unreproducible locally |
| **H4** | timing parallelism >> persona hc | optional gate 10 with `--host-cores` | **Monitored** — no hc timing hook in PR3 |

## Expected local outcome (post-rebuild)

- `verify_hardware_deep.mjs --core` exit 0 on 4/4 persona with host 16c/32GB
- `heapTierMatchesPersona` true; `allScopesHeapLimitMatch` true
- BrowserScan hardware UI/raw match pending geo-aligned external run

## Commands

```powershell
node validation/scripts/verify_hardware_deep.mjs --profile <4/4-id> --host-cores 16 --host-ram-gb 32
node validation/scripts/dist/verify_f015_diagnostic.js --profile <id> --host-cores 16 --host-ram-gb 32
```
