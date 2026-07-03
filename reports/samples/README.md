# Detection report samples

Committed, sanitized sample reports used for review. They show the expected
shape of a P0 Alpha candidate run: a plain Playwright baseline, an intent-base
Profile run, and the diff between them.

## Rules

- No account credentials, cookies, tokens, or proxy passwords.
- Screenshots that contain sensitive info (IP, account names) must be masked.
- Each Alpha candidate freezes one folder here.

## Layout

```text
reports/samples/
  <date>-alpha-candidate-N/
    README.md
    plain-playwright/report.json
    intent-base-profile/report.json
    diff/report-diff.json
    diff/summary.md
    p0_acceptance_report.md
```

The values in the committed sample are illustrative placeholders, not a real
capture. Generate real reports with `tools/detection-runner` or the `examples/` scripts.
