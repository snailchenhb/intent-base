<#
.SYNOPSIS
  One-shot P0 acceptance run for intent-base (Windows primary path).

.DESCRIPTION
  Chains the P0 validation steps and collects evidence under
  validation/artifacts/p0/<timestamp>/:
    1. SDK smoke + storage persistence  -> storage/
    2. local detection suite            -> detection/
    3. plain Playwright vs intent-base  -> compare/
    3.5 fingerprint regression gate     -> regression/  (unless -SkipRegression)
    4. external detection sites         -> external/   (unless -SkipExternal)
    5. acceptance report draft          -> p0_acceptance_report.draft.md

  Requires pnpm (or the vendored .tooling\pnpm.cmd) and a running Profile
  Service. Build artifacts are produced on demand.

.EXAMPLE
  validation/scripts/run_p0_validation.ps1 -ProfileId profile_123

.EXAMPLE
  validation/scripts/run_p0_validation.ps1 -ProfileId profile_123 -SkipExternal
#>

param(
  [Parameter(Mandatory = $true)][string]$ProfileId,
  [string]$ProfileIdB = "",
  [string]$StockChromium = "",
  [string]$Output = "",
  [string]$ServiceUrl = "http://127.0.0.1:17390",
  [switch]$SkipExternal,
  [switch]$SkipRegression
)

$ErrorActionPreference = "Stop"

# Repo root = two levels up from this script (validation/scripts -> repo).
$RepoRoot = (Resolve-Path (Join-Path $PSScriptRoot "..\..")).Path
Set-Location $RepoRoot

# Resolve pnpm: prefer PATH, else the vendored bootstrap.
$Pnpm = (Get-Command pnpm -ErrorAction SilentlyContinue).Source
if (-not $Pnpm) {
  $Vendored = Join-Path $RepoRoot ".tooling\pnpm.cmd"
  if (Test-Path $Vendored) { $Pnpm = $Vendored }
  else { throw "pnpm not found on PATH and .tooling\pnpm.cmd is missing." }
}

function Invoke-Pnpm {
  param([string[]]$PnpmArgs)
  & $Pnpm @PnpmArgs
  if ($LASTEXITCODE -ne 0) { throw "pnpm $($PnpmArgs -join ' ') failed ($LASTEXITCODE)" }
}

$Timestamp = (Get-Date).ToString("yyyy-MM-ddTHH-mm-ss")
if ([string]::IsNullOrWhiteSpace($Output)) {
  $Output = Join-Path $RepoRoot "validation\artifacts\p0\$Timestamp"
}
$StorageDir   = Join-Path $Output "storage"
$DetectionDir = Join-Path $Output "detection"
$CompareDir   = Join-Path $Output "compare"
$ExternalDir  = Join-Path $Output "external"
New-Item -ItemType Directory -Force -Path $Output, $StorageDir, $DetectionDir, $CompareDir | Out-Null

Write-Host "== building packages ==" -ForegroundColor Cyan
Invoke-Pnpm @("--filter", "@intent-base/sdk", "build")
Invoke-Pnpm @("--filter", "@intent-base/detection-runner", "build")
Invoke-Pnpm @("--filter", "@intent-base/validation", "build")

Write-Host "== [1/4] SDK smoke + storage persistence ==" -ForegroundColor Cyan
Invoke-Pnpm @("--filter", "@intent-base/validation", "run", "verify-storage", "--",
  "--profile", $ProfileId, "--service-url", $ServiceUrl, "--output", $StorageDir)

Write-Host "== [2/4] local detection suite ==" -ForegroundColor Cyan
Invoke-Pnpm @("--filter", "@intent-base/detection-runner", "run", "start", "--",
  "run", "--profile", $ProfileId, "--service-url", $ServiceUrl, "--suite", "all",
  "--output", $DetectionDir)

Write-Host "== [3/4] plain Playwright vs intent-base ==" -ForegroundColor Cyan
Invoke-Pnpm @("--filter", "@intent-base/validation", "run", "compare", "--",
  "--profile", $ProfileId, "--service-url", $ServiceUrl, "--suite", "all",
  "--output", $CompareDir)

