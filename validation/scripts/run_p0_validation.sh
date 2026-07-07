#!/usr/bin/env bash
# Optional Unix-like P0 acceptance run. The primary supported path is the
# PowerShell script run_p0_validation.ps1; this mirrors it for macOS/Linux.
#
# Usage:
#   validation/scripts/run_p0_validation.sh --profile <id> [--service-url <url>]
#       [--output <dir>] [--skip-external]
set -euo pipefail

PROFILE_ID=""
PROFILE_ID_B=""
STOCK_CHROMIUM=""
SERVICE_URL="http://127.0.0.1:17390"
OUTPUT=""
SKIP_EXTERNAL=0
SKIP_REGRESSION=0

while [[ $# -gt 0 ]]; do
  case "$1" in
    --profile) PROFILE_ID="$2"; shift 2 ;;
    --profile-b) PROFILE_ID_B="$2"; shift 2 ;;
    --stock-chromium) STOCK_CHROMIUM="$2"; shift 2 ;;
    --service-url) SERVICE_URL="$2"; shift 2 ;;
    --output) OUTPUT="$2"; shift 2 ;;
    --skip-external) SKIP_EXTERNAL=1; shift ;;
    --skip-regression) SKIP_REGRESSION=1; shift ;;
    *) echo "unknown arg: $1" >&2; exit 2 ;;
  esac
done

if [[ -z "$PROFILE_ID" ]]; then
  echo "--profile <id> is required" >&2
  exit 2
fi

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"
cd "$REPO_ROOT"

TS="$(date -u +%Y-%m-%dT%H-%M-%S)"
if [[ -z "$OUTPUT" ]]; then
  OUTPUT="$REPO_ROOT/validation/artifacts/p0/$TS"
fi
mkdir -p "$OUTPUT/storage" "$OUTPUT/detection" "$OUTPUT/compare"

echo "== building packages =="
pnpm --filter @intent-base/sdk build
pnpm --filter @intent-base/detection-runner build
pnpm --filter @intent-base/validation build

echo "== [1/4] SDK smoke + storage persistence =="
pnpm --filter @intent-base/validation run verify-storage -- \
  --profile "$PROFILE_ID" --service-url "$SERVICE_URL" --output "$OUTPUT/storage"

echo "== [2/4] local detection suite =="
pnpm --filter @intent-base/detection-runner run start -- \
  run --profile "$PROFILE_ID" --service-url "$SERVICE_URL" --suite all --output "$OUTPUT/detection"

echo "== [3/4] plain Playwright vs intent-base =="
pnpm --filter @intent-base/validation run compare -- \
  --profile "$PROFILE_ID" --service-url "$SERVICE_URL" --suite all --output "$OUTPUT/compare"

# End-to-end fingerprint regression gate (guards F-002-style "unit tests pass but
# the real build applies no noise"). Hard gate: non-zero exit on collision.
if [[ "$SKIP_REGRESSION" -eq 0 ]]; then
  echo "== [3.5/4] fingerprint regression gate =="
  mkdir -p "$OUTPUT/regression"
  REG_ARGS=(--profile-a "$PROFILE_ID" --service-url "$SERVICE_URL" \
    --suite canvas-audio-webrtc --output "$OUTPUT/regression")
  if [[ -n "$PROFILE_ID_B" ]]; then
    REG_ARGS+=(--profile-b "$PROFILE_ID_B")
  else
    echo "  (no --profile-b: cross-seed variance gate will be skipped)"
  fi
  if [[ -n "$STOCK_CHROMIUM" ]]; then
    REG_ARGS+=(--stock-chromium "$STOCK_CHROMIUM")
  fi
  pnpm --filter @intent-base/validation run verify-regression -- "${REG_ARGS[@]}"
else
  echo "== [3.5/4] fingerprint regression gate SKIPPED =="
fi

if [[ "$SKIP_EXTERNAL" -eq 0 ]]; then
  echo "== [4/4] external detection sites =="
  mkdir -p "$OUTPUT/external"
  pnpm --filter @intent-base/validation run collect-external -- \
    --profile "$PROFILE_ID" --service-url "$SERVICE_URL" --output "$OUTPUT/external"
else
  echo "== [4/4] external detection sites SKIPPED =="
fi

cp "$REPO_ROOT/validation/p0_acceptance_report.template.md" \
   "$OUTPUT/p0_acceptance_report.draft.md"

echo ""
echo "P0 validation artifacts: $OUTPUT"
echo "Acceptance draft:        $OUTPUT/p0_acceptance_report.draft.md"
