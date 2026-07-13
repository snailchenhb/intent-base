# F-016 PR4 Audit — Screen / cssMedia Deep Check

> Date: 2026-07-12  
> Scope: PR4 root-cause audit (H1–H5) and implementation mapping

## Root-cause ruling

| ID | Hypothesis | Verdict | PR4 response |
|----|------------|---------|--------------|
| H1 | `noTaskbar` — avail === screen | **Confirmed** | `taskbarReservedHeight` default 40 + avail hook |
| H2 | `screenQuery` — matchMedia device-* ≠ screen.* | **Confirmed** | `MediaValues::CalculateDevice*` persona hook |
| H3 | `hasVvpScreenRes` — innerWidth === screen.width | **Confirmed** | `--window-size` = inner (< screen, ≤ avail) |
| H4 | FingerprintJS screenFrame all-zero gaps | **Partial** | availTop/Left hook + bottom taskbar inset |
| H5 | headless pdf/plugins | **Probe-only** | gate 8 archives; no kernel hook in PR4 |

## Default taskbar preset

Windows bottom taskbar: **40px** reserved height for all P0 `SCREEN_PROFILES` resolutions.

```
availHeight = height - 40
availWidth  = width
availTop    = 0
availLeft   = 0
```

## Window inner launch rule

```
innerW = width - 16
innerH = availHeight - 8
```

Example 1920×1080 → `--window-size=1904,1032`.

## Verification

```powershell
cd E:\work\fingerprint\chromium\fingerprint\intent-base\validation\scripts
node .\verify_screen_media.mjs --profile profile_4cd650c103ec46dd90debdb0866fb867
```

Requires rebuilt intent-base Chromium + profile-service with PR4 changes.