# End-to-end fingerprint regression gate (guards F-002-style "unit tests pass but
# the real build applies no noise"). Hard gate: exits non-zero when persona
# canvas/audio hashes collide with stock, don't vary by seed, or aren't stable.
if (-not $SkipRegression) {
  Write-Host "== [3.5/4] fingerprint regression gate ==" -ForegroundColor Cyan
  $RegressionDir = Join-Path $Output "regression"
  New-Item -ItemType Directory -Force -Path $RegressionDir | Out-Null
  $RegArgs = @("--filter", "@intent-base/validation", "run", "verify-regression", "--",
    "--profile-a", $ProfileId, "--service-url", $ServiceUrl,
    "--suite", "canvas-audio-webrtc", "--output", $RegressionDir)
  if (-not [string]::IsNullOrWhiteSpace($ProfileIdB)) {
    $RegArgs += @("--profile-b", $ProfileIdB)
  } else {
    Write-Host "  (no -ProfileIdB: cross-seed variance gate will be skipped)" -ForegroundColor Yellow
  }
  if (-not [string]::IsNullOrWhiteSpace($StockChromium)) {
    $RegArgs += @("--stock-chromium", $StockChromium)
  }
  Invoke-Pnpm $RegArgs
} else {
  Write-Host "== [3.5/4] fingerprint regression gate SKIPPED ==" -ForegroundColor Yellow
}

Write-Host "== [3.7/4] PR7 probe suites ==" -ForegroundColor Cyan
$Pr7Dir = Join-Path $Output "pr7-probes"
New-Item -ItemType Directory -Force -Path $Pr7Dir | Out-Null
Invoke-Pnpm @("--filter", "@intent-base/validation", "run", "verify-fingerprintjs-local", "--",
  "--profile", $ProfileId, "--service-url", $ServiceUrl, "--output", (Join-Path $Pr7Dir "fingerprintjs-local"))
Invoke-Pnpm @("--filter", "@intent-base/validation", "run", "verify-creepjs-stable", "--",
  "--profile", $ProfileId, "--service-url", $ServiceUrl, "--output", (Join-Path $Pr7Dir "creepjs-stable"))
Invoke-Pnpm @("--filter", "@intent-base/validation", "run", "verify-botty-basic", "--",
  "--profile", $ProfileId, "--service-url", $ServiceUrl, "--skip-perf", "--output", (Join-Path $Pr7Dir "botty-basic"))
Invoke-Pnpm @("--filter", "@intent-base/validation", "run", "verify-webgl", "--",
  "--profile", $ProfileId, "--service-url", $ServiceUrl, "--output", (Join-Path $Pr7Dir "webgl-deep"))

Write-Host "== [3.6/4] geo/timezone gate (F-013) ==" -ForegroundColor Cyan
$GeoDir = Join-Path $Output "geo-timezone"
New-Item -ItemType Directory -Force -Path $GeoDir | Out-Null
$env:INTENT_BASE_SERVICE_URL = $ServiceUrl
& $Pnpm @("--filter", "@intent-base/validation", "run", "verify-geo-timezone", "--",
  "--profile", $ProfileId, "--output", $GeoDir)
if ($LASTEXITCODE -ne 0) {
  Write-Host "  geo/timezone gate failed (expected without geo-matched proxy)" -ForegroundColor Yellow
}

if (-not $SkipExternal) {
  Write-Host "== [4/4] external detection sites ==" -ForegroundColor Cyan
  New-Item -ItemType Directory -Force -Path $ExternalDir | Out-Null
  Invoke-Pnpm @("--filter", "@intent-base/validation", "run", "collect-external", "--",
    "--profile", $ProfileId, "--service-url", $ServiceUrl, "--output", $ExternalDir)
} else {
  Write-Host "== [4/4] external detection sites SKIPPED ==" -ForegroundColor Yellow
}

# Acceptance report draft.
$Template = Join-Path $RepoRoot "validation\p0_acceptance_report.template.md"
$Draft = Join-Path $Output "p0_acceptance_report.draft.md"
Copy-Item $Template $Draft -Force

Write-Host ""
Write-Host "P0 validation artifacts:" -ForegroundColor Green
Write-Host "  $Output"
Write-Host "Acceptance draft:" -ForegroundColor Green
Write-Host "  $Draft"
Write-Host ""
Write-Host "Next: review evidence, fill validation/p0_acceptance_report.md, update p1_backlog.md."
