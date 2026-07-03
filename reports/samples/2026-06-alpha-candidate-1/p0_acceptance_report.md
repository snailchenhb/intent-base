# intent-base P0 acceptance report (sample)

> Illustrative sample for review. Values are placeholders, not a real capture.

## 1. Conclusion

- Decision: Conditional Go
- Acceptance date: 2026-06-20
- Chromium build: intent-base-chromium 126.0.0.0 (sample)
- Profile Service version: 0.1.0
- SDK version: 0.1.0
- Detection Profile id: profile_sample_123

## 2. Scope

- Validated: SDK smoke, storage persistence, local detection, plain-vs-intent
  compare, external sites, one real-site login-state check.
- Out of scope (P1): WebGL/fonts/media-devices personas, batch profiles.

## 3. Migrated scripts

| script | before | after | status | evidence |
| --- | --- | --- | --- | --- |
| python-playwright | before_plain_playwright.py | after_intent_base.py | pass | artifacts/.../python-playwright.png |
| node-puppeteer | before_plain_puppeteer.ts | after_intent_base.ts | pass | artifacts/.../node-puppeteer.png |

## 4. Detection sites

| site | status | key findings | screenshot | report |
| --- | --- | --- | --- | --- |
| browserscan | pass | no bot flags; tz matches persona | external/screenshots/browserscan.png | external/report.json |
| creepjs | conditional | trust score moderate; minor lies | external/screenshots/creepjs.png | external/report.json |
| sannysoft | pass | all rows green | external/screenshots/sannysoft.png | external/report.json |
| basic | pass | webdriver=false, persona fields | intent-base-profile/screenshots/basic.png | intent-base-profile/report.json |
| canvas-audio-webrtc | pass | stable hashes, no leak | intent-base-profile/screenshots/canvas-audio-webrtc.png | intent-base-profile/report.json |

## 5. Login-state persistence

| site | cookie | localStorage | status | notes |
| --- | --- | --- | --- | --- |
| (real site, redacted) | yes | yes | pass | second session stayed logged in |
| local storage test | yes | yes | pass | result.json cookiePersisted/localStoragePersisted true |

## 6. Plain Playwright vs intent-base

See `diff/summary.md`: webdriver flipped to false, headless UA replaced, timezone
/ languages / screen aligned to persona, WebRTC local-IP leak closed.

## 7. Known failures

| id | severity | category | sub_category | decision | owner | evidence |
| --- | --- | --- | --- | --- | --- | --- |
| F-001 | medium | P1_BACKLOG | FINGERPRINT_FIELD_MISMATCH | P1 | — | external/manual_review.md |

## 8. P0 must-fix

- None outstanding for this sample candidate.

## 9. P1 backlog

- CreepJS minor "lies" → tracked under Fingerprint in `p1_backlog.md`.

## 10. Alpha admission decision

- Conditional Go: core P0 conditions met; CreepJS residuals documented as P1.
