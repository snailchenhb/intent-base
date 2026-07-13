# F-009 PR2 Audit Notes

> Run `node validation/scripts/canvas_dither_audit.mjs --profile <id>` after each
> kernel change to archive probe output under `validation/artifacts/f009-pr2-audit/`.

## Hypotheses (from browserscan-solutions §5)

| ID | Hypothesis | PR2 mitigation |
|----|------------|----------------|
| H5 | Uniform {-1,0,+1} on all opaque pixels | `natural-v1` density + weighted delta |
| H6 | CreepJS `mods` detects readback inconsistency | draw-time commit only; probe gate |
| H1 | Readback post-patch tell | already no-op when `UseDrawTimeCanvasDither()` |

## Recommended search space (if A/B fails)

- density: 0.08 – 0.20
- weight_zero: 0.80 – 0.90
- edge_threshold: 20 – 40

## Artifacts

- `validation/artifacts/f009-pr2-audit/persona-current.json` — latest verify output
- `validation/artifacts/canvas-ab/*/grid-results.json` — preset sweep
