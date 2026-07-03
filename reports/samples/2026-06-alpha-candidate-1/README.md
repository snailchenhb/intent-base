# 2026-06 Alpha candidate 1 (sample)

Illustrative sample report set. Values are placeholders, not a real capture.

```text
plain-playwright/report.json    baseline run (plain Playwright, no Profile)
intent-base-profile/report.json intent-base Profile run
diff/report-diff.json           field-level diff (plain vs intent-base)
diff/summary.md                 human-readable diff
p0_acceptance_report.md         filled acceptance report for this candidate
```

Key takeaway in this sample: the intent-base Profile flips
`navigator.webdriver` to `false`, presents a persona-consistent timezone /
languages / screen, and shows no WebRTC local-IP leak — clearly distinct from
the plain Playwright baseline.
